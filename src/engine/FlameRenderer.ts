import type {
  BokehShape,
  Camera,
  ColoringMode,
  Point2D,
  Point3D,
  PostProcessSettings,
  RenderStats,
  SolidShadingSettings,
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
  hasPreFlatten: boolean;
  preRotateXWeight: number;
  preRotateYWeight: number;
  preZTranslateWeight: number;
  preZScaleWeight: number;
  hasPreZScale: boolean;
  postRotateXWeight: number;
  postRotateYWeight: number;
  postZTranslateWeight: number;
  postZScaleWeight: number;
  hasPostZScale: boolean;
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
const Z_EMPTY = -1e9;
const Z_EMPTY_THRESHOLD = -1e8;
export const DEFAULT_TARGET_SAMPLES = 50_000_000;
export const DEFAULT_DENOISE_STRENGTH = 0.5;

export const DEFAULT_SOLID_SHADING_SETTINGS: Readonly<SolidShadingSettings> = {
  mode: 'flame',
  ambient: 0.34,
  diffuse: 0.85,
  specular: 0.45,
  shininess: 20,
  lightAzimuth: 40,
  lightElevation: 45,
  depthFog: 0.25,
  aoStrength: 0.35,
};

export function cloneSolidShadingSettings(
  settings?: Partial<SolidShadingSettings>
): SolidShadingSettings {
  const mode =
    settings?.mode === 'solid' || settings?.mode === 'depth' || settings?.mode === 'flame'
      ? settings.mode
      : DEFAULT_SOLID_SHADING_SETTINGS.mode;
  const num = (val: unknown, fallback: number, min: number, max: number): number =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(min, Math.min(max, val))
      : fallback;
  return {
    mode,
    ambient: num(settings?.ambient, DEFAULT_SOLID_SHADING_SETTINGS.ambient, 0, 1),
    diffuse: num(settings?.diffuse, DEFAULT_SOLID_SHADING_SETTINGS.diffuse, 0, 2),
    specular: num(settings?.specular, DEFAULT_SOLID_SHADING_SETTINGS.specular, 0, 2),
    shininess: num(settings?.shininess, DEFAULT_SOLID_SHADING_SETTINGS.shininess, 4, 64),
    lightAzimuth: num(
      settings?.lightAzimuth,
      DEFAULT_SOLID_SHADING_SETTINGS.lightAzimuth,
      -180,
      180
    ),
    lightElevation: num(
      settings?.lightElevation,
      DEFAULT_SOLID_SHADING_SETTINGS.lightElevation,
      -90,
      90
    ),
    depthFog: num(settings?.depthFog, DEFAULT_SOLID_SHADING_SETTINGS.depthFog, 0, 1),
    aoStrength: num(settings?.aoStrength, DEFAULT_SOLID_SHADING_SETTINGS.aoStrength, 0, 1),
  };
}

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
  private zBuffer: Float32Array;
  private solidFrontBuffer: Float32Array | null = null;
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
  private solidShading: SolidShadingSettings = cloneSolidShadingSettings();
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
    this.zBuffer = new Float32Array(1);
    this.zBuffer[0] = Z_EMPTY;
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
    this.zBuffer = new Float32Array(nextW * nextH);
    this.solidFrontBuffer =
      this.solidShading.mode === 'solid'
        ? new Float32Array(nextW * nextH * this.histogramStride)
        : null;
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
    let hasPreFlatten = false;
    let preRotateXWeight = 0;
    let preRotateYWeight = 0;
    let preZTranslateWeight = 0;
    let preZScaleWeight = 1;
    let hasPreZScale = false;
    let postRotateXWeight = 0;
    let postRotateYWeight = 0;
    let postZTranslateWeight = 0;
    let postZScaleWeight = 1;
    let hasPostZScale = false;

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
        if (def.id === 'pre_flatten') {
          hasPreFlatten = true;
          continue;
        }
        if (def.id === 'pre_rotate_x') {
          preRotateXWeight = w;
          continue;
        }
        if (def.id === 'pre_rotate_y') {
          preRotateYWeight = w;
          continue;
        }
        if (def.id === 'pre_ztranslate') {
          preZTranslateWeight = w;
          continue;
        }
        if (def.id === 'pre_zscale') {
          preZScaleWeight = w;
          hasPreZScale = true;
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
        if (def.id === 'post_ztranslate') {
          postZTranslateWeight = w;
          continue;
        }
        if (def.id === 'post_zscale') {
          postZScaleWeight = w;
          hasPostZScale = true;
          continue;
        }
        if (def.id === 'post_flatten') {
          hasFlatten = true;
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
      hasPreFlatten,
      preRotateXWeight,
      preRotateYWeight,
      preZTranslateWeight,
      preZScaleWeight,
      hasPreZScale,
      postRotateXWeight,
      postRotateYWeight,
      postZTranslateWeight,
      postZScaleWeight,
      hasPostZScale,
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
      if (this.solidShading.mode === 'solid') {
        this.solidFrontBuffer = new Float32Array(expectedLength);
      }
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
      this.renderToCanvas();
      return;
    }
    this.presentCurrentBuffer();
  }

  public setSolidShading(settings: SolidShadingSettings): void {
    const prevMode = this.solidShading.mode;
    this.solidShading = cloneSolidShadingSettings(settings);
    if (this.solidShading.mode === 'solid') {
      const expectedLength = this.width * this.height * this.histogramStride;
      if (!this.solidFrontBuffer || this.solidFrontBuffer.length !== expectedLength) {
        this.solidFrontBuffer = new Float32Array(expectedLength);
      }
    }
    if (prevMode !== this.solidShading.mode || this.solidShading.mode === 'solid') {
      this.renderToCanvas();
    }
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
    this.zBuffer.fill(Z_EMPTY);
    if (this.solidFrontBuffer) {
      this.solidFrontBuffer.fill(0);
    }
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
    let px3 = ax;
    let py3 = ay;
    let pz3 = state.sz;
    if (st.hasPreFlatten) {
      pz3 = 0;
    }
    if (st.preZTranslateWeight !== 0) {
      pz3 += st.preZTranslateWeight;
    }
    if (st.hasPreZScale) {
      pz3 *= st.preZScaleWeight;
    }
    if (st.preRotateXWeight !== 0) {
      const angle = st.preRotateXWeight * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const ry = py3 * cosA - pz3 * sinA;
      const rz = py3 * sinA + pz3 * cosA;
      py3 = ry;
      pz3 = rz;
    }
    if (st.preRotateYWeight !== 0) {
      const angle = st.preRotateYWeight * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rx = px3 * cosA + pz3 * sinA;
      const rz = -px3 * sinA + pz3 * cosA;
      px3 = rx;
      pz3 = rz;
    }
    const r2 = px3 * px3 + py3 * py3;
    const varCtx = this.subVarCtx;
    const tmp = this.subTmpPoint;
    const rand = this.randFn;

    varCtx.x = px3;
    varCtx.y = py3;
    varCtx.z = pz3;
    varCtx.r2 = r2;
    varCtx.r = Math.sqrt(r2);
    varCtx.theta = Math.atan2(py3, px3);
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

    if (st.hasPostZScale) {
      nz *= st.postZScaleWeight;
    }
    if (st.postZTranslateWeight !== 0) {
      nz += st.postZTranslateWeight;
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
        let fpx3 = fax;
        let fpy3 = fay;
        let fpz3 = fz;
        if (finalTx.hasPreFlatten) {
          fpz3 = 0;
        }
        if (finalTx.preZTranslateWeight !== 0) {
          fpz3 += finalTx.preZTranslateWeight;
        }
        if (finalTx.hasPreZScale) {
          fpz3 *= finalTx.preZScaleWeight;
        }
        if (finalTx.preRotateXWeight !== 0) {
          const angle = finalTx.preRotateXWeight * Math.PI;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const ry = fpy3 * cosA - fpz3 * sinA;
          const rz = fpy3 * sinA + fpz3 * cosA;
          fpy3 = ry;
          fpz3 = rz;
        }
        if (finalTx.preRotateYWeight !== 0) {
          const angle = finalTx.preRotateYWeight * Math.PI;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const rx = fpx3 * cosA + fpz3 * sinA;
          const rz = -fpx3 * sinA + fpz3 * cosA;
          fpx3 = rx;
          fpz3 = rz;
        }
        const fr2 = fpx3 * fpx3 + fpy3 * fpy3;
        varCtx.x = fpx3;
        varCtx.y = fpy3;
        varCtx.z = fpz3;
        varCtx.r2 = fr2;
        varCtx.r = Math.sqrt(fr2);
        varCtx.theta = Math.atan2(fpy3, fpx3);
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

        if (finalTx.hasPostZScale) {
          outZ *= finalTx.postZScaleWeight;
        }
        if (finalTx.postZTranslateWeight !== 0) {
          outZ += finalTx.postZTranslateWeight;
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
    const zBuf = this.zBuffer;
    const solidFront = this.solidShading.mode === 'solid' ? this.solidFrontBuffer : null;
    const useDirectRgb = this.histogramStride === 4;
    const parentLut = this.gradientLUT;
    const rgbScratch = this.rgbScratch;
    const subRgbScratch = this.subRgbScratch;
    const subOut = this.subOutPoint;
    const camX = this.camera.x;
    const camY = this.camera.y;
    const camZ =
      typeof this.camera.camZ === 'number' && Number.isFinite(this.camera.camZ)
        ? this.camera.camZ
        : 0;
    const scale = this.getScaleMinDim() * 0.5 * this.camera.zoom;
    const halfW = w * 0.5;
    const halfH = h * 0.5;
    const cosR = Math.cos(this.camera.rotation);
    const sinR = Math.sin(this.camera.rotation);
    const camPitchRad = ((this.camera.camPitch ?? 0) * Math.PI) / 180;
    const camYawRad = ((this.camera.camYaw ?? 0) * Math.PI) / 180;
    const camBankRad = ((this.camera.camBank ?? 0) * Math.PI) / 180;
    const camPerspective = Math.max(0, Math.min(1, this.camera.camPerspective ?? 0));
    const camDOF = Math.max(0, Math.min(1, this.camera.camDOF ?? 0));
    const camZFocus =
      typeof this.camera.camZFocus === 'number' && Number.isFinite(this.camera.camZFocus)
        ? this.camera.camZFocus
        : 0;
    const dofShape: BokehShape = this.camera.camDOFShape ?? 'circle';
    const dofSides =
      typeof this.camera.camDOFSides === 'number' && Number.isFinite(this.camera.camDOFSides)
        ? Math.max(3, Math.min(12, Math.round(this.camera.camDOFSides)))
        : 6;
    const dofExponent =
      typeof this.camera.camDOFExponent === 'number' &&
      Number.isFinite(this.camera.camDOFExponent)
        ? Math.max(0.5, Math.min(4.0, this.camera.camDOFExponent))
        : 2.0;
    const has3DCam =
      camPitchRad !== 0 ||
      camYawRad !== 0 ||
      camBankRad !== 0 ||
      camZ !== 0 ||
      camPerspective > 0 ||
      camDOF > 0;
    const cosYaw = Math.cos(camYawRad);
    const sinYaw = Math.sin(camYawRad);
    const cosPitch = Math.cos(camPitchRad);
    const sinPitch = Math.sin(camPitchRad);
    const cosBank = Math.cos(camBankRad);
    const sinBank = Math.sin(camBankRad);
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
      let px3 = ax;
      let py3 = ay;
      let pz3 = z;
      if (t.hasPreFlatten) {
        pz3 = 0;
      }
      if (t.preZTranslateWeight !== 0) {
        pz3 += t.preZTranslateWeight;
      }
      if (t.hasPreZScale) {
        pz3 *= t.preZScaleWeight;
      }
      if (t.preRotateXWeight !== 0) {
        const angle = t.preRotateXWeight * Math.PI;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const ry = py3 * cosA - pz3 * sinA;
        const rz = py3 * sinA + pz3 * cosA;
        py3 = ry;
        pz3 = rz;
      }
      if (t.preRotateYWeight !== 0) {
        const angle = t.preRotateYWeight * Math.PI;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const rx = px3 * cosA + pz3 * sinA;
        const rz = -px3 * sinA + pz3 * cosA;
        px3 = rx;
        pz3 = rz;
      }

      const r2 = px3 * px3 + py3 * py3;
      varCtx.x = px3;
      varCtx.y = py3;
      varCtx.z = pz3;
      varCtx.r2 = r2;
      varCtx.r = Math.sqrt(r2);
      varCtx.theta = Math.atan2(py3, px3);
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

      if (t.hasPostZScale) {
        nz *= t.postZScaleWeight;
      }
      if (t.postZTranslateWeight !== 0) {
        nz += t.postZTranslateWeight;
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
          let fpx3 = fax;
          let fpy3 = fay;
          let fpz3 = fz;
          if (finalTx.hasPreFlatten) {
            fpz3 = 0;
          }
          if (finalTx.preZTranslateWeight !== 0) {
            fpz3 += finalTx.preZTranslateWeight;
          }
          if (finalTx.hasPreZScale) {
            fpz3 *= finalTx.preZScaleWeight;
          }
          if (finalTx.preRotateXWeight !== 0) {
            const angle = finalTx.preRotateXWeight * Math.PI;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const ry = fpy3 * cosA - fpz3 * sinA;
            const rz = fpy3 * sinA + fpz3 * cosA;
            fpy3 = ry;
            fpz3 = rz;
          }
          if (finalTx.preRotateYWeight !== 0) {
            const angle = finalTx.preRotateYWeight * Math.PI;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const rx = fpx3 * cosA + fpz3 * sinA;
            const rz = -fpx3 * sinA + fpz3 * cosA;
            fpx3 = rx;
            fpz3 = rz;
          }
          const fr2 = fpx3 * fpx3 + fpy3 * fpy3;
          varCtx.x = fpx3;
          varCtx.y = fpy3;
          varCtx.z = fpz3;
          varCtx.r2 = fr2;
          varCtx.r = Math.sqrt(fr2);
          varCtx.theta = Math.atan2(fpy3, fpx3);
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

          if (finalTx.hasPostZScale) {
            outZ *= finalTx.postZScaleWeight;
          }
          if (finalTx.postZTranslateWeight !== 0) {
            outZ += finalTx.postZTranslateWeight;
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
      let depthZ = fz - camZ;
      if (has3DCam) {
        const yx = dx * cosYaw + depthZ * sinYaw;
        const yz = -dx * sinYaw + depthZ * cosYaw;
        const py3 = dy * cosPitch - yz * sinPitch;
        depthZ = dy * sinPitch + yz * cosPitch;

        rx = yx * cosR - py3 * sinR;
        ry = yx * sinR + py3 * cosR;

        if (camBankRad !== 0) {
          const bx = rx * cosBank - ry * sinBank;
          const by = rx * sinBank + ry * cosBank;
          rx = bx;
          ry = by;
        }

        if (camPerspective > 0) {
          const denom = 1.0 - depthZ * camPerspective;
          if (denom <= 0.05) {
            plotted++;
            if (plotted >= remaining) {
              break;
            }
            continue;
          }
          const invDenom = 1.0 / denom;
          rx *= invDenom;
          ry *= invDenom;
        }

        if (camDOF > 0) {
          const blurRadius = Math.abs(depthZ - camZFocus) * camDOF * 0.15;
          if (blurRadius > 0) {
            const dofAngle = TWO_PI * this.nextRandom();
            const u = this.nextRandom();
            const radial = dofExponent === 2 ? Math.sqrt(u) : Math.pow(u, 1 / dofExponent);
            if (dofShape === 'polygon') {
              const sector = TWO_PI / dofSides;
              const halfSector = sector * 0.5;
              const local = (((dofAngle % sector) + sector) % sector) - halfSector;
              const polyEdge = Math.cos(halfSector) / Math.max(0.15, Math.cos(local));
              const dofRad = radial * blurRadius * polyEdge;
              rx += dofRad * Math.cos(dofAngle);
              ry += dofRad * Math.sin(dofAngle);
            } else if (dofShape === 'ring') {
              const dofRad = blurRadius * (0.72 + 0.28 * radial);
              rx += dofRad * Math.cos(dofAngle);
              ry += dofRad * Math.sin(dofAngle);
            } else if (dofShape === 'star') {
              const lobe = 0.58 + 0.42 * Math.cos(dofSides * dofAngle);
              const dofRad = radial * blurRadius * lobe;
              rx += dofRad * Math.cos(dofAngle);
              ry += dofRad * Math.sin(dofAngle);
            } else if (dofShape === 'heart') {
              const st = Math.sin(dofAngle);
              const hx = st * st * st;
              const hy =
                (13 * Math.cos(dofAngle) -
                  5 * Math.cos(2 * dofAngle) -
                  2 * Math.cos(3 * dofAngle) -
                  Math.cos(4 * dofAngle)) *
                0.0625;
              rx += hx * radial * blurRadius;
              ry += hy * radial * blurRadius;
            } else {
              const dofRad = radial * blurRadius;
              rx += dofRad * Math.cos(dofAngle);
              ry += dofRad * Math.sin(dofAngle);
            }
          }
        }
      } else {
        rx = dx * cosR - dy * sinR;
        ry = dx * sinR + dy * cosR;
      }

      const px = Math.floor(halfW + rx * scale);
      const py = Math.floor(halfH - ry * scale);

      if (px >= 0 && px < w && py >= 0 && py < h) {
        const pixelIndex = py * w + px;
        const prevZ = zBuf[pixelIndex];
        if (depthZ > prevZ) {
          zBuf[pixelIndex] = depthZ;
        }

        if (useDirectRgb) {
          const pixelOffset = pixelIndex * 4;
          hist[pixelOffset] += sampleR;
          hist[pixelOffset + 1] += sampleG;
          hist[pixelOffset + 2] += sampleB;
          hist[pixelOffset + 3] += 1;

          if (solidFront !== null) {
            if (prevZ <= Z_EMPTY_THRESHOLD || depthZ - prevZ > 0.025) {
              solidFront[pixelOffset] = sampleR;
              solidFront[pixelOffset + 1] = sampleG;
              solidFront[pixelOffset + 2] = sampleB;
              solidFront[pixelOffset + 3] = 1;
            } else if (prevZ - depthZ <= 0.025) {
              solidFront[pixelOffset] += sampleR;
              solidFront[pixelOffset + 1] += sampleG;
              solidFront[pixelOffset + 2] += sampleB;
              solidFront[pixelOffset + 3] += 1;
            }
          }
        } else {
          const pixelOffset = pixelIndex * 2;
          hist[pixelOffset] += sampleColor;
          hist[pixelOffset + 1] += 1;

          if (solidFront !== null) {
            if (prevZ <= Z_EMPTY_THRESHOLD || depthZ - prevZ > 0.025) {
              solidFront[pixelOffset] = sampleColor;
              solidFront[pixelOffset + 1] = 1;
            } else if (prevZ - depthZ <= 0.025) {
              solidFront[pixelOffset] += sampleColor;
              solidFront[pixelOffset + 1] += 1;
            }
          }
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

  private toneMapDepthBuffer(targetImageData: ImageData, forceOpaqueBlack = false): void {
    const w = this.width;
    const h = this.height;
    const pixelCount = w * h;
    const zBuf = this.zBuffer;
    const data = targetImageData.data;
    const transparent = !forceOpaqueBlack && this.transparentBackground;

    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 0; i < pixelCount; i++) {
      const z = zBuf[i];
      if (z > Z_EMPTY_THRESHOLD) {
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
      }
    }

    const zSpan = zMax > zMin ? zMax - zMin : 1;
    const invSpan = 1 / zSpan;

    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const z = zBuf[i];
      if (z <= Z_EMPTY_THRESHOLD) {
        if (transparent) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
        } else {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 255;
        }
        continue;
      }
      const norm = zMax > zMin ? Math.max(0, Math.min(1, (z - zMin) * invSpan)) : 0.75;
      const val = Math.round(norm * 255);
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }

  private toneMapSolid(targetImageData: ImageData): void {
    const w = this.width;
    const h = this.height;
    const pixelCount = w * h;
    const hist = this.histogram;
    const front = this.solidFrontBuffer;
    const zBuf = this.zBuffer;
    const isRgbHist = hist.length >= pixelCount * 4;
    const useFront = front !== null && front.length === hist.length;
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
    const logRangeScale = 0.38;

    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 0; i < pixelCount; i++) {
      const z = zBuf[i];
      if (z > Z_EMPTY_THRESHOLD) {
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
      }
    }
    const zSpan = zMax > zMin ? Math.max(0.05, zMax - zMin) : 1;
    const invZSpan = 1 / zSpan;
    const depthTol = Math.max(0.02, zSpan * 0.12);
    const invDepthTolSq = 1 / (depthTol * depthTol);
    const normalGain = currentScale * 0.75;

    const s = this.solidShading;
    const azRad = (s.lightAzimuth * Math.PI) / 180;
    const elRad = (s.lightElevation * Math.PI) / 180;
    const lx = Math.cos(elRad) * Math.sin(azRad);
    const ly = Math.sin(elRad);
    const lz = Math.cos(elRad) * Math.cos(azRad);
    const hxRaw = lx;
    const hyRaw = ly;
    const hzRaw = lz + 1;
    const hLen = Math.max(1e-6, Math.hypot(hxRaw, hyRaw, hzRaw));
    const hx = hxRaw / hLen;
    const hy = hyRaw / hLen;
    const hz = hzRaw / hLen;

    const aoRadius = Math.max(2, Math.min(6, Math.round(minDim * 0.005)));
    const aoMaxDelta = zSpan * 0.35;
    const aoDirsX = [-1, 1, 0, 0, -1, 1, -1, 1];
    const aoDirsY = [0, 0, -1, 1, -1, -1, 1, 1];

    const bgNormR = BG_R * INV_255;
    const bgNormG = BG_G * INV_255;
    const bgNormB = BG_B * INV_255;

    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const i = rowOffset + x;
        const idx = i * 4;
        const z0 = zBuf[i];
        const histIdx = isRgbHist ? idx : i * 2;
        const histCount = isRgbHist ? hist[histIdx + 3] : hist[histIdx + 1];

        if (histCount <= 0 || z0 <= Z_EMPTY_THRESHOLD) {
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

        // Front-surface albedo lookup (with fallback to full histogram if mode toggled mid-render)
        let avgR: number;
        let avgG: number;
        let avgB: number;

        const frontCount = useFront ? (isRgbHist ? front[histIdx + 3] : front[histIdx + 1]) : 0;
        const srcBuf = frontCount > 0 ? front! : hist;
        const srcCount = frontCount > 0 ? frontCount : histCount;

        if (isRgbHist) {
          const invCount = 1 / srcCount;
          avgR = Math.max(0, Math.min(1, srcBuf[histIdx] * invCount));
          avgG = Math.max(0, Math.min(1, srcBuf[histIdx + 1] * invCount));
          avgB = Math.max(0, Math.min(1, srcBuf[histIdx + 2] * invCount));
        } else {
          const avgColor = Math.max(0, Math.min(1, srcBuf[histIdx] / srcCount));
          const lutPos = avgColor * 255;
          const lutIdx = lutPos >= 255 ? 254 : Math.floor(lutPos);
          const frac = lutPos - lutIdx;
          const base0 = lutIdx * 3;
          const base1 = base0 + 3;
          avgR = (lut[base0] + (lut[base1] - lut[base0]) * frac) * INV_255;
          avgG = (lut[base0 + 1] + (lut[base1 + 1] - lut[base0 + 1]) * frac) * INV_255;
          avgB = (lut[base0 + 2] + (lut[base1 + 2] - lut[base0 + 2]) * frac) * INV_255;
        }

        const baseR = vibrancy * avgR + oneMinusVib * Math.pow(avgR, invGamma);
        const baseG = vibrancy * avgG + oneMinusVib * Math.pow(avgG, invGamma);
        const baseB = vibrancy * avgB + oneMinusVib * Math.pow(avgB, invGamma);

        // Bilateral-weighted 5x5 local Z gradient for smooth surface normal
        let sumDx = 0;
        let sumDy = 0;
        let sumWx = 0;
        let sumWy = 0;
        const yMin = y - 2 < 0 ? 0 : y - 2;
        const yMax = y + 2 >= h ? h - 1 : y + 2;
        const xMin = x - 2 < 0 ? 0 : x - 2;
        const xMax = x + 2 >= w ? w - 1 : x + 2;

        for (let ny = yMin; ny <= yMax; ny++) {
          const dy = ny - y;
          const nRow = ny * w;
          for (let nx = xMin; nx <= xMax; nx++) {
            const dx = nx - x;
            if (dx === 0 && dy === 0) continue;
            const nz = zBuf[nRow + nx];
            if (nz <= Z_EMPTY_THRESHOLD) continue;
            const dz = nz - z0;
            const distSq = dx * dx + dy * dy;
            const wgt = Math.exp(-distSq * 0.35 - dz * dz * invDepthTolSq);
            if (dx !== 0) {
              const wx = wgt / Math.abs(dx);
              sumDx += (dz / dx) * wx;
              sumWx += wx;
            }
            if (dy !== 0) {
              const wy = wgt / Math.abs(dy);
              // Screen y grows downward while world y grows upward
              sumDy += (-dz / dy) * wy;
              sumWy += wy;
            }
          }
        }

        const dzdx = sumWx > 1e-5 ? (sumDx / sumWx) * normalGain : 0;
        const dzdy = sumWy > 1e-5 ? (sumDy / sumWy) * normalGain : 0;
        const nLen = Math.hypot(dzdx, dzdy, 1);
        const nx = -dzdx / nLen;
        const ny = -dzdy / nLen;
        const nz = 1 / nLen;

        // Screen-space ambient occlusion from Z-buffer
        let ao = 1;
        if (s.aoStrength > 0) {
          let occ = 0;
          let samples = 0;
          for (let d = 0; d < 8; d++) {
            const sx = x + aoDirsX[d] * aoRadius;
            const sy = y + aoDirsY[d] * aoRadius;
            if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
              const sz = zBuf[sy * w + sx];
              if (sz > Z_EMPTY_THRESHOLD) {
                samples++;
                const diff = sz - z0;
                if (diff > 0.002 && diff < aoMaxDelta) {
                  occ += Math.min(1, diff / (aoMaxDelta * 0.45));
                }
              }
            }
          }
          if (samples > 0) {
            ao = 1 - s.aoStrength * Math.min(1, occ / samples);
          }
        }

        const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
        const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
        const spec = s.specular > 0 ? Math.pow(ndoth, s.shininess) * s.specular : 0;
        const rim = Math.pow(Math.max(0, 1 - nz), 2.5) * 0.22;

        const diffTerm = s.ambient * ao + s.diffuse * ndotl * (0.45 + 0.55 * ao);
        const specTerm = spec * (0.35 + 0.65 * ao);

        let rLit = baseR * diffTerm + specTerm + baseR * rim;
        let gLit = baseG * diffTerm + specTerm + baseG * rim;
        let bLit = baseB * diffTerm + specTerm + baseB * rim;

        if (s.depthFog > 0 && zMax > zMin) {
          const fogT = Math.max(0, Math.min(1, (zMax - z0) * invZSpan)) * s.depthFog;
          rLit = rLit * (1 - fogT) + bgNormR * fogT;
          gLit = gLit * (1 - fogT) + bgNormG * fogT;
          bLit = bLit * (1 - fogT) + bgNormB * fogT;
        }

        // Solid coverage alpha from log-density (boosted slightly so surfaces solidify fast)
        const normAlpha = histCount * normFactor;
        const logDensity = Math.log10(1 + normAlpha * brightness * 1.65) * logRangeScale;
        const alpha = logDensity > 1 ? 1 : logDensity;
        const alphaGamma = Math.pow(alpha, invGamma);

        if (transparent) {
          const rVal = Math.min(1, Math.max(0, rLit)) * 255;
          const gVal = Math.min(1, Math.max(0, gLit)) * 255;
          const bVal = Math.min(1, Math.max(0, bLit)) * 255;
          const aVal = alphaGamma * 255;
          data[idx] = rVal > 255 ? 255 : rVal < 0 ? 0 : rVal;
          data[idx + 1] = gVal > 255 ? 255 : gVal < 0 ? 0 : gVal;
          data[idx + 2] = bVal > 255 ? 255 : bVal < 0 ? 0 : bVal;
          data[idx + 3] = aVal > 255 ? 255 : aVal < 0 ? 0 : aVal;
        } else {
          const rOut = Math.min(1, Math.max(0, rLit)) * alphaGamma;
          const gOut = Math.min(1, Math.max(0, gLit)) * alphaGamma;
          const bOut = Math.min(1, Math.max(0, bLit)) * alphaGamma;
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
  }

  public exportZBufferImageData(): ImageData {
    const zImage = this.ctx.createImageData(this.width, this.height);
    this.toneMapDepthBuffer(zImage, true);
    return zImage;
  }

  private toneMapToRawImageData(): void {
    if (this.solidShading.mode === 'depth') {
      this.toneMapDepthBuffer(this.imageData, false);
    } else if (this.solidShading.mode === 'solid') {
      this.toneMapSolid(this.imageData);
    } else {
      this.toneMapHistogram(this.histogram, this.imageData);
    }
    this.hasRawImageData = true;
  }

  public renderToCanvas(): void {
    const wasDenoised = this._isDenoised;
    const isFlameMode = this.solidShading.mode === 'flame';
    const shouldDenoise =
      isFlameMode &&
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
