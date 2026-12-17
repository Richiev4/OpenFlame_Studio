import type {
  Camera,
  ColoringMode,
  PostProcessSettings,
  RenderBackend,
  RenderStats,
  SolidShadingSettings,
  ToneMapping,
  Transform,
} from '../types/flame';
import {
  cloneSolidShadingSettings,
  DEFAULT_DENOISE_STRENGTH,
  DEFAULT_TARGET_SAMPLES,
  FlameRenderer,
} from './FlameRenderer';
import { buildGradientLUT, GRADIENT_PRESETS } from './gradient';
import {
  clonePostProcessSettings,
  createDefaultPostProcessSettings,
} from './postProcess';
import {
  webgpuDeviceManager,
  type SharedWebGPUContext,
} from './webgpu/WebGPUDeviceManager';
import { WebGPUFlameRenderer } from './webgpu/WebGPUFlameRenderer';

const BACKEND_STORAGE_KEY = 'openflame_render_backend_v1';

export function loadSavedRenderBackend(): RenderBackend {
  if (typeof window === 'undefined') return 'gpu';
  try {
    const raw = window.localStorage.getItem(BACKEND_STORAGE_KEY);
    if (raw === 'cpu' || raw === 'gpu') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'gpu';
}

export function persistRenderBackend(backend: RenderBackend): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKEND_STORAGE_KEY, backend);
  } catch {
    // ignore storage errors
  }
}

export interface EngineStatus {
  requestedBackend: RenderBackend;
  activeBackend: RenderBackend;
  webgpuAvailable: boolean;
  webgpuProbed: boolean;
  adapterLabel: string | null;
  fallbackReason: string | null;
}

export class FlameEngineController {
  private readonly cpuCanvas: HTMLCanvasElement;
  private readonly gpuCanvas: HTMLCanvasElement;
  private readonly cpuRenderer: FlameRenderer;
  private gpuRenderer: WebGPUFlameRenderer | null = null;

  private requestedBackend: RenderBackend;
  private activeBackend: RenderBackend = 'cpu';
  private webgpuAvailable = false;
  private webgpuProbed = false;
  private adapterLabel: string | null = null;
  private gpuUnavailableReason: string | null = null;
  private gpuShaderFallbackReason: string | null = null;
  private fallbackReason: string | null = null;
  private isReconciling = false;
  private unsubscribeLost: (() => void) | null = null;
  private disposed = false;

  // Cached flame & viewport state for seamless engine switches
  private width = 1;
  private height = 1;
  private scaleRefWidth: number | null = null;
  private scaleRefHeight: number | null = null;
  private transforms: Transform[] = [];
  private finalTransforms: Transform[] = [];
  private camera: Camera = { x: 0, y: 0, zoom: 0.7, rotation: 0 };
  private toneMapping: ToneMapping = { gamma: 2.2, brightness: 4.5, vibrancy: 0.75 };
  private gradientLUT: Uint8ClampedArray = buildGradientLUT(GRADIENT_PRESETS[0].stops);
  private coloringMode: ColoringMode = 'ifs';
  private colorScale = 1.0;
  private transparentBackground = false;
  private postProcess: PostProcessSettings = createDefaultPostProcessSettings();
  private solidShading: SolidShadingSettings = cloneSolidShadingSettings();
  private targetSamples = DEFAULT_TARGET_SAMPLES;
  private denoiseEnabled = true;
  private denoiseStrength = DEFAULT_DENOISE_STRENGTH;

  private onStateChange: ((stats: RenderStats) => void) | null = null;
  private onStatusChange: ((status: EngineStatus) => void) | null = null;

  constructor(
    cpuCanvas: HTMLCanvasElement,
    gpuCanvas: HTMLCanvasElement,
    initialRequestedBackend: RenderBackend = 'gpu'
  ) {
    this.cpuCanvas = cpuCanvas;
    this.gpuCanvas = gpuCanvas;
    this.requestedBackend = initialRequestedBackend;
    this.cpuRenderer = new FlameRenderer(cpuCanvas);
    this.cpuRenderer.setOnStateChange((stats) => {
      if (this.activeBackend === 'cpu') {
        this.emitStats(stats);
      }
    });

    this.syncCanvasVisibility();
    this.unsubscribeLost = webgpuDeviceManager.onDeviceLost((msg) => {
      if (this.disposed) return;
      this.webgpuAvailable = false;
      this.gpuUnavailableReason = `GPU context lost (${msg})`;
      if (this.gpuRenderer) {
        this.gpuRenderer.dispose();
        this.gpuRenderer = null;
      }
      this.reconcileActiveBackend();
    });

    void this.initWebGPU();
  }

  private async initWebGPU(): Promise<void> {
    const shared = await webgpuDeviceManager.getContext();
    if (this.disposed) return;

    this.webgpuProbed = true;
    const cap = webgpuDeviceManager.getCachedCapability();
    if (shared && cap?.available) {
      this.webgpuAvailable = true;
      this.adapterLabel = shared.adapterLabel;
      this.gpuUnavailableReason = null;
      this.ensureGpuRenderer(shared);
    } else {
      this.webgpuAvailable = false;
      this.adapterLabel = null;
      this.gpuUnavailableReason = cap?.reason ?? 'WebGPU unavailable';
    }

    this.reconcileActiveBackend();
  }

