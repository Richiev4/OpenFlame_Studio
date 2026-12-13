import type {
  Camera,
  ColoringMode,
  GradientStop,
  PostProcessSettings,
  SolidShadingSettings,
  ToneMapping,
  Transform,
} from '../types/flame';
import { DEFAULT_DENOISE_STRENGTH, FlameRenderer } from './FlameRenderer';
import { buildGradientLUT } from './gradient';

export interface ExportResolutionOption {
  id: string;
  label: string;
  width: number;
  height: number;
}

export interface ExportQualityOption {
  id: string;
  label: string;
  samples: number;
  hint: string;
}

export const EXPORT_RESOLUTIONS: readonly ExportResolutionOption[] = [
  { id: '1080p', label: '1920 × 1080 (Full HD)', width: 1920, height: 1080 },
  { id: '1440p', label: '2560 × 1440 (QHD)', width: 2560, height: 1440 },
  { id: '4k', label: '3840 × 2160 (4K UHD)', width: 3840, height: 2160 },
  { id: 'square-2k', label: '2048 × 2048 (Square)', width: 2048, height: 2048 },
];

export const EXPORT_QUALITIES: readonly ExportQualityOption[] = [
  { id: '5m', label: '5M Samples', samples: 5_000_000, hint: 'Fast' },
  { id: '25m', label: '25M Samples', samples: 25_000_000, hint: 'Detailed' },
  { id: '50m', label: '50M Samples', samples: 50_000_000, hint: 'High' },
  { id: '100m', label: '100M Samples', samples: 100_000_000, hint: 'Ultra' },
];

export interface ExportProgress {
  percent: number;
  accumulatedSamples: number;
  targetSamples: number;
  stage: 'rendering' | 'denoising' | 'encoding';
}

export interface HighResExportConfig {
  width: number;
  height: number;
  targetSamples: number;
  transforms: readonly Transform[];
  finalTransforms?: readonly Transform[];
  camera: Camera;
  toneMapping: ToneMapping;
  gradientStops: readonly GradientStop[];
  coloringMode?: ColoringMode;
  colorScale?: number;
  transparentBackground: boolean;
  postProcess?: PostProcessSettings;
  shading3D?: SolidShadingSettings;
  exportZBuffer?: boolean;
  denoiseEnabled?: boolean;
  denoiseStrength?: number;
  filename?: string;
  onProgress?: (progress: ExportProgress) => void;
}

export interface HighResExportResult {
  cancelled: boolean;
  filename: string;
}

const CHUNK_SAMPLES = 90_000;
const FRAME_BUDGET_MS = 14;

export class HighResExporter {
  private cancelled = false;
  private rafId: number | null = null;
  private timeoutId: number | null = null;

  public cancel(): void {
    this.cancelled = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }

