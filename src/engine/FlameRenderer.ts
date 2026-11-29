import type {
  Camera,
  ColoringMode,
  Point2D,
  Point3D,
  PostProcessSettings,
  RenderStats,
  SubFlameColorMode,
  SubFlameConfig,
  ToneMapping,
  Transform,
  VariationParams,
} from '../types/flame';
import { denoiseHistogram } from './denoiser';
import { buildGradientLUT, GRADIENT_PRESETS } from './gradient';
import {
  applyPostProcess,
  clonePostProcessSettings,
  createDefaultPostProcessSettings,
  isPostProcessIdentity,
} from './postProcess';
import {
  cloneVariationParams,
  createIdentityAffine,
  VARIATION_DEFINITIONS,
  type VariationContext,
  type VariationFn,
} from './variations';

interface CompiledVariation {
  fn: VariationFn;
  weight: number;
}

interface SubFlameState {
  configKey: string;
  sx: number;
  sy: number;
  sz: number;
  sColor: number;
  sIter: number;
}

interface CompiledSubFlame {
  transforms: CompiledTransform[];
  finalTransforms: CompiledTransform[];
  totalWeight: number;
  gradientLUT: Uint8ClampedArray;
  colorMode: SubFlameColorMode;
  scale: number;
  offsetX: number;
  offsetY: number;
  state: SubFlameState;
}

interface CompiledTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  postTransformEnabled: boolean;
  pa: number;
  pb: number;
  pc: number;
  pd: number;
  pe: number;
  pf: number;
  colorIndex: number;
  colorSpeed: number;
  cumulativeWeight: number;
  variations: CompiledVariation[];
  variationParams: VariationParams;
  hasFlatten: boolean;
  postRotateXWeight: number;
  postRotateYWeight: number;
  subflameWeight: number;
  subflame: CompiledSubFlame | null;
}

interface RgbSample {
  r: number;
  g: number;
  b: number;
}

const SKIP_ITERATIONS = 20;
const SUBFLAME_WARMUP_ITERATIONS = 20;
const SUBFLAME_STEPS_PER_EVAL = 2;
const TRAJECTORY_STEPS = 2048;
const ESCAPE_LIMIT = 1e4;
const TWO_PI = Math.PI * 2;
const BG_R = 7;
const BG_G = 8;
const BG_B = 11;
const INV_255 = 1 / 255;
export const DEFAULT_TARGET_SAMPLES = 50_000_000;
export const DEFAULT_DENOISE_STRENGTH = 0.5;

export function worldToScreen(
  wx: number,
  wy: number,
  camera: Camera,
  width: number,
  height: number,
  scaleWidth = width,
  scaleHeight = height
): Point2D {
  const scale = Math.min(scaleWidth, scaleHeight) * 0.5 * camera.zoom;
  const dx = wx - camera.x;
  const dy = wy - camera.y;
  const cosR = Math.cos(camera.rotation);
  const sinR = Math.sin(camera.rotation);
  const rx = dx * cosR - dy * sinR;
  const ry = dx * sinR + dy * cosR;
  return {
    x: width * 0.5 + rx * scale,
    y: height * 0.5 - ry * scale,
  };
}

export function screenToWorld(
  sx: number,
  sy: number,
  camera: Camera,
  width: number,
  height: number,
  scaleWidth = width,
  scaleHeight = height
): Point2D {
  const scale = Math.max(1e-6, Math.min(scaleWidth, scaleHeight) * 0.5 * camera.zoom);
  const rx = (sx - width * 0.5) / scale;
  const ry = -(sy - height * 0.5) / scale;
  const cosR = Math.cos(camera.rotation);
  const sinR = Math.sin(camera.rotation);
  return {
    x: camera.x + rx * cosR + ry * sinR,
    y: camera.y - rx * sinR + ry * cosR,
  };
}