  private ensureGpuRenderer(shared: SharedWebGPUContext): boolean {
    if (this.gpuRenderer) return true;
    try {
      const renderer = new WebGPUFlameRenderer(shared, this.gpuCanvas);
      renderer.setOnStateChange((stats) => {
        if (this.activeBackend === 'gpu') {
          this.emitStats(stats);
        }
      });
      renderer.setOnPipelineError((reason) => {
        if (this.disposed) return;
        this.gpuShaderFallbackReason = reason
          ? 'GPU shader fallback'
          : 'GPU shader error';
        if (!this.isReconciling) {
          this.reconcileActiveBackend();
        }
      });
      this.gpuRenderer = renderer;
      return true;
    } catch (err) {
      this.webgpuAvailable = false;
      this.gpuUnavailableReason =
        err instanceof Error ? err.message : 'Failed to initialize WebGPU renderer';
      return false;
    }
  }

  private computeDesiredBackend(): { backend: RenderBackend; reason: string | null } {
    if (this.requestedBackend === 'cpu') {
      return { backend: 'cpu', reason: null };
    }
    if (!this.webgpuAvailable || !this.gpuRenderer) {
      return {
        backend: 'cpu',
        reason: this.webgpuProbed
          ? (this.gpuUnavailableReason ?? 'WebGPU unavailable')
          : null,
      };
    }
    if (this.gpuShaderFallbackReason) {
      return { backend: 'cpu', reason: this.gpuShaderFallbackReason };
    }
    return { backend: 'gpu', reason: null };
  }

  private syncCanvasVisibility(): void {
    const showGpu = this.activeBackend === 'gpu';
    this.gpuCanvas.style.display = showGpu ? 'block' : 'none';
    this.cpuCanvas.style.display = showGpu ? 'none' : 'block';
  }

  private syncStateToActiveRenderer(): void {
    const active = this.getActiveRenderer();
    active.setTargetSamples(this.targetSamples);
    active.setDenoiseEnabled(this.denoiseEnabled);
    active.setDenoiseStrength(this.denoiseStrength);
    active.setScaleReferenceSize(this.scaleRefWidth, this.scaleRefHeight);
    active.resize(this.width, this.height);
    active.setTransforms(this.transforms);
    active.setFinalTransforms(this.finalTransforms);
    active.setCamera(this.camera);
    active.setColoringMode(this.coloringMode);
    active.setColorScale(this.colorScale);
    active.setGradientLUT(this.gradientLUT);
    active.setToneMapping(this.toneMapping);
    active.setTransparentBackground(this.transparentBackground);
    active.setPostProcess(this.postProcess);
    active.setSolidShading(this.solidShading);
  }

  private reconcileActiveBackend(): void {
    if (this.disposed || this.isReconciling) return;
    this.isReconciling = true;
    try {
      for (let pass = 0; pass < 2; pass++) {
        const { backend: nextBackend, reason } = this.computeDesiredBackend();
        const backendChanged = nextBackend !== this.activeBackend;
        const reasonChanged = reason !== this.fallbackReason;

        this.fallbackReason = reason;

        if (backendChanged) {
          // Pause the outgoing renderer so it stays idle
          this.getActiveRenderer().setPaused(true);
          this.activeBackend = nextBackend;
          this.syncCanvasVisibility();
          this.syncStateToActiveRenderer();
          if (this.activeBackend === 'gpu' && this.gpuShaderFallbackReason) {
            continue;
          }
          this.emitStatus();
          this.emitStats(this.getActiveRenderer().getStats());
          return;
        }

        if (reasonChanged) {
          this.emitStatus();
          this.emitStats(this.getActiveRenderer().getStats());
        } else {
          this.emitStatus();
        }
        return;
      }
    } finally {
      this.isReconciling = false;
    }
  }

  private getActiveRenderer(): FlameRenderer | WebGPUFlameRenderer {
    if (this.activeBackend === 'gpu' && this.gpuRenderer) {
      return this.gpuRenderer;
    }
    return this.cpuRenderer;
  }

  private emitStatus(): void {
    if (!this.disposed) {
      this.onStatusChange?.(this.getStatus());
    }
  }

  private emitStats(stats: RenderStats): void {
    if (!this.disposed) {
      this.onStateChange?.({
        ...stats,
        backend: this.activeBackend,
        fallbackReason: this.fallbackReason,
      });
    }
  }

  public getStatus(): EngineStatus {
    return {
      requestedBackend: this.requestedBackend,
      activeBackend: this.activeBackend,
      webgpuAvailable: this.webgpuAvailable,
      webgpuProbed: this.webgpuProbed,
      adapterLabel: this.adapterLabel,
      fallbackReason: this.fallbackReason,
    };
  }