  public exportPNG(config: HighResExportConfig): Promise<HighResExportResult> {
    this.cancelled = false;
    const filename =
      config.filename ??
      `openflame-${config.width}x${config.height}-${Date.now()}.png`;

    return new Promise((resolve, reject) => {
      const canvas = document.createElement('canvas');
      let renderer: FlameRenderer;

      try {
        renderer = new FlameRenderer(canvas);
        renderer.setTargetSamples(0);
        renderer.resize(config.width, config.height);
        renderer.setTransforms(config.transforms);
        renderer.setFinalTransforms(config.finalTransforms ?? []);
        renderer.setCamera(config.camera);
        if (config.coloringMode) {
          renderer.setColoringMode(config.coloringMode);
        }
        if (typeof config.colorScale === 'number') {
          renderer.setColorScale(config.colorScale);
        }
        renderer.setGradientLUT(buildGradientLUT(config.gradientStops));
        renderer.setToneMapping(config.toneMapping);
        renderer.setTransparentBackground(config.transparentBackground);
        if (config.postProcess) {
          renderer.setPostProcess(config.postProcess);
        }
        if (config.shading3D) {
          renderer.setSolidShading(config.shading3D);
        }
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to initialize exporter'));
        return;
      }

      const targetSamples = Math.max(100_000, Math.floor(config.targetSamples));
      const maxRequestedIterations = targetSamples * 2;
      let requestedIterations = 0;

      const scheduleNext = (fn: () => void) => {
        if (typeof requestAnimationFrame === 'function') {
          this.rafId = requestAnimationFrame(() => {
            this.rafId = null;
            fn();
          });
        } else {
          this.timeoutId = window.setTimeout(() => {
            this.timeoutId = null;
            fn();
          }, 0);
        }
      };

      const encodeAndDownload = () => {
        if (this.cancelled) {
          resolve({ cancelled: true, filename });
          return;
        }

        const stats = renderer.getStats();
        config.onProgress?.({
          percent: 99,
          accumulatedSamples: Math.min(targetSamples, stats.totalSamples),
          targetSamples,
          stage: 'encoding',
        });

        const triggerDownload = (blob: Blob, downloadFilename: string) => {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = downloadFilename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        };

        const exportDepthAndFinish = () => {
          if (!config.exportZBuffer) {
            config.onProgress?.({
              percent: 100,
              accumulatedSamples: targetSamples,
              targetSamples,
              stage: 'encoding',
            });
            resolve({ cancelled: false, filename });
            return;
          }

          const depthCanvas = document.createElement('canvas');
          depthCanvas.width = config.width;
          depthCanvas.height = config.height;
          const depthCtx = depthCanvas.getContext('2d');
          if (depthCtx) {
            depthCtx.putImageData(renderer.exportZBufferImageData(), 0, 0);
            const depthFilename = filename.replace(/(\.png)?$/i, '_depth.png');
            depthCanvas.toBlob((depthBlob) => {
              if (!this.cancelled && depthBlob) {
                triggerDownload(depthBlob, depthFilename);
              }
              config.onProgress?.({
                percent: 100,
                accumulatedSamples: targetSamples,
                targetSamples,
                stage: 'encoding',
              });
              resolve({ cancelled: false, filename });
            }, 'image/png');
            return;
          }

          config.onProgress?.({
            percent: 100,
            accumulatedSamples: targetSamples,
            targetSamples,
            stage: 'encoding',
          });
          resolve({ cancelled: false, filename });
        };

        canvas.toBlob((blob) => {
          if (this.cancelled) {
            resolve({ cancelled: true, filename });
            return;
          }
          if (!blob) {
            reject(new Error('Failed to encode PNG image'));
            return;
          }

          triggerDownload(blob, filename);
          exportDepthAndFinish();
        }, 'image/png');
      };

      const finishExport = () => {
        if (this.cancelled) {
          resolve({ cancelled: true, filename });
          return;
        }

        const isFlameShading = !config.shading3D || config.shading3D.mode === 'flame';
        const shouldDenoise = (config.denoiseEnabled ?? true) && isFlameShading;
        if (shouldDenoise) {
          const stats = renderer.getStats();
          config.onProgress?.({
            percent: 98,
            accumulatedSamples: Math.min(targetSamples, stats.totalSamples),
            targetSamples,
            stage: 'denoising',
          });

          scheduleNext(() => {
            if (this.cancelled) {
              resolve({ cancelled: true, filename });
              return;
            }
            renderer.setDenoiseStrength(
              config.denoiseStrength ?? DEFAULT_DENOISE_STRENGTH
            );
            renderer.denoiseNow();
            encodeAndDownload();
          });
          return;
        }

        renderer.renderToCanvas();
        encodeAndDownload();
      };

      const step = () => {
        if (this.cancelled) {
          resolve({ cancelled: true, filename });
          return;
        }

        const startTime = performance.now();
        let accumulated = renderer.getStats().totalSamples;

        while (
          accumulated < targetSamples &&
          requestedIterations < maxRequestedIterations &&
          performance.now() - startTime < FRAME_BUDGET_MS
        ) {
          const remaining = targetSamples - accumulated;
          const batch = Math.min(CHUNK_SAMPLES, Math.max(25_000, remaining + 2048));
          renderer.accumulatePass(batch);
          requestedIterations += batch;
          accumulated = renderer.getStats().totalSamples;
        }

        const percent = Math.min(98, Math.round((accumulated / targetSamples) * 98));
        config.onProgress?.({
          percent,
          accumulatedSamples: Math.min(targetSamples, accumulated),
          targetSamples,
          stage: 'rendering',
        });

        if (accumulated >= targetSamples || requestedIterations >= maxRequestedIterations) {
          scheduleNext(finishExport);
        } else {
          scheduleNext(step);
        }
      };

      scheduleNext(step);
    });
  }
}