export class FlameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private scaleRefCssWidth: number | null = null;
  private scaleRefCssHeight: number | null = null;
  private histogramStride: 2 | 4 = 2;
  private histogram: Float32Array;
  private imageData: ImageData;
  private denoisedImageData: ImageData | null = null;
  private displayImageData: ImageData | null = null;

  private compiledTransforms: CompiledTransform[] = [];
  private compiledFinalTransforms: CompiledTransform[] = [];
  private subFlameStates = new Map<string, SubFlameState>();
  private totalWeight = 0;
  private camera: Camera = { x: 0, y: 0, zoom: 0.7, rotation: 0 };
  private toneMapping: ToneMapping = { gamma: 2.2, brightness: 4.5, vibrancy: 0.75 };
  private postProcess: PostProcessSettings = createDefaultPostProcessSettings();
  private gradientLUT: Uint8ClampedArray = buildGradientLUT(GRADIENT_PRESETS[0].stops);
  private coloringMode: ColoringMode = 'ifs';
  private colorScale = 1.0;
  private transparentBackground = false;

  private totalSamples = 0;
  private plottedSamples = 0;
  private passes = 0;
  private _isPaused = false;
  private _targetSamples = DEFAULT_TARGET_SAMPLES;
  private autoPausedByTarget = false;
  private _denoiseEnabled = true;
  private _denoiseStrength = DEFAULT_DENOISE_STRENGTH;
  private _isDenoised = false;
  private hasRawImageData = false;
  private onStateChange: ((stats: RenderStats) => void) | null = null;
  private rngState = 0x9e3779b9;
  private curX = 0;
  private curY = 0;
  private curZ = 0;
  private curColor = 0.5;
  private trajectoryIter = 0;
  private tmpPoint: Point3D = { x: 0, y: 0, z: 0 };
  private varCtx: VariationContext = { x: 0, y: 0, z: 0, r: 0, r2: 0, theta: 0, c: 0, f: 0 };
  private subTmpPoint: Point3D = { x: 0, y: 0, z: 0 };
  private subVarCtx: VariationContext = { x: 0, y: 0, z: 0, r: 0, r2: 0, theta: 0, c: 0, f: 0 };
  private subOutPoint: Point3D = { x: 0, y: 0, z: 0 };
  private rgbScratch: RgbSample = { r: 0, g: 0, b: 0 };
  private subRgbScratch: RgbSample = { r: 0, g: 0, b: 0 };
  private readonly randFn = (): number => this.nextRandom();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) {
      throw new Error('Unable to initialize 2D rendering context');
    }
    this.ctx = context;
    this.histogram = new Float32Array(this.histogramStride);
    this.imageData = this.ctx.createImageData(1, 1);
    this.reseedTrajectory();
  }

  public resize(width: number, height: number): void {
    const dpr =
      this.canvas.isConnected && typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, 2)
        : 1;
    const nextW = Math.max(1, Math.floor(width * dpr));
    const nextH = Math.max(1, Math.floor(height * dpr));
    if (nextW === this.width && nextH === this.height && dpr === this.dpr) {
      return;
    }
    this.dpr = dpr;
    this.width = nextW;
    this.height = nextH;
    this.canvas.width = nextW;
    this.canvas.height = nextH;
    this.histogram = new Float32Array(nextW * nextH * this.histogramStride);
    this.imageData = this.ctx.createImageData(nextW, nextH);
    this.denoisedImageData = null;
    this.displayImageData = null;
    this.resetHistogram();
  }

  public setScaleReferenceSize(width: number | null, height: number | null): void {
    const nextW = width !== null && Number.isFinite(width) && width > 0 ? Math.max(1, Math.floor(width)) : null;
    const nextH = height !== null && Number.isFinite(height) && height > 0 ? Math.max(1, Math.floor(height)) : null;
    if (nextW === this.scaleRefCssWidth && nextH === this.scaleRefCssHeight) {
      return;
    }
    this.scaleRefCssWidth = nextW;
    this.scaleRefCssHeight = nextH;
    this.resetHistogram();
  }

  private getScaleMinDim(): number {
    if (this.scaleRefCssWidth !== null && this.scaleRefCssHeight !== null) {
      return Math.max(1, Math.min(this.scaleRefCssWidth, this.scaleRefCssHeight) * this.dpr);
    }
    return Math.min(this.width, this.height);
  }

  private compileSubFlame(
    transformId: string,
    config: SubFlameConfig
  ): CompiledSubFlame | null {
    const preset = config.preset;
    const childTransforms: CompiledTransform[] = [];
    let childTotalWeight = 0;

    for (let i = 0; i < preset.transforms.length; i++) {
      const childTx = preset.transforms[i];
      if (childTx.weight <= 0) continue;
      childTotalWeight += childTx.weight;
      childTransforms.push(this.compileTransform(childTx, childTotalWeight, false));
    }

    if (childTransforms.length === 0 || childTotalWeight <= 0) {
      return null;
    }

    const childFinalTransforms: CompiledTransform[] = [];
    const rawFinals = preset.finalTransforms ?? [];
    for (let i = 0; i < rawFinals.length; i++) {
      const fx = rawFinals[i];
      if (fx.enabled === false) continue;
      childFinalTransforms.push(this.compileTransform(fx, 1, false));
    }

    const colorMode: SubFlameColorMode =
      config.colorMode === 'parent' ||
      config.colorMode === 'subflame' ||
      config.colorMode === 'blend'
        ? config.colorMode
        : 'blend';
    const scale = Number.isFinite(config.scale)
      ? Math.max(0.1, Math.min(3.0, config.scale))
      : 1.0;
    const offsetX = Number.isFinite(config.offsetX) ? config.offsetX : 0.0;
    const offsetY = Number.isFinite(config.offsetY) ? config.offsetY : 0.0;

    const configKey = JSON.stringify({
      presetId: preset.id,
      transforms: preset.transforms,
      finalTransforms: rawFinals,
      gradientStops: preset.gradientStops,
      colorMode,
      scale,
      offsetX,
      offsetY,
    });

    const existingState = this.subFlameStates.get(transformId);
    let state: SubFlameState;
    let needsWarmup = false;
    if (existingState && existingState.configKey === configKey) {
      state = existingState;
    } else {
      state = {
        configKey,
        sx: (this.nextRandom() - 0.5) * 0.2,
        sy: (this.nextRandom() - 0.5) * 0.2,
        sz: 0,
        sColor: this.nextRandom(),
        sIter: 0,
      };
      this.subFlameStates.set(transformId, state);
      needsWarmup = true;
    }

    const compiledSub: CompiledSubFlame = {
      transforms: childTransforms,
      finalTransforms: childFinalTransforms,
      totalWeight: childTotalWeight,
      gradientLUT: buildGradientLUT(preset.gradientStops),
      colorMode,
      scale,
      offsetX,
      offsetY,
      state,
    };

    if (needsWarmup) {
      this.warmupSubFlame(compiledSub);
    }

    return compiledSub;
  }

  private compileTransform(
    t: Transform,
    cumulativeWeight: number,
    allowSubflame = true
  ): CompiledTransform {
    const activeVariations: CompiledVariation[] = [];
    let subflameWeight = 0;
    let subflame: CompiledSubFlame | null = null;
    let hasFlatten = false;
    let postRotateXWeight = 0;
    let postRotateYWeight = 0;

    for (let v = 0; v < VARIATION_DEFINITIONS.length; v++) {
      const def = VARIATION_DEFINITIONS[v];
      const w = t.variationWeights[def.id];
      if (w !== 0 && Number.isFinite(w)) {
        if (def.id === 'subflame') {
          if (allowSubflame && t.subflameConfig) {
            const compiledSub = this.compileSubFlame(t.id, t.subflameConfig);
            if (compiledSub) {
              subflameWeight = w;
              subflame = compiledSub;
            }
          }
          continue;
        }
        if (def.id === 'post_rotate_x') {
          postRotateXWeight = w;
          continue;
        }
        if (def.id === 'post_rotate_y') {
          postRotateYWeight = w;
          continue;
        }
        if (def.id === 'flatten') {
          hasFlatten = true;
        }
        activeVariations.push({ fn: def.fn, weight: w });
      }
    }

    const post = t.postTransform ?? createIdentityAffine();
    const variationParams = cloneVariationParams(t.variationParams);

    const rawColorSpeed =
      typeof t.colorSpeed === 'number' && Number.isFinite(t.colorSpeed)
        ? t.colorSpeed
        : 0.5;

    return {
      a: t.a,
      b: t.b,
      c: t.c,
      d: t.d,
      e: t.e,
      f: t.f,
      postTransformEnabled: Boolean(t.postTransformEnabled),
      pa: post.a,
      pb: post.b,
      pc: post.c,
      pd: post.d,
      pe: post.e,
      pf: post.f,
      colorIndex: Math.max(0, Math.min(1, t.colorIndex)),
      colorSpeed: Math.max(-1, Math.min(1, rawColorSpeed)),
      cumulativeWeight,
      variations: activeVariations,
      variationParams,
      hasFlatten,
      postRotateXWeight,
      postRotateYWeight,
      subflameWeight,
      subflame,
    };
  }

  private hasDirectColorSubflame(): boolean {
    for (let i = 0; i < this.compiledTransforms.length; i++) {
      const sub = this.compiledTransforms[i].subflame;
      if (sub && this.compiledTransforms[i].subflameWeight !== 0 && sub.colorMode !== 'parent') {
        return true;
      }
    }
    for (let i = 0; i < this.compiledFinalTransforms.length; i++) {
      const sub = this.compiledFinalTransforms[i].subflame;
      if (
        sub &&
        this.compiledFinalTransforms[i].subflameWeight !== 0 &&
        sub.colorMode !== 'parent'
      ) {
        return true;
      }
    }
    return false;
  }

  private syncHistogramStride(): void {
    const nextStride: 2 | 4 = this.hasDirectColorSubflame() ? 4 : 2;
    const expectedLength = this.width * this.height * nextStride;
    if (this.histogramStride !== nextStride || this.histogram.length !== expectedLength) {
      this.histogramStride = nextStride;
      this.histogram = new Float32Array(expectedLength);
    }
  }

  public setTransforms(transforms: readonly Transform[]): void {
    const compiled: CompiledTransform[] = [];
    let runningWeight = 0;

    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      if (t.weight <= 0) continue;
      runningWeight += t.weight;
      compiled.push(this.compileTransform(t, runningWeight, true));
    }

    this.compiledTransforms = compiled;
    this.totalWeight = runningWeight;
    this.syncHistogramStride();
    this.resetHistogram();
  }

  public setFinalTransforms(transforms: readonly Transform[]): void {
    const compiled: CompiledTransform[] = [];
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      if (t.enabled === false) continue;
      compiled.push(this.compileTransform(t, 1, true));
    }
    this.compiledFinalTransforms = compiled;
    this.syncHistogramStride();
    this.resetHistogram();
  }

  public setCamera(camera: Camera): void {
    this.camera = { ...camera };
    this.resetHistogram();
  }

  public setToneMapping(toneMapping: ToneMapping): void {
    this.toneMapping = { ...toneMapping };
    this.renderToCanvas();
  }

  public setGradientLUT(lut: Uint8ClampedArray): void {
    if (lut.length >= 256 * 3) {
      this.gradientLUT = lut;
      if (this.histogramStride === 4) {
        this.resetHistogram();
      } else {
        this.renderToCanvas();
      }
    }
  }

  public setColoringMode(mode: ColoringMode): void {
    const next: ColoringMode =
      mode === 'ifs' || mode === 'radial' || mode === 'velocity' || mode === 'z-depth'
        ? mode
        : 'ifs';
    if (this.coloringMode === next) return;
    this.coloringMode = next;
    this.resetHistogram();
  }

  public setColorScale(scale: number): void {
    const clamped = Number.isFinite(scale)
      ? Math.max(0.2, Math.min(4.0, scale))
      : 1.0;
    if (Math.abs(this.colorScale - clamped) < 1e-6) return;
    this.colorScale = clamped;
    this.resetHistogram();
  }

  public setTransparentBackground(transparent: boolean): void {
    this.transparentBackground = transparent;
    this.renderToCanvas();
  }

  public setPostProcess(settings: PostProcessSettings): void {
    this.postProcess = clonePostProcessSettings(settings);
    if (!this._isDenoised && !this.hasRawImageData) {
      this.toneMapToRawImageData();
    }
    this.presentCurrentBuffer();
  }

  public get isPaused(): boolean {
    return this._isPaused;
  }

  public get targetSamples(): number {
    return this._targetSamples;
  }

  public get denoiseEnabled(): boolean {
    return this._denoiseEnabled;
  }

  public get denoiseStrength(): number {
    return this._denoiseStrength;
  }

  public get isDenoised(): boolean {
    return this._isDenoised;
  }

  public getImageData(): ImageData {
    return this.displayImageData ?? this.imageData;
  }

  public getDensityBuffer(): Float32Array {
    return this.histogram;
  }

  public isTargetReached(): boolean {
    return this._targetSamples > 0 && this.totalSamples >= this._targetSamples;
  }

  public setOnStateChange(listener: ((stats: RenderStats) => void) | null): void {
    this.onStateChange = listener;
  }

  private emitStateChange(): void {
    this.onStateChange?.(this.getStats());
  }

  private presentCurrentBuffer(): void {
    const baseBuffer =
      this._isDenoised && this.denoisedImageData
        ? this.denoisedImageData
        : this.imageData;

    if (!this.postProcess.enabled || isPostProcessIdentity(this.postProcess)) {
      this.ctx.putImageData(baseBuffer, 0, 0);
      this.displayImageData = baseBuffer;
      return;
    }

    const processed = applyPostProcess(
      baseBuffer,
      this.postProcess,
      this.transparentBackground
    );
    this.ctx.putImageData(processed, 0, 0);
    this.displayImageData = processed;
  }

  private applyDenoisePass(): void {
    const denoisedHistogram = denoiseHistogram(
      this.histogram,
      this.width,
      this.height,
      this._denoiseStrength
    );
    if (
      !this.denoisedImageData ||
      this.denoisedImageData.width !== this.width ||
      this.denoisedImageData.height !== this.height
    ) {
      this.denoisedImageData = this.ctx.createImageData(this.width, this.height);
    }
    this.toneMapHistogram(denoisedHistogram, this.denoisedImageData);
    this._isDenoised = true;
    this.presentCurrentBuffer();
  }

  public setDenoiseEnabled(enabled: boolean): void {
    if (this._denoiseEnabled === enabled) return;
    this._denoiseEnabled = enabled;

    if (this.plottedSamples > 0) {
      if (!enabled && this._isDenoised) {
        if (!this.hasRawImageData) {
          this.toneMapToRawImageData();
        }
        this._isDenoised = false;
        this.presentCurrentBuffer();
        this.emitStateChange();
      } else if (enabled && this.isTargetReached() && !this._isDenoised) {
        this.applyDenoisePass();
        this.emitStateChange();
      }
    }
  }

  public setDenoiseStrength(strength: number): void {
    const clamped = Number.isFinite(strength)
      ? Math.max(0.1, Math.min(1.0, strength))
      : DEFAULT_DENOISE_STRENGTH;
    if (Math.abs(clamped - this._denoiseStrength) < 1e-6) return;
    this._denoiseStrength = clamped;

    if (this._isDenoised && this.plottedSamples > 0) {
      this.applyDenoisePass();
    }
  }

  public denoiseNow(): void {
    if (this.plottedSamples <= 0) return;
    this.applyDenoisePass();
    this.emitStateChange();
  }

  public setPaused(paused: boolean): void {
    if (paused) {
      if (this._isPaused && !this.autoPausedByTarget) return;
      this._isPaused = true;
      this.autoPausedByTarget = false;
      this.emitStateChange();
      return;
    }

    if (this.isTargetReached()) {
      this._targetSamples = 0;
      this.totalSamples = this.plottedSamples;
    }

    if (!this._isPaused && !this.autoPausedByTarget && !this._isDenoised) return;
    this._isPaused = false;
    this.autoPausedByTarget = false;
    this._isDenoised = false;
    this.emitStateChange();
  }

  public setTargetSamples(targetSamples: number): void {
    const sanitized =
      Number.isFinite(targetSamples) && targetSamples > 0
        ? Math.floor(targetSamples)
        : 0;

    if (sanitized === this._targetSamples) return;
    this._targetSamples = sanitized;

    if (sanitized > 0 && this.plottedSamples >= sanitized) {
      this.totalSamples = sanitized;
      this._isPaused = true;
      this.autoPausedByTarget = true;
      if (this._denoiseEnabled && !this._isDenoised && this.plottedSamples > 0) {
        this.applyDenoisePass();
      }
    } else {
      this.totalSamples = this.plottedSamples;
      if (this.autoPausedByTarget) {
        this._isPaused = false;
        this.autoPausedByTarget = false;
        this._isDenoised = false;
      }
    }

    this.emitStateChange();
  }

  public resetHistogram(): void {
    this.histogram.fill(0);
    this.totalSamples = 0;
    this.plottedSamples = 0;
    this.passes = 0;
    this._isPaused = false;
    this.autoPausedByTarget = false;
    this._isDenoised = false;
    this.hasRawImageData = false;
    this.reseedTrajectory();
    this.emitStateChange();
  }

  public getStats(): RenderStats {
    return {
      totalSamples: this.totalSamples,
      passes: this.passes,
      isPaused: this._isPaused,
      targetSamples: this._targetSamples,
      targetReached: this.isTargetReached(),
      isDenoised: this._isDenoised,
    };
  }

  private nextRandom(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return (x >>> 0) * 2.3283064365386963e-10;
  }

  private reseedTrajectory(): void {
    this.curX = this.nextRandom() * 2 - 1;
    this.curY = this.nextRandom() * 2 - 1;
    this.curZ = 0;
    this.curColor = this.nextRandom();
    this.trajectoryIter = 0;
  }

  private pickTransform(): CompiledTransform {
    const r = this.nextRandom() * this.totalWeight;
    const list = this.compiledTransforms;
    for (let i = 0; i < list.length; i++) {
      if (r <= list[i].cumulativeWeight) {
        return list[i];
      }
    }
    return list[list.length - 1];
  }

  private pickSubTransform(sub: CompiledSubFlame): CompiledTransform {
    const r = this.nextRandom() * sub.totalWeight;
    const list = sub.transforms;
    for (let i = 0; i < list.length; i++) {
      if (r <= list[i].cumulativeWeight) {
        return list[i];
      }
    }
    return list[list.length - 1];
  }

  private stepSubFlameOnce(sub: CompiledSubFlame): boolean {
    const state = sub.state;
    const st = this.pickSubTransform(sub);
    const ax = st.a * state.sx + st.b * state.sy + st.c;
    const ay = st.d * state.sx + st.e * state.sy + st.f;
    const r2 = ax * ax + ay * ay;
    const varCtx = this.subVarCtx;
    const tmp = this.subTmpPoint;
    const rand = this.randFn;

    varCtx.x = ax;
    varCtx.y = ay;
    varCtx.z = state.sz;
    varCtx.r2 = r2;
    varCtx.r = Math.sqrt(r2);
    varCtx.theta = Math.atan2(ay, ax);
    varCtx.c = st.c;
    varCtx.f = st.f;

    let nx = 0;
    let ny = 0;
    let nz = 0;
    const vars = st.variations;
    const params = st.variationParams;
    for (let v = 0; v < vars.length; v++) {
      const entry = vars[v];
      tmp.z = varCtx.z;
      entry.fn(varCtx, tmp, params, rand);
      nx += entry.weight * tmp.x;
      ny += entry.weight * tmp.y;
      nz += entry.weight * tmp.z;
    }

    if (st.postRotateXWeight !== 0) {
      const angle = st.postRotateXWeight * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const ry = ny * cosA - nz * sinA;
      const rz = ny * sinA + nz * cosA;
      ny = ry;
      nz = rz;
    }
    if (st.postRotateYWeight !== 0) {
      const angle = st.postRotateYWeight * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rx = nx * cosA + nz * sinA;
      const rz = -nx * sinA + nz * cosA;
      nx = rx;
      nz = rz;
    }

    if (st.hasFlatten) {
      nz = 0;
    }

    if (st.postTransformEnabled) {
      const postX = st.pa * nx + st.pb * ny + st.pc;
      const postY = st.pd * nx + st.pe * ny + st.pf;
      nx = postX;
      ny = postY;
    }

    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(nz) ||
      Math.abs(nx) > ESCAPE_LIMIT ||
      Math.abs(ny) > ESCAPE_LIMIT ||
      Math.abs(nz) > ESCAPE_LIMIT
    ) {
      return false;
    }

    state.sx = nx;
    state.sy = ny;
    state.sz = nz;
    const subBlend = (1 - st.colorSpeed) * 0.5;
    state.sColor = state.sColor * (1 - subBlend) + st.colorIndex * subBlend;
    state.sIter++;
    return true;
  }

  private warmupSubFlame(sub: CompiledSubFlame): void {
    const state = sub.state;
    state.sx = (this.nextRandom() - 0.5) * 0.2;
    state.sy = (this.nextRandom() - 0.5) * 0.2;
    state.sz = 0;
    state.sColor = this.nextRandom();
    state.sIter = 0;

    for (let i = 0; i < SUBFLAME_WARMUP_ITERATIONS; i++) {
      if (!this.stepSubFlameOnce(sub)) {
        state.sx = (this.nextRandom() - 0.5) * 0.2;
        state.sy = (this.nextRandom() - 0.5) * 0.2;
        state.sz = 0;
        state.sColor = this.nextRandom();
        state.sIter = 0;
      }
    }
  }

  private evaluateSubFlame(sub: CompiledSubFlame, out: Point3D): void {
    const state = sub.state;
    if (state.sIter >= TRAJECTORY_STEPS) {
      this.warmupSubFlame(sub);
    }

    for (let step = 0; step < SUBFLAME_STEPS_PER_EVAL; step++) {
      if (!this.stepSubFlameOnce(sub)) {
        this.warmupSubFlame(sub);
      }
    }

    let fx = state.sx;
    let fy = state.sy;
    let fz = state.sz;
    const finals = sub.finalTransforms;
    const finalCount = finals.length;

    if (finalCount > 0) {
      const varCtx = this.subVarCtx;
      const tmp = this.subTmpPoint;
      const rand = this.randFn;
      let escaped = false;

      for (let fi = 0; fi < finalCount; fi++) {
        const finalTx = finals[fi];
        const fax = finalTx.a * fx + finalTx.b * fy + finalTx.c;
        const fay = finalTx.d * fx + finalTx.e * fy + finalTx.f;
        const fr2 = fax * fax + fay * fay;
        varCtx.x = fax;
        varCtx.y = fay;
        varCtx.z = fz;
        varCtx.r2 = fr2;
        varCtx.r = Math.sqrt(fr2);
        varCtx.theta = Math.atan2(fay, fax);
        varCtx.c = finalTx.c;
        varCtx.f = finalTx.f;

        let outX = 0;
        let outY = 0;
        let outZ = 0;
        const fVars = finalTx.variations;
        const fParams = finalTx.variationParams;
        for (let v = 0; v < fVars.length; v++) {
          const entry = fVars[v];
          tmp.z = varCtx.z;
          entry.fn(varCtx, tmp, fParams, rand);
          outX += entry.weight * tmp.x;
          outY += entry.weight * tmp.y;
          outZ += entry.weight * tmp.z;
        }

        if (finalTx.postRotateXWeight !== 0) {
          const angle = finalTx.postRotateXWeight * Math.PI;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const ry = outY * cosA - outZ * sinA;
          const rz = outY * sinA + outZ * cosA;
          outY = ry;
          outZ = rz;
        }
        if (finalTx.postRotateYWeight !== 0) {
          const angle = finalTx.postRotateYWeight * Math.PI;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const rx = outX * cosA + outZ * sinA;
          const rz = -outX * sinA + outZ * cosA;
          outX = rx;
          outZ = rz;
        }

        if (finalTx.hasFlatten) {
          outZ = 0;
        }

        if (finalTx.postTransformEnabled) {
          const postX = finalTx.pa * outX + finalTx.pb * outY + finalTx.pc;
          const postY = finalTx.pd * outX + finalTx.pe * outY + finalTx.pf;
          outX = postX;
          outY = postY;
        }

        if (
          !Number.isFinite(outX) ||
          !Number.isFinite(outY) ||
          !Number.isFinite(outZ) ||
          Math.abs(outX) > ESCAPE_LIMIT ||
          Math.abs(outY) > ESCAPE_LIMIT ||
          Math.abs(outZ) > ESCAPE_LIMIT
        ) {
          escaped = true;
          break;
        }

        fx = outX;
        fy = outY;
        fz = outZ;
      }

      if (escaped) {
        fx = state.sx;
        fy = state.sy;
        fz = state.sz;
      }
    }

    out.x = fx * sub.scale + sub.offsetX;
    out.y = fy * sub.scale + sub.offsetY;
    out.z = fz * sub.scale;
  }

  private sampleLutRgb(lut: Uint8ClampedArray, colorPos: number, out: RgbSample): void {
    const clamped = colorPos < 0 ? 0 : colorPos > 1 ? 1 : colorPos;
    const lutPos = clamped * 255;
    const lutIdx = lutPos >= 255 ? 254 : Math.floor(lutPos);
    const frac = lutPos - lutIdx;
    const base0 = lutIdx * 3;
    const base1 = base0 + 3;
    out.r = (lut[base0] + (lut[base1] - lut[base0]) * frac) * INV_255;
    out.g = (lut[base0 + 1] + (lut[base1 + 1] - lut[base0 + 1]) * frac) * INV_255;
    out.b = (lut[base0 + 2] + (lut[base1 + 2] - lut[base0 + 2]) * frac) * INV_255;
  }

  public accumulatePass(samplesPerPass = 52000): boolean {
    if (this._isPaused) {
      return false;
    }

    const hasTarget = this._targetSamples > 0;
    const remaining = hasTarget ? this._targetSamples - this.totalSamples : Infinity;
    if (remaining <= 0) {
      if (hasTarget) {
        this.totalSamples = this._targetSamples;
      }
      this._isPaused = true;
      this.autoPausedByTarget = true;
      if (this._denoiseEnabled && !this._isDenoised && this.plottedSamples > 0) {
        this.applyDenoisePass();
      }
      this.emitStateChange();
      return false;
    }

    if (this.compiledTransforms.length === 0 || this.totalWeight <= 0) {
      return false;
    }

    const w = this.width;
    const h = this.height;
    const hist = this.histogram;
    const useDirectRgb = this.histogramStride === 4;
    const parentLut = this.gradientLUT;
    const rgbScratch = this.rgbScratch;
    const subRgbScratch = this.subRgbScratch;
    const subOut = this.subOutPoint;
    const camX = this.camera.x;
    const camY = this.camera.y;
    const scale = this.getScaleMinDim() * 0.5 * this.camera.zoom;
    const halfW = w * 0.5;
    const halfH = h * 0.5;
    const cosR = Math.cos(this.camera.rotation);
    const sinR = Math.sin(this.camera.rotation);
    const camPitchRad = ((this.camera.camPitch ?? 0) * Math.PI) / 180;
    const camYawRad = ((this.camera.camYaw ?? 0) * Math.PI) / 180;
    const camPerspective = Math.max(0, Math.min(1, this.camera.camPerspective ?? 0));
    const camDOF = Math.max(0, Math.min(1, this.camera.camDOF ?? 0));
    const camZFocus =
      typeof this.camera.camZFocus === 'number' && Number.isFinite(this.camera.camZFocus)
        ? this.camera.camZFocus
        : 0;
    const has3DCam =
      camPitchRad !== 0 || camYawRad !== 0 || camPerspective > 0 || camDOF > 0;
    const cosYaw = Math.cos(camYawRad);
    const sinYaw = Math.sin(camYawRad);
    const cosPitch = Math.cos(camPitchRad);
    const sinPitch = Math.sin(camPitchRad);
    const tmp = this.tmpPoint;
    const varCtx = this.varCtx;
    const rand = this.randFn;
    const finalList = this.compiledFinalTransforms;
    const finalCount = finalList.length;
    const coloringMode = this.coloringMode;
    const colorScale = this.colorScale;

    let x = this.curX;
    let y = this.curY;
    let z = this.curZ;
    let color = this.curColor;
    let iter = this.trajectoryIter;
    let plotted = 0;

    for (let s = 0; s < samplesPerPass; s++) {
      if (iter >= TRAJECTORY_STEPS) {
        x = this.nextRandom() * 2 - 1;
        y = this.nextRandom() * 2 - 1;
        z = 0;
        color = this.nextRandom();
        iter = 0;
      }

      const prevX = x;
      const prevY = y;

      const t = this.pickTransform();
      const ax = t.a * x + t.b * y + t.c;
      const ay = t.d * x + t.e * y + t.f;

      const r2 = ax * ax + ay * ay;
      varCtx.x = ax;
      varCtx.y = ay;
      varCtx.z = z;
      varCtx.r2 = r2;
      varCtx.r = Math.sqrt(r2);
      varCtx.theta = Math.atan2(ay, ax);
      varCtx.c = t.c;
      varCtx.f = t.f;

      let nx = 0;
      let ny = 0;
      let nz = 0;
      const vars = t.variations;
      const params = t.variationParams;
      for (let v = 0; v < vars.length; v++) {
        const entry = vars[v];
        tmp.z = varCtx.z;
        entry.fn(varCtx, tmp, params, rand);
        nx += entry.weight * tmp.x;
        ny += entry.weight * tmp.y;
        nz += entry.weight * tmp.z;
      }

      const txSub = t.subflame;
      if (txSub !== null && t.subflameWeight !== 0) {
        this.evaluateSubFlame(txSub, subOut);
        nx += t.subflameWeight * subOut.x;
        ny += t.subflameWeight * subOut.y;
        nz += t.subflameWeight * subOut.z;
      }

      if (t.postRotateXWeight !== 0) {
        const angle = t.postRotateXWeight * Math.PI;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const ry = ny * cosA - nz * sinA;
        const rz = ny * sinA + nz * cosA;
        ny = ry;
        nz = rz;
      }
      if (t.postRotateYWeight !== 0) {
        const angle = t.postRotateYWeight * Math.PI;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const rx = nx * cosA + nz * sinA;
        const rz = -nx * sinA + nz * cosA;
        nx = rx;
        nz = rz;
      }

      if (t.hasFlatten) {
        nz = 0;
      }

      if (t.postTransformEnabled) {
        const postX = t.pa * nx + t.pb * ny + t.pc;
        const postY = t.pd * nx + t.pe * ny + t.pf;
        nx = postX;
        ny = postY;
      }

      if (
        !Number.isFinite(nx) ||
        !Number.isFinite(ny) ||
        !Number.isFinite(nz) ||
        Math.abs(nx) > ESCAPE_LIMIT ||
        Math.abs(ny) > ESCAPE_LIMIT ||
        Math.abs(nz) > ESCAPE_LIMIT
      ) {
        x = this.nextRandom() * 2 - 1;
        y = this.nextRandom() * 2 - 1;
        z = 0;
        color = this.nextRandom();
        iter = 0;
        continue;
      }

      x = nx;
      y = ny;
      z = nz;
      const blend = (1 - t.colorSpeed) * 0.5;
      color = color * (1 - blend) + t.colorIndex * blend;
      iter++;

      if (iter <= SKIP_ITERATIONS) {
        continue;
      }

      let fx = x;
      let fy = y;
      let fz = z;

      if (finalCount > 0) {
        let escaped = false;
        for (let fi = 0; fi < finalCount; fi++) {
          const finalTx = finalList[fi];
          const fax = finalTx.a * fx + finalTx.b * fy + finalTx.c;
          const fay = finalTx.d * fx + finalTx.e * fy + finalTx.f;
          const fr2 = fax * fax + fay * fay;
          varCtx.x = fax;
          varCtx.y = fay;
          varCtx.z = fz;
          varCtx.r2 = fr2;
          varCtx.r = Math.sqrt(fr2);
          varCtx.theta = Math.atan2(fay, fax);
          varCtx.c = finalTx.c;
          varCtx.f = finalTx.f;

          let outX = 0;
          let outY = 0;
          let outZ = 0;
          const fVars = finalTx.variations;
          const fParams = finalTx.variationParams;
          for (let v = 0; v < fVars.length; v++) {
            const entry = fVars[v];
            tmp.z = varCtx.z;
            entry.fn(varCtx, tmp, fParams, rand);
            outX += entry.weight * tmp.x;
            outY += entry.weight * tmp.y;
            outZ += entry.weight * tmp.z;
          }

          const finalSub = finalTx.subflame;
          if (finalSub !== null && finalTx.subflameWeight !== 0) {
            this.evaluateSubFlame(finalSub, subOut);
            outX += finalTx.subflameWeight * subOut.x;
            outY += finalTx.subflameWeight * subOut.y;
            outZ += finalTx.subflameWeight * subOut.z;
          }

          if (finalTx.postRotateXWeight !== 0) {
            const angle = finalTx.postRotateXWeight * Math.PI;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const ry = outY * cosA - outZ * sinA;
            const rz = outY * sinA + outZ * cosA;
            outY = ry;
            outZ = rz;
          }
          if (finalTx.postRotateYWeight !== 0) {
            const angle = finalTx.postRotateYWeight * Math.PI;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const rx = outX * cosA + outZ * sinA;
            const rz = -outX * sinA + outZ * cosA;
            outX = rx;
            outZ = rz;
          }

          if (finalTx.hasFlatten) {
            outZ = 0;
          }

          if (finalTx.postTransformEnabled) {
            const postX = finalTx.pa * outX + finalTx.pb * outY + finalTx.pc;
            const postY = finalTx.pd * outX + finalTx.pe * outY + finalTx.pf;
            outX = postX;
            outY = postY;
          }

          if (
            !Number.isFinite(outX) ||
            !Number.isFinite(outY) ||
            !Number.isFinite(outZ) ||
            Math.abs(outX) > ESCAPE_LIMIT ||
            Math.abs(outY) > ESCAPE_LIMIT ||
            Math.abs(outZ) > ESCAPE_LIMIT
          ) {
            escaped = true;
            break;
          }

          fx = outX;
          fy = outY;
          fz = outZ;
        }

        if (escaped) {
          continue;
        }
      }

      let sampleColor: number;
      if (coloringMode === 'radial') {
        sampleColor = Math.min(1, Math.hypot(fx, fy) * 0.45 * colorScale);
      } else if (coloringMode === 'velocity') {
        sampleColor = Math.min(1, Math.hypot(x - prevX, y - prevY) * 0.6 * colorScale);
      } else if (coloringMode === 'z-depth') {
        sampleColor = Math.max(0, Math.min(1, (fz * 0.35 + 0.5) * colorScale));
      } else if (colorScale === 1) {
        sampleColor = color;
      } else {
        const scaled = color * colorScale;
        sampleColor = scaled <= 0 ? 0 : scaled - Math.floor(scaled);
      }

      let sampleR = 0;
      let sampleG = 0;
      let sampleB = 0;
      if (useDirectRgb) {
        if (txSub !== null && t.subflameWeight !== 0 && txSub.colorMode === 'subflame') {
          this.sampleLutRgb(txSub.gradientLUT, txSub.state.sColor, subRgbScratch);
          sampleR = subRgbScratch.r;
          sampleG = subRgbScratch.g;
          sampleB = subRgbScratch.b;
        } else if (txSub !== null && t.subflameWeight !== 0 && txSub.colorMode === 'blend') {
          this.sampleLutRgb(parentLut, sampleColor, rgbScratch);
          this.sampleLutRgb(txSub.gradientLUT, txSub.state.sColor, subRgbScratch);
          sampleR = (rgbScratch.r + subRgbScratch.r) * 0.5;
          sampleG = (rgbScratch.g + subRgbScratch.g) * 0.5;
          sampleB = (rgbScratch.b + subRgbScratch.b) * 0.5;
        } else {
          this.sampleLutRgb(parentLut, sampleColor, rgbScratch);
          sampleR = rgbScratch.r;
          sampleG = rgbScratch.g;
          sampleB = rgbScratch.b;
        }

        for (let fi = 0; fi < finalCount; fi++) {
          const finalTx = finalList[fi];
          const finalSub = finalTx.subflame;
          if (finalSub !== null && finalTx.subflameWeight !== 0 && finalSub.colorMode !== 'parent') {
            this.sampleLutRgb(finalSub.gradientLUT, finalSub.state.sColor, subRgbScratch);
            if (finalSub.colorMode === 'subflame') {
              sampleR = subRgbScratch.r;
              sampleG = subRgbScratch.g;
              sampleB = subRgbScratch.b;
            } else {
              sampleR = (sampleR + subRgbScratch.r) * 0.5;
              sampleG = (sampleG + subRgbScratch.g) * 0.5;
              sampleB = (sampleB + subRgbScratch.b) * 0.5;
            }
          }
        }
      }

      const dx = fx - camX;
      const dy = fy - camY;
      let rx: number;
      let ry: number;
      if (has3DCam) {
        const yx = dx * cosYaw + fz * sinYaw;
        const yz = -dx * sinYaw + fz * cosYaw;
        const py3 = dy * cosPitch - yz * sinPitch;
        const pz3 = dy * sinPitch + yz * cosPitch;

        rx = yx * cosR - py3 * sinR;
        ry = yx * sinR + py3 * cosR;

        if (camPerspective > 0) {
          const denom = Math.max(0.15, 1.0 - pz3 * camPerspective);
          rx /= denom;
          ry /= denom;
        }

        if (camDOF > 0) {
          const blurRadius = Math.abs(pz3 - camZFocus) * camDOF * 0.15;
          if (blurRadius > 0) {
            const dofAngle = TWO_PI * this.nextRandom();
            const dofRad = Math.sqrt(this.nextRandom()) * blurRadius;
            rx += dofRad * Math.cos(dofAngle);
            ry += dofRad * Math.sin(dofAngle);
          }
        }
      } else {
        rx = dx * cosR - dy * sinR;
        ry = dx * sinR + dy * cosR;
      }

      const px = Math.floor(halfW + rx * scale);
      const py = Math.floor(halfH - ry * scale);

      if (px >= 0 && px < w && py >= 0 && py < h) {
        if (useDirectRgb) {
          const pixelOffset = (py * w + px) * 4;
          hist[pixelOffset] += sampleR;
          hist[pixelOffset + 1] += sampleG;
          hist[pixelOffset + 2] += sampleB;
          hist[pixelOffset + 3] += 1;
        } else {
          const pixelOffset = (py * w + px) * 2;
          hist[pixelOffset] += sampleColor;
          hist[pixelOffset + 1] += 1;
        }
      }

      plotted++;
      if (plotted >= remaining) {
        break;
      }
    }

    this.curX = x;
    this.curY = y;
    this.curZ = z;
    this.curColor = color;
    this.trajectoryIter = iter;
    this.plottedSamples += plotted;
    this.totalSamples += plotted;
    this.passes += 1;

    if (hasTarget && this.totalSamples >= this._targetSamples) {
      this.totalSamples = this._targetSamples;
      this._isPaused = true;
      this.autoPausedByTarget = true;
      this.emitStateChange();
    }

    return true;
  }

  private toneMapHistogram(hist: Float32Array, targetImageData: ImageData): void {
    const pixelCount = this.width * this.height;
    const isRgbHist = hist.length >= pixelCount * 4;
    const lut = this.gradientLUT;
    const data = targetImageData.data;
    const transparent = this.transparentBackground;

    const gamma = Math.max(0.2, this.toneMapping.gamma);
    const invGamma = 1 / gamma;
    const brightness = Math.max(0.05, this.toneMapping.brightness);
    const vibrancy = Math.max(0, Math.min(1, this.toneMapping.vibrancy));
    const oneMinusVib = 1 - vibrancy;

    const minDim = this.getScaleMinDim();
    const baseScale = minDim * 0.5 * 0.7;
    const currentScale = Math.max(1e-6, minDim * 0.5 * this.camera.zoom);
    const densityScale = Math.max(0.05, Math.min(4.0, (baseScale / currentScale) ** 2));
    const avgSamplesPerPixel = Math.max(
      0.18,
      (this.plottedSamples / Math.max(1, pixelCount)) * densityScale
    );
    const normFactor = 1 / avgSamplesPerPixel;
    const logRangeScale = 0.34;

    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const histIdx = isRgbHist ? idx : i * 2;
      const count = isRgbHist ? hist[histIdx + 3] : hist[histIdx + 1];

      if (count <= 0) {
        if (transparent) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
        } else {
          data[idx] = BG_R;
          data[idx + 1] = BG_G;
          data[idx + 2] = BG_B;
          data[idx + 3] = 255;
        }
        continue;
      }

      const normAlpha = count * normFactor;
      const logDensity = Math.log10(1 + normAlpha * brightness) * logRangeScale;
      const alpha = logDensity > 1 ? 1 : logDensity;
      const alphaGamma = Math.pow(alpha, invGamma);

      let avgR: number;
      let avgG: number;
      let avgB: number;

      if (isRgbHist) {
        const invCount = 1 / count;
        const rRaw = hist[histIdx] * invCount;
        const gRaw = hist[histIdx + 1] * invCount;
        const bRaw = hist[histIdx + 2] * invCount;
        avgR = rRaw < 0 ? 0 : rRaw > 1 ? 1 : rRaw;
        avgG = gRaw < 0 ? 0 : gRaw > 1 ? 1 : gRaw;
        avgB = bRaw < 0 ? 0 : bRaw > 1 ? 1 : bRaw;
      } else {
        const avgColorRaw = hist[histIdx] / count;
        const avgColor = avgColorRaw < 0 ? 0 : avgColorRaw > 1 ? 1 : avgColorRaw;
        const lutPos = avgColor * 255;
        const lutIdx = lutPos >= 255 ? 254 : Math.floor(lutPos);
        const frac = lutPos - lutIdx;
        const base0 = lutIdx * 3;
        const base1 = base0 + 3;

        avgR = (lut[base0] + (lut[base1] - lut[base0]) * frac) * INV_255;
        avgG = (lut[base0 + 1] + (lut[base1 + 1] - lut[base0 + 1]) * frac) * INV_255;
        avgB = (lut[base0 + 2] + (lut[base1 + 2] - lut[base0 + 2]) * frac) * INV_255;
      }

      if (transparent) {
        const rCol = vibrancy * avgR + oneMinusVib * Math.pow(avgR, invGamma);
        const gCol = vibrancy * avgG + oneMinusVib * Math.pow(avgG, invGamma);
        const bCol = vibrancy * avgB + oneMinusVib * Math.pow(avgB, invGamma);

        const rVal = rCol * 255;
        const gVal = gCol * 255;
        const bVal = bCol * 255;
        const aVal = alphaGamma * 255;

        data[idx] = rVal > 255 ? 255 : rVal < 0 ? 0 : rVal;
        data[idx + 1] = gVal > 255 ? 255 : gVal < 0 ? 0 : gVal;
        data[idx + 2] = bVal > 255 ? 255 : bVal < 0 ? 0 : bVal;
        data[idx + 3] = aVal > 255 ? 255 : aVal < 0 ? 0 : aVal;
      } else {
        const rOut =
          vibrancy * (avgR * alphaGamma) +
          oneMinusVib * Math.pow(Math.min(1, avgR * alpha), invGamma);
        const gOut =
          vibrancy * (avgG * alphaGamma) +
          oneMinusVib * Math.pow(Math.min(1, avgG * alpha), invGamma);
        const bOut =
          vibrancy * (avgB * alphaGamma) +
          oneMinusVib * Math.pow(Math.min(1, avgB * alpha), invGamma);

        const rVal = BG_R + rOut * (255 - BG_R);
        const gVal = BG_G + gOut * (255 - BG_G);
        const bVal = BG_B + bOut * (255 - BG_B);

        data[idx] = rVal > 255 ? 255 : rVal < 0 ? 0 : rVal;
        data[idx + 1] = gVal > 255 ? 255 : gVal < 0 ? 0 : gVal;
        data[idx + 2] = bVal > 255 ? 255 : bVal < 0 ? 0 : bVal;
        data[idx + 3] = 255;
      }
    }
  }

  private toneMapToRawImageData(): void {
    this.toneMapHistogram(this.histogram, this.imageData);
    this.hasRawImageData = true;
  }

  public renderToCanvas(): void {
    const wasDenoised = this._isDenoised;
    const shouldDenoise =
      this.plottedSamples > 0 &&
      ((this.isTargetReached() && this._denoiseEnabled) ||
        (this._isPaused && this._isDenoised));

    if (shouldDenoise) {
      this.hasRawImageData = false;
      this.applyDenoisePass();
    } else {
      this.toneMapToRawImageData();
      this._isDenoised = false;
      this.presentCurrentBuffer();
    }

    if (this._isDenoised !== wasDenoised) {
      this.emitStateChange();
    }
  }
}