  public setRequestedBackend(backend: RenderBackend): void {
    if (this.requestedBackend === backend) return;
    this.requestedBackend = backend;
    persistRenderBackend(backend);

    if (backend === 'gpu' && !this.gpuRenderer) {
      const cached = webgpuDeviceManager.getCachedContext();
      if (cached) {
        this.webgpuAvailable = true;
        this.ensureGpuRenderer(cached);
      } else {
        void this.initWebGPU();
      }
    }

    this.reconcileActiveBackend();
  }

  public setOnStatusChange(listener: ((status: EngineStatus) => void) | null): void {
    this.onStatusChange = listener;
    if (listener) {
      listener(this.getStatus());
    }
  }

  public setOnStateChange(listener: ((stats: RenderStats) => void) | null): void {
    this.onStateChange = listener;
  }

  public get isPaused(): boolean {
    return this.getActiveRenderer().isPaused;
  }

  public getStats(): RenderStats {
    return {
      ...this.getActiveRenderer().getStats(),
      backend: this.activeBackend,
      fallbackReason: this.fallbackReason,
    };
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.getActiveRenderer().resize(this.width, this.height);
  }

  public setScaleReferenceSize(width: number | null, height: number | null): void {
    this.scaleRefWidth = width;
    this.scaleRefHeight = height;
    this.getActiveRenderer().setScaleReferenceSize(width, height);
  }

  public setTransforms(transforms: readonly Transform[]): void {
    this.transforms = [...transforms];
    this.gpuShaderFallbackReason = null;
    const prevBackend = this.activeBackend;
    this.reconcileActiveBackend();
    if (this.activeBackend === prevBackend) {
      this.getActiveRenderer().setTransforms(this.transforms);
    }
  }

  public setFinalTransforms(transforms: readonly Transform[]): void {
    const bothEmpty = this.finalTransforms.length === 0 && transforms.length === 0;
    this.finalTransforms = [...transforms];
    if (!bothEmpty) {
      this.gpuShaderFallbackReason = null;
    }
    const prevBackend = this.activeBackend;
    this.reconcileActiveBackend();
    if (this.activeBackend === prevBackend) {
      this.getActiveRenderer().setFinalTransforms(this.finalTransforms);
    }
  }

  public setCamera(camera: Camera): void {
    this.camera = { ...camera };
    this.getActiveRenderer().setCamera(this.camera);
  }

  public setToneMapping(toneMapping: ToneMapping): void {
    this.toneMapping = { ...toneMapping };
    this.getActiveRenderer().setToneMapping(this.toneMapping);
  }

  public setGradientLUT(lut: Uint8ClampedArray): void {
    this.gradientLUT = lut;
    this.getActiveRenderer().setGradientLUT(lut);
  }

  public setColoringMode(mode: ColoringMode): void {
    this.coloringMode = mode;
    this.getActiveRenderer().setColoringMode(mode);
  }

  public setColorScale(scale: number): void {
    this.colorScale = scale;
    this.getActiveRenderer().setColorScale(scale);
  }

  public setTransparentBackground(transparent: boolean): void {
    this.transparentBackground = transparent;
    this.getActiveRenderer().setTransparentBackground(transparent);
  }

  public setPostProcess(settings: PostProcessSettings): void {
    this.postProcess = clonePostProcessSettings(settings);
    this.getActiveRenderer().setPostProcess(this.postProcess);
  }

  public setSolidShading(settings: SolidShadingSettings): void {
    this.solidShading = cloneSolidShadingSettings(settings);
    this.getActiveRenderer().setSolidShading(this.solidShading);
  }

  public setTargetSamples(targetSamples: number): void {
    this.targetSamples = targetSamples;
    this.getActiveRenderer().setTargetSamples(targetSamples);
  }

  public setDenoiseEnabled(enabled: boolean): void {
    this.denoiseEnabled = enabled;
    this.getActiveRenderer().setDenoiseEnabled(enabled);
  }

  public setDenoiseStrength(strength: number): void {
    this.denoiseStrength = strength;
    this.getActiveRenderer().setDenoiseStrength(strength);
  }

  public denoiseNow(): void {
    this.getActiveRenderer().denoiseNow();
  }

  public setPaused(paused: boolean): void {
    this.getActiveRenderer().setPaused(paused);
  }

  public accumulatePass(): boolean {
    if (this.activeBackend === 'gpu' && this.gpuRenderer) {
      // GPU handles ~1.05M samples per frame effortlessly (~18x CPU's 56k/frame)
      return this.gpuRenderer.accumulatePass(1_048_576);
    }
    return this.cpuRenderer.accumulatePass(56_000);
  }

  public renderToCanvas(): void {
    this.getActiveRenderer().renderToCanvas();
  }

  public getActiveCanvasForCapture(): HTMLCanvasElement {
    if (this.activeBackend === 'gpu' && this.gpuRenderer) {
      // Ensure swapchain texture has the latest frame before synchronous drawImage thumbnail grab
      this.gpuRenderer.renderToCanvas();
      return this.gpuCanvas;
    }
    return this.cpuCanvas;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeLost?.();
    this.unsubscribeLost = null;
    this.onStateChange = null;
    this.onStatusChange = null;
    this.cpuRenderer.setOnStateChange(null);
    if (this.gpuRenderer) {
      this.gpuRenderer.dispose();
      this.gpuRenderer = null;
    }
  }
}
