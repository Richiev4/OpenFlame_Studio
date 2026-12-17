import type {
  BokehShape,
  Camera,
  ColoringMode,
  PostProcessSettings,
  RenderStats,
  SolidShadingSettings,
  ToneMapping,
  Transform,
} from '../../types/flame';
import {
  cloneSolidShadingSettings,
  DEFAULT_DENOISE_STRENGTH,
  DEFAULT_TARGET_SAMPLES,
} from '../FlameRenderer';
import { buildGradientLUT, GRADIENT_PRESETS } from '../gradient';
import {
  buildPostProcessLUT,
  clonePostProcessSettings,
  createDefaultPostProcessSettings,
  isPostProcessIdentity,
} from '../postProcess';
import {
  webgpuDeviceManager,
  type SharedWebGPUContext,
} from './WebGPUDeviceManager';
import {
  getWebGPUCanvasContext,
  GPU_BUFFER_USAGE,
  GPU_MAP_MODE,
  type GPUBufferLike,
  type GPUCanvasContextLike,
  type GPUCommandEncoderLike,
  type GPUComputePipelineLike,
  type GPUDeviceLike,
  type GPURenderPipelineLike,
} from './webgpuTypes';
import {
  orderedU32ToFloatJS,
  WGSL_BLOOM_BLUR_H,
  WGSL_BLOOM_BLUR_V,
  WGSL_BLOOM_COMPOSITE,
  WGSL_BLOOM_EXTRACT,
  WGSL_CLEAR_BUFFERS,
  WGSL_DENOISE_AND_TONEMAP,
  WGSL_POST_GRADE,
  WGSL_PRESENT_RENDER,
  WGSL_TONEMAP_AND_SHADE,
  WGSL_Z_RANGE_REDUCE,
  Z_EMPTY_ORDERED_U32,
  Z_EMPTY_THRESH_ORDERED_U32,
} from './wgslDisplay';
import {
  buildChaosComputeWGSL,
  packTransformsForGPU,
  type PackedGPUTransforms,
} from './wgslVariations';

const CHAOS_WORKGROUP_SIZE = 128;
const GPU_THREAD_COUNT = 16384; // 128 workgroups × 128 threads — saturates desktop & laptop GPUs cleanly
const CHAOS_SKIP_ITERS = 20;

function computeColorMatrixJS(hueShiftDeg: number, saturation: number): Float32Array {
  const rad = (hueShiftDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const h00 = 0.213 + 0.787 * cosA - 0.213 * sinA;
  const h01 = 0.715 - 0.715 * cosA - 0.715 * sinA;
  const h02 = 0.072 - 0.072 * cosA + 0.928 * sinA;

  const h10 = 0.213 - 0.213 * cosA + 0.143 * sinA;
  const h11 = 0.715 + 0.285 * cosA + 0.14 * sinA;
  const h12 = 0.072 - 0.072 * cosA - 0.283 * sinA;

  const h20 = 0.213 - 0.213 * cosA - 0.787 * sinA;
  const h21 = 0.715 - 0.715 * cosA + 0.715 * sinA;
  const h22 = 0.072 + 0.928 * cosA + 0.072 * sinA;

  const s = Math.max(0, Math.min(2, saturation));
  const invS = 1 - s;
  const lr = 0.2126 * invS;
  const lg = 0.7152 * invS;
  const lb = 0.0722 * invS;

  const s00 = lr + s;
  const s01 = lg;
  const s02 = lb;
  const s10 = lr;
  const s11 = lg + s;
  const s12 = lb;
  const s20 = lr;
  const s21 = lg;
  const s22 = lb + s;

  const m = new Float32Array(9);
  m[0] = s00 * h00 + s01 * h10 + s02 * h20;
  m[1] = s00 * h01 + s01 * h11 + s02 * h21;
  m[2] = s00 * h02 + s01 * h12 + s02 * h22;
  m[3] = s10 * h00 + s11 * h10 + s12 * h20;
  m[4] = s10 * h01 + s11 * h11 + s12 * h21;
  m[5] = s10 * h02 + s11 * h12 + s12 * h22;
  m[6] = s20 * h00 + s21 * h10 + s22 * h20;
  m[7] = s20 * h01 + s21 * h11 + s22 * h21;
  m[8] = s20 * h02 + s21 * h12 + s22 * h22;
  return m;
}

export class WebGPUFlameRenderer {
  private readonly shared: SharedWebGPUContext;
  private readonly device: GPUDeviceLike;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly gpuCtx: GPUCanvasContextLike | null;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private scaleRefCssWidth: number | null = null;
  private scaleRefCssHeight: number | null = null;

  private rawTransforms: Transform[] = [];
  private rawFinalTransforms: Transform[] = [];
  private packed: PackedGPUTransforms | null = null;
  private chaosPipeline: GPUComputePipelineLike | null = null;
  private chaosSignature = '';
  private pipelineErrorReason: string | null = null;
  private onPipelineError: ((reason: string) => void) | null = null;
  private useDirectRgb = false;
  private subflameCount = 0;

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
  private confirmedPlottedSamples = 0;
  private attemptedSamples = 0;
  private survivalRate = 1.0;
  private statsGeneration = 0;
  private statsReadbackInFlight = false;
  private passes = 0;
  private _isPaused = false;
  private _targetSamples = DEFAULT_TARGET_SAMPLES;
  private autoPausedByTarget = false;
  private _denoiseEnabled = true;
  private _denoiseStrength = DEFAULT_DENOISE_STRENGTH;
  private _isDenoised = false;
  private dispatchCounter = 1;
  private disposed = false;

  private onStateChange: ((stats: RenderStats) => void) | null = null;

  // Static pipelines from device manager
  private readonly clearPipeline: GPUComputePipelineLike;
  private readonly zRangePipeline: GPUComputePipelineLike;
  private readonly toneMapPipeline: GPUComputePipelineLike;
  private readonly denoiseTonePipeline: GPUComputePipelineLike;
  private readonly postGradePipeline: GPUComputePipelineLike;
  private readonly bloomExtractPipeline: GPUComputePipelineLike;
  private readonly bloomBlurHPipeline: GPUComputePipelineLike;
  private readonly bloomBlurVPipeline: GPUComputePipelineLike;
  private readonly bloomCompositePipeline: GPUComputePipelineLike;
  private readonly presentPipeline: GPURenderPipelineLike | null;

  // Fixed-size GPU buffers
  private chaosUniformBuf: GPUBufferLike;
  private clearUniformBuf: GPUBufferLike;
  private zRangeUniformBuf: GPUBufferLike;
  private zRangeBuf: GPUBufferLike;
  private toneUniformBuf: GPUBufferLike;
  private denoiseUniformBuf: GPUBufferLike;
  private postGradeUniformBuf: GPUBufferLike;
  private postLUTBuf: GPUBufferLike;
  private bloomUniformBuf: GPUBufferLike;
  private presentUniformBuf: GPUBufferLike;
  private gradientLUTBuf: GPUBufferLike;
  private threadStateBuf: GPUBufferLike;
  private statsReadbackBuf: GPUBufferLike;

  // Transform dynamic buffers
  private transformBuf: GPUBufferLike;
  private varEntryBuf: GPUBufferLike;
  private paramBuf: GPUBufferLike;

  // Resolution-dependent storage buffers
  private histBuf: GPUBufferLike;
  private zBuf: GPUBufferLike;
  private frontBuf: GPUBufferLike;
  private basePixelBuf: GPUBufferLike;
  private denoisedPixelBuf: GPUBufferLike | null = null;
  private gradedPixelBuf: GPUBufferLike;
  private bloomBufA: GPUBufferLike;
  private bloomBufB: GPUBufferLike;
  private allocatedPixels = 0;
  private allocatedBloomPixels = 0;

  constructor(shared: SharedWebGPUContext, canvas: HTMLCanvasElement | null) {
    this.shared = shared;
    this.device = shared.device;
    this.canvas = canvas;

    if (canvas) {
      const ctx = getWebGPUCanvasContext(canvas);
      if (!ctx) {
        throw new Error('Unable to acquire WebGPU canvas context');
      }
      this.gpuCtx = ctx;
      this.gpuCtx.configure({
        device: this.device,
        format: shared.canvasFormat,
        alphaMode: 'premultiplied',
      });
    } else {
      this.gpuCtx = null;
    }

    this.clearPipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'clear-buffers',
      WGSL_CLEAR_BUFFERS
    );
    this.zRangePipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'z-range-reduce',
      WGSL_Z_RANGE_REDUCE
    );
    this.toneMapPipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'tonemap-shade',
      WGSL_TONEMAP_AND_SHADE
    );
    this.denoiseTonePipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'denoise-tonemap',
      WGSL_DENOISE_AND_TONEMAP
    );
    this.postGradePipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'post-grade',
      WGSL_POST_GRADE
    );
    this.bloomExtractPipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'bloom-extract',
      WGSL_BLOOM_EXTRACT
    );
    this.bloomBlurHPipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'bloom-blur-h',
      WGSL_BLOOM_BLUR_H
    );
    this.bloomBlurVPipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'bloom-blur-v',
      WGSL_BLOOM_BLUR_V
    );
    this.bloomCompositePipeline = webgpuDeviceManager.getOrCreateComputePipeline(
      'bloom-composite',
      WGSL_BLOOM_COMPOSITE
    );
    this.presentPipeline = this.gpuCtx
      ? webgpuDeviceManager.getOrCreateRenderPipeline('present', WGSL_PRESENT_RENDER)
      : null;

    this.chaosUniformBuf = this.device.createBuffer({
      size: 128,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.clearUniformBuf = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.zRangeUniformBuf = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.zRangeBuf = this.device.createBuffer({
      size: 8,
      usage:
        GPU_BUFFER_USAGE.STORAGE |
        GPU_BUFFER_USAGE.COPY_DST |
        GPU_BUFFER_USAGE.COPY_SRC,
    });
    this.toneUniformBuf = this.device.createBuffer({
      size: 112,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.denoiseUniformBuf = this.device.createBuffer({
      size: 64,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.postGradeUniformBuf = this.device.createBuffer({
      size: 64,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.postLUTBuf = this.device.createBuffer({
      size: 256 * 4,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.bloomUniformBuf = this.device.createBuffer({
      size: 48,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.presentUniformBuf = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.gradientLUTBuf = this.device.createBuffer({
      size: 256 * 16,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.threadStateBuf = this.device.createBuffer({
      size: GPU_THREAD_COUNT * 32,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.statsReadbackBuf = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.MAP_READ | GPU_BUFFER_USAGE.COPY_DST,
    });

    this.transformBuf = this.device.createBuffer({
      size: 128,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.varEntryBuf = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.paramBuf = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });

    // Allocate initial 1x1 pixel buffers (+ 16 bytes for GPU stats counters)
    this.histBuf = this.device.createBuffer({
      size: 8 + 16,
      usage:
        GPU_BUFFER_USAGE.STORAGE |
        GPU_BUFFER_USAGE.COPY_DST |
        GPU_BUFFER_USAGE.COPY_SRC,
    });
    this.zBuf = this.device.createBuffer({
      size: 4,
      usage:
        GPU_BUFFER_USAGE.STORAGE |
        GPU_BUFFER_USAGE.COPY_DST |
        GPU_BUFFER_USAGE.COPY_SRC,
    });
    this.frontBuf = this.device.createBuffer({
      size: 4,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.basePixelBuf = this.device.createBuffer({
      size: 4,
      usage:
        GPU_BUFFER_USAGE.STORAGE |
        GPU_BUFFER_USAGE.COPY_DST |
        GPU_BUFFER_USAGE.COPY_SRC,
    });
    this.gradedPixelBuf = this.device.createBuffer({
      size: 4,
      usage:
        GPU_BUFFER_USAGE.STORAGE |
        GPU_BUFFER_USAGE.COPY_DST |
        GPU_BUFFER_USAGE.COPY_SRC,
    });
    this.bloomBufA = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.bloomBufB = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.allocatedPixels = 1;
    this.allocatedBloomPixels = 1;

    this.uploadGradientLUT();
    this.reseedThreadStates();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onStateChange = null;
    this.onPipelineError = null;
    try {
      this.gpuCtx?.unconfigure?.();
    } catch {
      // ignore unconfigure errors on lost contexts
    }
    const buffers: Array<GPUBufferLike | null> = [
      this.chaosUniformBuf,
      this.clearUniformBuf,
      this.zRangeUniformBuf,
      this.zRangeBuf,
      this.toneUniformBuf,
      this.denoiseUniformBuf,
      this.postGradeUniformBuf,
      this.postLUTBuf,
      this.bloomUniformBuf,
      this.presentUniformBuf,
      this.gradientLUTBuf,
      this.threadStateBuf,
      this.statsReadbackBuf,
      this.transformBuf,
      this.varEntryBuf,
      this.paramBuf,
      this.histBuf,
      this.zBuf,
      this.frontBuf,
      this.basePixelBuf,
      this.denoisedPixelBuf,
      this.gradedPixelBuf,
      this.bloomBufA,
      this.bloomBufB,
    ];
    for (const buf of buffers) {
      try {
        buf?.destroy();
      } catch {
        // ignore double destroy
      }
    }
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    const dpr =
      this.canvas && this.canvas.isConnected && typeof window !== 'undefined'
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
    if (this.canvas) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
    }

    const pixelCount = nextW * nextH;
    const bw = Math.max(1, (nextW + 1) >> 1);
    const bh = Math.max(1, (nextH + 1) >> 1);
    const bloomPixels = bw * bh;

    if (pixelCount > this.allocatedPixels) {
      this.zBuf.destroy();
      this.frontBuf.destroy();
      this.basePixelBuf.destroy();
      this.gradedPixelBuf.destroy();
      if (this.denoisedPixelBuf) {
        this.denoisedPixelBuf.destroy();
        this.denoisedPixelBuf = null;
      }

      this.zBuf = this.device.createBuffer({
        size: pixelCount * 4,
        usage:
          GPU_BUFFER_USAGE.STORAGE |
          GPU_BUFFER_USAGE.COPY_DST |
          GPU_BUFFER_USAGE.COPY_SRC,
      });
      this.frontBuf = this.device.createBuffer({
        size: pixelCount * 4,
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
      this.basePixelBuf = this.device.createBuffer({
        size: pixelCount * 4,
        usage:
          GPU_BUFFER_USAGE.STORAGE |
          GPU_BUFFER_USAGE.COPY_DST |
          GPU_BUFFER_USAGE.COPY_SRC,
      });
      this.gradedPixelBuf = this.device.createBuffer({
        size: pixelCount * 4,
        usage:
          GPU_BUFFER_USAGE.STORAGE |
          GPU_BUFFER_USAGE.COPY_DST |
          GPU_BUFFER_USAGE.COPY_SRC,
      });
      this.allocatedPixels = pixelCount;
    } else if (this.denoisedPixelBuf) {
      this.denoisedPixelBuf.destroy();
      this.denoisedPixelBuf = null;
    }

    this.ensureHistogramBuffer(pixelCount, this.useDirectRgb);

    if (bloomPixels > this.allocatedBloomPixels) {
      this.bloomBufA.destroy();
      this.bloomBufB.destroy();
      this.bloomBufA = this.device.createBuffer({
        size: bloomPixels * 16,
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
      this.bloomBufB = this.device.createBuffer({
        size: bloomPixels * 16,
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
      this.allocatedBloomPixels = bloomPixels;
    }

    this.resetHistogram();
  }

  private getHistStatsOffsetWords(): number {
    const strideWords = this.useDirectRgb ? 4 : 2;
    return this.width * this.height * strideWords;
  }

  private getHistActiveBytes(): number {
    return (this.getHistStatsOffsetWords() + 4) * 4;
  }

  private ensureHistogramBuffer(pixelCount: number, useDirectRgb: boolean): void {
    const strideBytes = useDirectRgb ? 16 : 8;
    const neededBytes = pixelCount * strideBytes + 16;
    if (this.histBuf.size < neededBytes) {
      this.histBuf.destroy();
      this.histBuf = this.device.createBuffer({
        size: neededBytes,
        usage:
          GPU_BUFFER_USAGE.STORAGE |
          GPU_BUFFER_USAGE.COPY_DST |
          GPU_BUFFER_USAGE.COPY_SRC,
      });
    }
  }

  private ensureThreadStateBuffer(subflameCount: number): void {
    const neededBytes = GPU_THREAD_COUNT * (1 + subflameCount) * 32;
    if (this.threadStateBuf.size < neededBytes) {
      this.threadStateBuf.destroy();
      this.threadStateBuf = this.device.createBuffer({
        size: neededBytes,
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
    }
  }

  public setScaleReferenceSize(width: number | null, height: number | null): void {
    const nextW =
      width !== null && Number.isFinite(width) && width > 0 ? Math.max(1, Math.floor(width)) : null;
    const nextH =
      height !== null && Number.isFinite(height) && height > 0 ? Math.max(1, Math.floor(height)) : null;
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

  public setOnPipelineError(listener: ((reason: string) => void) | null): void {
    this.onPipelineError = listener;
  }

  public getPipelineError(): string | null {
    return this.pipelineErrorReason;
  }

  private recompileTransforms(): void {
    if (this.disposed) return;
    const packed = packTransformsForGPU(this.rawTransforms, this.rawFinalTransforms);
    this.packed = packed;
    this.useDirectRgb = packed.useDirectRgb;
    this.subflameCount = packed.subflameCount;

    this.ensureHistogramBuffer(this.width * this.height, this.useDirectRgb);
    this.ensureThreadStateBuffer(this.subflameCount);
    this.uploadAllGradientLUTs(packed.subflameGradientLUTs);

    if (this.transformBuf.size < packed.transformData.byteLength) {
      this.transformBuf.destroy();
      this.transformBuf = this.device.createBuffer({
        size: Math.max(128, packed.transformData.byteLength),
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.transformBuf, 0, packed.transformData);

    if (this.varEntryBuf.size < packed.varEntryData.byteLength) {
      this.varEntryBuf.destroy();
      this.varEntryBuf = this.device.createBuffer({
        size: Math.max(16, packed.varEntryData.byteLength),
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.varEntryBuf, 0, packed.varEntryData);

    if (this.paramBuf.size < packed.paramData.byteLength) {
      this.paramBuf.destroy();
      this.paramBuf = this.device.createBuffer({
        size: Math.max(16, packed.paramData.byteLength),
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.paramBuf, 0, packed.paramData);

    const sig = packed.signature;
    if (this.chaosSignature !== sig || !this.chaosPipeline) {
      this.chaosSignature = sig;
      this.pipelineErrorReason = null;
      this.chaosPipeline = webgpuDeviceManager.getOrCreateChaosPipeline(
        sig,
        () =>
          buildChaosComputeWGSL(
            packed.activeOpcodes,
            packed.hasSubflame,
            packed.useDirectRgb
          ),
        (errMsg) => {
          if (this.disposed || this.chaosSignature !== sig) return;
          this.pipelineErrorReason = errMsg;
          this.chaosPipeline = null;
          this.onPipelineError?.(errMsg);
        }
      );
    }
  }

  private packSingleLut(lut: Uint8ClampedArray): Float32Array {
    const gpuLut = new Float32Array(256 * 4);
    const inv255 = 1 / 255;
    for (let i = 0; i < 256; i++) {
      gpuLut[i * 4 + 0] = lut[i * 3 + 0] * inv255;
      gpuLut[i * 4 + 1] = lut[i * 3 + 1] * inv255;
      gpuLut[i * 4 + 2] = lut[i * 3 + 2] * inv255;
      gpuLut[i * 4 + 3] = 1.0;
    }
    return gpuLut;
  }

  private uploadGradientLUT(): void {
    const gpuLut = this.packSingleLut(this.gradientLUT);
    this.device.queue.writeBuffer(this.gradientLUTBuf, 0, gpuLut);
  }

  private uploadAllGradientLUTs(subLuts: readonly Uint8ClampedArray[]): void {
    const totalSlots = 1 + subLuts.length;
    const neededBytes = totalSlots * 256 * 16;
    if (this.gradientLUTBuf.size < neededBytes) {
      this.gradientLUTBuf.destroy();
      this.gradientLUTBuf = this.device.createBuffer({
        size: neededBytes,
        usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
      });
    }
    this.uploadGradientLUT();
    for (let s = 0; s < subLuts.length; s++) {
      const packedSub = this.packSingleLut(subLuts[s]);
      this.device.queue.writeBuffer(this.gradientLUTBuf, (1 + s) * 256 * 16, packedSub);
    }
  }

  private reseedThreadStates(): void {
    const totalSlots = 1 + this.subflameCount;
    const totalEntries = GPU_THREAD_COUNT * totalSlots;
    this.ensureThreadStateBuffer(this.subflameCount);
    const buf = new ArrayBuffer(totalEntries * 32);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    let seed = (0x9e3779b9 ^ (this.dispatchCounter * 2654435761)) >>> 0;
    const nextRand = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) * 2.3283064365386963e-10;
    };
    for (let i = 0; i < GPU_THREAD_COUNT; i++) {
      const base = i * 8;
      f32[base + 0] = nextRand() * 2 - 1;
      f32[base + 1] = nextRand() * 2 - 1;
      f32[base + 2] = 0;
      f32[base + 3] = nextRand();
      u32[base + 4] = ((seed ^ ((i + 1) * 747796405)) >>> 0) || 1;
      u32[base + 5] = 0;
      u32[base + 6] = 0;
      u32[base + 7] = 0;
    }
    for (let s = 0; s < this.subflameCount; s++) {
      const slotBase = (1 + s) * GPU_THREAD_COUNT;
      for (let i = 0; i < GPU_THREAD_COUNT; i++) {
        const base = (slotBase + i) * 8;
        f32[base + 0] = (nextRand() - 0.5) * 0.2;
        f32[base + 1] = (nextRand() - 0.5) * 0.2;
        f32[base + 2] = 0;
        f32[base + 3] = nextRand();
        u32[base + 4] = 0;
        u32[base + 5] = 0xffffffff; // sentinel: warmup SubFlame on first evaluation
        u32[base + 6] = 0;
        u32[base + 7] = 0;
      }
    }
    this.device.queue.writeBuffer(this.threadStateBuf, 0, buf);
  }

  public setTransforms(transforms: readonly Transform[]): void {
    this.rawTransforms = [...transforms];
    this.recompileTransforms();
    this.resetHistogram();
  }

  public setFinalTransforms(transforms: readonly Transform[]): void {
    this.rawFinalTransforms = [...transforms];
    this.recompileTransforms();
    this.resetHistogram();
  }

  public setCamera(camera: Camera): void {
    this.camera = { ...camera };
    this.resetHistogram();
  }

  public setToneMapping(toneMapping: ToneMapping): void {
    this.toneMapping = { ...toneMapping };
    if (this._isDenoised) {
      this.runDenoiseGPU(this.gpuCtx !== null);
    } else {
      this.renderToCanvas();
    }
  }

  public setGradientLUT(lut: Uint8ClampedArray): void {
    if (lut.length >= 256 * 3) {
      this.gradientLUT = lut;
      this.uploadGradientLUT();
      if (this._isDenoised) {
        this.runDenoiseGPU(this.gpuCtx !== null);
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
    const clamped = Number.isFinite(scale) ? Math.max(0.2, Math.min(4.0, scale)) : 1.0;
    if (Math.abs(this.colorScale - clamped) < 1e-6) return;
    this.colorScale = clamped;
    this.resetHistogram();
  }

  public setTransparentBackground(transparent: boolean): void {
    this.transparentBackground = transparent;
    if (this._isDenoised) {
      this.runDenoiseGPU(this.gpuCtx !== null);
    } else {
      this.renderToCanvas();
    }
  }

  public setPostProcess(settings: PostProcessSettings): void {
    this.postProcess = clonePostProcessSettings(settings);
    this.presentDisplayOnly();
  }

  public setSolidShading(settings: SolidShadingSettings): void {
    const prevMode = this.solidShading.mode;
    this.solidShading = cloneSolidShadingSettings(settings);
    if (prevMode !== this.solidShading.mode && this.solidShading.mode === 'solid') {
      this._isDenoised = false;
    }
    this.renderToCanvas();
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

  public isTargetReached(): boolean {
    return this._targetSamples > 0 && this.totalSamples >= this._targetSamples;
  }

  public setOnStateChange(listener: ((stats: RenderStats) => void) | null): void {
    this.onStateChange = listener;
  }

  private emitStateChange(): void {
    if (!this.disposed) {
      this.onStateChange?.(this.getStats());
    }
  }

  public getStats(): RenderStats {
    return {
      totalSamples: this.totalSamples,
      passes: this.passes,
      isPaused: this._isPaused,
      targetSamples: this._targetSamples,
      targetReached: this.isTargetReached(),
      isDenoised: this._isDenoised,
      backend: 'gpu',
      fallbackReason: null,
    };
  }

  public setDenoiseEnabled(enabled: boolean): void {
    if (this._denoiseEnabled === enabled) return;
    this._denoiseEnabled = enabled;

    if (this.plottedSamples > 0) {
      if (!enabled && this._isDenoised) {
        this._isDenoised = false;
        this.renderToCanvas();
        this.emitStateChange();
      } else if (enabled && this.isTargetReached() && !this._isDenoised) {
        this.runDenoiseGPU(this.gpuCtx !== null);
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
      this.runDenoiseGPU(this.gpuCtx !== null);
    }
  }

  public denoiseNow(): void {
    if (this.plottedSamples <= 0 || this.solidShading.mode !== 'flame') return;
    this.runDenoiseGPU(this.gpuCtx !== null);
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
      if (
        this._denoiseEnabled &&
        !this._isDenoised &&
        this.plottedSamples > 0 &&
        this.solidShading.mode === 'flame'
      ) {
        this.runDenoiseGPU(this.gpuCtx !== null);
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
    if (this.disposed) return;
    const pixelCount = this.width * this.height;
    this.ensureHistogramBuffer(pixelCount, this.useDirectRgb);
    const clearBytes = this.getHistActiveBytes();

    const clearParams = new Uint32Array([pixelCount, Z_EMPTY_ORDERED_U32, 1, 0]);
    this.device.queue.writeBuffer(this.clearUniformBuf, 0, clearParams);

    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Reset' });
    enc.clearBuffer(this.histBuf, 0, clearBytes);
    const pass = enc.beginComputePass();
    pass.setPipeline(this.clearPipeline);
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.clearPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.clearUniformBuf } },
          { binding: 1, resource: { buffer: this.zBuf } },
          { binding: 2, resource: { buffer: this.frontBuf } },
        ],
      })
    );
    pass.dispatchWorkgroups(Math.ceil(pixelCount / 256));
    pass.end();
    this.device.queue.submit([enc.finish()]);

    this.statsGeneration += 1;
    this.totalSamples = 0;
    this.plottedSamples = 0;
    this.confirmedPlottedSamples = 0;
    this.attemptedSamples = 0;
    this.survivalRate = 1.0;
    this.passes = 0;
    this._isPaused = false;
    this.autoPausedByTarget = false;
    this._isDenoised = false;
    this.dispatchCounter += 1;
    this.reseedThreadStates();
    this.emitStateChange();
  }

  private scheduleStatsReadback(attemptedAtSubmit: number): void {
    if (this.disposed || this.statsReadbackInFlight) return;
    this.statsReadbackInFlight = true;
    const gen = this.statsGeneration;
    const statsByteOffset = this.getHistStatsOffsetWords() * 4;

    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Stats Readback' });
    enc.copyBufferToBuffer(this.histBuf, statsByteOffset, this.statsReadbackBuf, 0, 16);
    this.device.queue.submit([enc.finish()]);

    void this.statsReadbackBuf
      .mapAsync(GPU_MAP_MODE.READ)
      .then(() => {
        if (this.disposed) {
          try {
            this.statsReadbackBuf.unmap();
          } catch {
            // ignore
          }
          this.statsReadbackInFlight = false;
          return;
        }
        const view = new Uint32Array(this.statsReadbackBuf.getMappedRange(0, 16));
        const gpuPlotted = view[0];
        this.statsReadbackBuf.unmap();
        this.statsReadbackInFlight = false;

        if (gen !== this.statsGeneration) return;

        this.confirmedPlottedSamples = Math.max(this.confirmedPlottedSamples, gpuPlotted);
        if (attemptedAtSubmit > 0) {
          const measured = gpuPlotted / attemptedAtSubmit;
          this.survivalRate = Math.max(0.002, Math.min(1.0, measured));
        }

        const inFlightAttempted = Math.max(0, this.attemptedSamples - attemptedAtSubmit);
        const estimatedTotal = Math.round(
          this.confirmedPlottedSamples + inFlightAttempted * this.survivalRate
        );
        this.plottedSamples = Math.max(this.confirmedPlottedSamples, estimatedTotal);
        this.totalSamples =
          this._targetSamples > 0
            ? Math.min(this._targetSamples, this.plottedSamples)
            : this.plottedSamples;

        const hitTarget =
          this._targetSamples > 0 &&
          (this.confirmedPlottedSamples >= this._targetSamples ||
            this.attemptedSamples >= this._targetSamples * 8);
        if (hitTarget && !this._isPaused) {
          this.totalSamples = this._targetSamples;
          this._isPaused = true;
          this.autoPausedByTarget = true;
          if (
            this._denoiseEnabled &&
            !this._isDenoised &&
            this.plottedSamples > 0 &&
            this.solidShading.mode === 'flame'
          ) {
            this.runDenoiseGPU(this.gpuCtx !== null);
          } else {
            this.emitStateChange();
          }
        } else {
          this.emitStateChange();
        }
      })
      .catch(() => {
        this.statsReadbackInFlight = false;
      });
  }

  public async syncStatsFromGPU(): Promise<number> {
    if (this.disposed) return this.plottedSamples;
    const statsByteOffset = this.getHistStatsOffsetWords() * 4;
    const staging = this.device.createBuffer({
      size: 16,
      usage: GPU_BUFFER_USAGE.MAP_READ | GPU_BUFFER_USAGE.COPY_DST,
    });
    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Sync Stats' });
    enc.copyBufferToBuffer(this.histBuf, statsByteOffset, staging, 0, 16);
    this.device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPU_MAP_MODE.READ);
    const view = new Uint32Array(staging.getMappedRange(0, 16));
    const gpuPlotted = view[0];
    staging.unmap();
    staging.destroy();

    this.confirmedPlottedSamples = gpuPlotted;
    if (this.attemptedSamples > 0) {
      this.survivalRate = Math.max(0.002, Math.min(1.0, gpuPlotted / this.attemptedSamples));
    }
    this.plottedSamples = gpuPlotted;
    this.totalSamples =
      this._targetSamples > 0 ? Math.min(this._targetSamples, gpuPlotted) : gpuPlotted;
    return gpuPlotted;
  }

  public accumulatePass(samplesPerPass = 1_048_576): boolean {
    if (this.disposed || this._isPaused) {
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
      if (
        this._denoiseEnabled &&
        !this._isDenoised &&
        this.plottedSamples > 0 &&
        this.solidShading.mode === 'flame'
      ) {
        void this.triggerDenoiseAsync();
      }
      this.emitStateChange();
      return false;
    }

    if (!this.packed || this.packed.regularCount === 0 || this.packed.totalWeight <= 0 || !this.chaosPipeline) {
      return false;
    }

    const requested = Math.min(samplesPerPass, remaining);
    // Boost step count on high-escape flames (up to 4x) so chaotic/scripted flames still converge rapidly
    const escapeBoost =
      this.passes > 0 && this.survivalRate < 0.5
        ? Math.min(4, Math.max(1, Math.round(1 / Math.max(0.25, this.survivalRate))))
        : 1;
    const isWarmupPass = this.passes === 0;
    const effectivePlotSteps = Math.max(
      1,
      Math.ceil((requested * escapeBoost) / GPU_THREAD_COUNT)
    );
    const stepsPerThread = effectivePlotSteps + (isWarmupPass ? CHAOS_SKIP_ITERS : 0);
    const attemptedThisPass = effectivePlotSteps * GPU_THREAD_COUNT;
    const statsOffsetWords = this.getHistStatsOffsetWords();

    const camZ =
      typeof this.camera.camZ === 'number' && Number.isFinite(this.camera.camZ)
        ? this.camera.camZ
        : 0;
    const scale = this.getScaleMinDim() * 0.5 * this.camera.zoom;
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
    const dofShapeCode =
      dofShape === 'polygon'
        ? 1
        : dofShape === 'ring'
          ? 2
          : dofShape === 'star'
            ? 3
            : dofShape === 'heart'
              ? 4
              : 0;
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
      camDOF > 0
        ? 1
        : 0;
    const coloringCode =
      this.coloringMode === 'radial'
        ? 1
        : this.coloringMode === 'velocity'
          ? 2
          : this.coloringMode === 'z-depth'
            ? 3
            : 0;

    const uBuf = new ArrayBuffer(128);
    const uU32 = new Uint32Array(uBuf);
    const uF32 = new Float32Array(uBuf);
    uU32[0] = this.width;
    uU32[1] = this.height;
    uU32[2] = this.packed.regularCount;
    uU32[3] = this.packed.finalCount;
    uU32[4] = stepsPerThread;
    uU32[5] = GPU_THREAD_COUNT;
    uU32[6] = coloringCode;
    uU32[7] = dofShapeCode;
    uF32[8] = this.packed.totalWeight;
    uF32[9] = this.colorScale;
    uF32[10] = this.camera.x;
    uF32[11] = this.camera.y;
    uF32[12] = camZ;
    uF32[13] = scale;
    uF32[14] = cosR;
    uF32[15] = sinR;
    uF32[16] = Math.cos(camYawRad);
    uF32[17] = Math.sin(camYawRad);
    uF32[18] = Math.cos(camPitchRad);
    uF32[19] = Math.sin(camPitchRad);
    uF32[20] = Math.cos(camBankRad);
    uF32[21] = Math.sin(camBankRad);
    uF32[22] = camPerspective;
    uF32[23] = camDOF;
    uF32[24] = camZFocus;
    uF32[25] = dofSides;
    uF32[26] = dofExponent;
    uU32[27] = has3DCam;
    uU32[28] = camBankRad !== 0 ? 1 : 0;
    uU32[29] = this.solidShading.mode === 'solid' ? 1 : 0;
    uU32[30] = (this.dispatchCounter++ * 2654435761) >>> 0;
    uU32[31] = statsOffsetWords;

    this.device.queue.writeBuffer(this.chaosUniformBuf, 0, uBuf);

    const bindEntries: Array<{ binding: number; resource: { buffer: GPUBufferLike } }> = [
      { binding: 0, resource: { buffer: this.chaosUniformBuf } },
      { binding: 1, resource: { buffer: this.transformBuf } },
      { binding: 2, resource: { buffer: this.varEntryBuf } },
      { binding: 3, resource: { buffer: this.paramBuf } },
      { binding: 4, resource: { buffer: this.threadStateBuf } },
      { binding: 5, resource: { buffer: this.histBuf } },
      { binding: 6, resource: { buffer: this.zBuf } },
      { binding: 7, resource: { buffer: this.frontBuf } },
    ];
    if (this.useDirectRgb) {
      bindEntries.push({ binding: 8, resource: { buffer: this.gradientLUTBuf } });
    }

    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Chaos Pass' });
    const pass = enc.beginComputePass();
    pass.setPipeline(this.chaosPipeline);
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.chaosPipeline.getBindGroupLayout(0),
        entries: bindEntries,
      })
    );
    pass.dispatchWorkgroups(Math.ceil(GPU_THREAD_COUNT / CHAOS_WORKGROUP_SIZE));
    pass.end();
    this.device.queue.submit([enc.finish()]);

    this.attemptedSamples += attemptedThisPass;
    const estimatedAdded = Math.round(attemptedThisPass * this.survivalRate);
    this.plottedSamples = Math.max(
      this.confirmedPlottedSamples,
      this.plottedSamples + estimatedAdded
    );
    this.totalSamples = hasTarget
      ? Math.min(this._targetSamples, this.plottedSamples)
      : this.plottedSamples;
    this.passes += 1;

    if (this.gpuCtx !== null) {
      this.scheduleStatsReadback(this.attemptedSamples);
    }

    if (
      hasTarget &&
      (this.confirmedPlottedSamples >= this._targetSamples ||
        this.attemptedSamples >= this._targetSamples * 8)
    ) {
      this.totalSamples = this._targetSamples;
      this._isPaused = true;
      this.autoPausedByTarget = true;
      this.emitStateChange();
    }

    return true;
  }

  private encodeToneMapPasses(
    enc: ReturnType<GPUDeviceLike['createCommandEncoder']>,
    forceDepthOpaqueBlack = false
  ): void {
    const pixelCount = this.width * this.height;
    const shadingCode =
      forceDepthOpaqueBlack || this.solidShading.mode === 'depth'
        ? 2
        : this.solidShading.mode === 'solid'
          ? 1
          : 0;

    if (shadingCode !== 0) {
      // Reset zRange atomic [min=0xFFFFFFFF, max=0] and reduce Z-buffer
      this.device.queue.writeBuffer(
        this.zRangeBuf,
        0,
        new Uint32Array([0xffffffff, 0])
      );
      this.device.queue.writeBuffer(
        this.zRangeUniformBuf,
        0,
        new Uint32Array([pixelCount, Z_EMPTY_THRESH_ORDERED_U32, 0, 0])
      );
      const zPass = enc.beginComputePass();
      zPass.setPipeline(this.zRangePipeline);
      zPass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: this.zRangePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.zRangeUniformBuf } },
            { binding: 1, resource: { buffer: this.zBuf } },
            { binding: 2, resource: { buffer: this.zRangeBuf } },
          ],
        })
      );
      zPass.dispatchWorkgroups(Math.ceil(pixelCount / 256));
      zPass.end();
    }

    const gamma = Math.max(0.2, this.toneMapping.gamma);
    const invGamma = 1 / gamma;
    const brightness = Math.max(0.05, this.toneMapping.brightness);
    const vibrancy = Math.max(0, Math.min(1, this.toneMapping.vibrancy));

    const minDim = this.getScaleMinDim();
    const baseScale = minDim * 0.5 * 0.7;
    const currentScale = Math.max(1e-6, minDim * 0.5 * this.camera.zoom);
    const densityScale = Math.max(0.05, Math.min(4.0, (baseScale / currentScale) ** 2));

    const s = this.solidShading;
    const azRad = (s.lightAzimuth * Math.PI) / 180;
    const elRad = (s.lightElevation * Math.PI) / 180;
    const lx = Math.cos(elRad) * Math.sin(azRad);
    const ly = Math.sin(elRad);
    const lz = Math.cos(elRad) * Math.cos(azRad);
    const hLen = Math.max(1e-6, Math.hypot(lx, ly, lz + 1));
    const hx = lx / hLen;
    const hy = ly / hLen;
    const hz = (lz + 1) / hLen;
    const aoRadius = Math.max(2, Math.min(6, Math.round(minDim * 0.005)));

    const tBuf = new ArrayBuffer(112);
    const tU32 = new Uint32Array(tBuf);
    const tI32 = new Int32Array(tBuf);
    const tF32 = new Float32Array(tBuf);
    tU32[0] = this.width;
    tU32[1] = this.height;
    tU32[2] = shadingCode;
    tU32[3] = this.transparentBackground ? 1 : 0;
    tF32[4] = invGamma;
    tF32[5] = brightness;
    tF32[6] = vibrancy;
    tF32[7] = densityScale;
    tF32[8] = currentScale * 0.75;
    tF32[9] = s.ambient;
    tF32[10] = s.diffuse;
    tF32[11] = s.specular;
    tF32[12] = s.shininess;
    tF32[13] = lx;
    tF32[14] = ly;
    tF32[15] = lz;
    tF32[16] = hx;
    tF32[17] = hy;
    tF32[18] = hz;
    tF32[19] = s.depthFog;
    tF32[20] = s.aoStrength;
    tI32[21] = aoRadius;
    tU32[22] = Z_EMPTY_THRESH_ORDERED_U32;
    tU32[23] = forceDepthOpaqueBlack ? 1 : 0;
    tU32[24] = this.useDirectRgb ? 1 : 0;
    tU32[25] = this.getHistStatsOffsetWords();
    tF32[26] = Math.max(1, this.plottedSamples);
    tU32[27] = 0;

    this.device.queue.writeBuffer(this.toneUniformBuf, 0, tBuf);

    const tonePass = enc.beginComputePass();
    tonePass.setPipeline(this.toneMapPipeline);
    tonePass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.toneMapPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.toneUniformBuf } },
          { binding: 1, resource: { buffer: this.histBuf } },
          { binding: 2, resource: { buffer: this.zBuf } },
          { binding: 3, resource: { buffer: this.frontBuf } },
          { binding: 4, resource: { buffer: this.zRangeBuf } },
          { binding: 5, resource: { buffer: this.gradientLUTBuf } },
          { binding: 6, resource: { buffer: this.basePixelBuf } },
        ],
      })
    );
    tonePass.dispatchWorkgroups(
      Math.ceil(this.width / 16),
      Math.ceil(this.height / 16)
    );
    tonePass.end();
  }

  private encodePostAndPresent(
    enc: ReturnType<GPUDeviceLike['createCommandEncoder']>,
    sourceBuf: GPUBufferLike,
    presentToCanvas: boolean
  ): GPUBufferLike {
    const pixelCount = this.width * this.height;
    let displayBuf = sourceBuf;

    const applyPost =
      this.postProcess.enabled && !isPostProcessIdentity(this.postProcess);

    if (applyPost) {
      const lutBytes = buildPostProcessLUT(this.postProcess);
      const lutU32 = new Uint32Array(256);
      for (let i = 0; i < 256; i++) lutU32[i] = lutBytes[i];
      this.device.queue.writeBuffer(this.postLUTBuf, 0, lutU32);

      const useColorMat =
        Math.abs(this.postProcess.hueShift) > 1e-4 ||
        Math.abs(this.postProcess.saturation - 1.0) > 1e-4;
      const mat = useColorMat
        ? computeColorMatrixJS(this.postProcess.hueShift, this.postProcess.saturation)
        : new Float32Array(9);

      const gBuf = new ArrayBuffer(64);
      const gU32 = new Uint32Array(gBuf);
      const gF32 = new Float32Array(gBuf);
      gU32[0] = pixelCount;
      gU32[1] = this.transparentBackground ? 1 : 0;
      gU32[2] = useColorMat ? 1 : 0;
      gU32[3] = 0;
      gF32[4] = mat[0];
      gF32[5] = mat[1];
      gF32[6] = mat[2];
      gF32[7] = 0;
      gF32[8] = mat[3];
      gF32[9] = mat[4];
      gF32[10] = mat[5];
      gF32[11] = 0;
      gF32[12] = mat[6];
      gF32[13] = mat[7];
      gF32[14] = mat[8];
      gF32[15] = 0;
      this.device.queue.writeBuffer(this.postGradeUniformBuf, 0, gBuf);

      const gradePass = enc.beginComputePass();
      gradePass.setPipeline(this.postGradePipeline);
      gradePass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: this.postGradePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.postGradeUniformBuf } },
            { binding: 1, resource: { buffer: sourceBuf } },
            { binding: 2, resource: { buffer: this.postLUTBuf } },
            { binding: 3, resource: { buffer: this.gradedPixelBuf } },
          ],
        })
      );
      gradePass.dispatchWorkgroups(Math.ceil(pixelCount / 256));
      gradePass.end();

      displayBuf = this.gradedPixelBuf;

      if (this.postProcess.bloomEnabled && this.postProcess.bloomIntensity > 1e-4) {
        const bw = Math.max(1, (this.width + 1) >> 1);
        const bh = Math.max(1, (this.height + 1) >> 1);
        const threshold = Math.max(0.3, Math.min(0.95, this.postProcess.bloomThreshold));
        const intensity = Math.max(0.0, Math.min(1.5, this.postProcess.bloomIntensity));
        const radius = Math.max(4, Math.min(32, Math.round(this.postProcess.bloomRadius)));
        const halfRadius = Math.max(1, Math.round(radius * 0.5));
        const passRadius = Math.max(1, Math.round(halfRadius * 0.7));

        const bBuf = new ArrayBuffer(48);
        const bU32 = new Uint32Array(bBuf);
        const bI32 = new Int32Array(bBuf);
        const bF32 = new Float32Array(bBuf);
        bU32[0] = this.width;
        bU32[1] = this.height;
        bU32[2] = bw;
        bU32[3] = bh;
        bF32[4] = threshold;
        bF32[5] = 1 / Math.max(0.05, 1 - threshold);
        bF32[6] = intensity;
        bI32[7] = passRadius;
        bU32[8] = this.transparentBackground ? 1 : 0;
        this.device.queue.writeBuffer(this.bloomUniformBuf, 0, bBuf);

        const bwGroups = Math.ceil(bw / 16);
        const bhGroups = Math.ceil(bh / 16);

        // Extract bright pixels to bloomBufA
        const extPass = enc.beginComputePass();
        extPass.setPipeline(this.bloomExtractPipeline);
        extPass.setBindGroup(
          0,
          this.device.createBindGroup({
            layout: this.bloomExtractPipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: this.bloomUniformBuf } },
              { binding: 1, resource: { buffer: displayBuf } },
              { binding: 2, resource: { buffer: this.bloomBufA } },
            ],
          })
        );
        extPass.dispatchWorkgroups(bwGroups, bhGroups);
        extPass.end();

        // 2x separable horizontal + vertical box blur (A->B->A->B->A)
        for (let iter = 0; iter < 2; iter++) {
          const hPass = enc.beginComputePass();
          hPass.setPipeline(this.bloomBlurHPipeline);
          hPass.setBindGroup(
            0,
            this.device.createBindGroup({
              layout: this.bloomBlurHPipeline.getBindGroupLayout(0),
              entries: [
                { binding: 0, resource: { buffer: this.bloomUniformBuf } },
                { binding: 1, resource: { buffer: this.bloomBufA } },
                { binding: 2, resource: { buffer: this.bloomBufB } },
              ],
            })
          );
          hPass.dispatchWorkgroups(bwGroups, bhGroups);
          hPass.end();

          const vPass = enc.beginComputePass();
          vPass.setPipeline(this.bloomBlurVPipeline);
          vPass.setBindGroup(
            0,
            this.device.createBindGroup({
              layout: this.bloomBlurVPipeline.getBindGroupLayout(0),
              entries: [
                { binding: 0, resource: { buffer: this.bloomUniformBuf } },
                { binding: 1, resource: { buffer: this.bloomBufB } },
                { binding: 2, resource: { buffer: this.bloomBufA } },
              ],
            })
          );
          vPass.dispatchWorkgroups(bwGroups, bhGroups);
          vPass.end();
        }

        // Composite bloom back onto gradedPixelBuf
        const compPass = enc.beginComputePass();
        compPass.setPipeline(this.bloomCompositePipeline);
        compPass.setBindGroup(
          0,
          this.device.createBindGroup({
            layout: this.bloomCompositePipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: this.bloomUniformBuf } },
              { binding: 1, resource: { buffer: this.bloomBufA } },
              { binding: 2, resource: { buffer: displayBuf } },
            ],
          })
        );
        compPass.dispatchWorkgroups(
          Math.ceil(this.width / 16),
          Math.ceil(this.height / 16)
        );
        compPass.end();
      }
    }

    if (presentToCanvas && this.gpuCtx && this.presentPipeline) {
      this.device.queue.writeBuffer(
        this.presentUniformBuf,
        0,
        new Uint32Array([this.width, this.height, 0, 0])
      );
      const texture = this.gpuCtx.getCurrentTexture();
      const renderPass = enc.beginRenderPass({
        label: 'OpenFlame Present',
        colorAttachments: [
          {
            view: texture.createView(),
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
          },
        ],
      });
      renderPass.setPipeline(this.presentPipeline);
      renderPass.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: this.presentPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.presentUniformBuf } },
            { binding: 1, resource: { buffer: displayBuf } },
          ],
        })
      );
      renderPass.draw(3);
      renderPass.end();
    }

    return displayBuf;
  }

  private presentDisplayOnly(): void {
    if (this.disposed) return;
    const sourceBuf =
      this._isDenoised && this.denoisedPixelBuf
        ? this.denoisedPixelBuf
        : this.basePixelBuf;
    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Present Only' });
    this.encodePostAndPresent(enc, sourceBuf, true);
    this.device.queue.submit([enc.finish()]);
  }

  public renderToCanvas(): void {
    if (this.disposed) return;
    const isFlameMode = this.solidShading.mode === 'flame';
    const shouldDenoise =
      isFlameMode &&
      this.plottedSamples > 0 &&
      ((this.isTargetReached() && this._denoiseEnabled) ||
        (this._isPaused && this._isDenoised));

    if (shouldDenoise) {
      if (!this._isDenoised) {
        this.runDenoiseGPU(this.gpuCtx !== null);
      } else if (this.denoisedPixelBuf) {
        this.presentDisplayOnly();
      }
      return;
    }

    const wasDenoised = this._isDenoised;
    this._isDenoised = false;
    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Display' });
    this.encodeToneMapPasses(enc, false);
    this.encodePostAndPresent(enc, this.basePixelBuf, true);
    this.device.queue.submit([enc.finish()]);

    if (wasDenoised) {
      this.emitStateChange();
    }
  }

  private async readbackBuffer(src: GPUBufferLike, byteSize: number): Promise<Uint8Array> {
    const staging = this.device.createBuffer({
      size: byteSize,
      usage: GPU_BUFFER_USAGE.MAP_READ | GPU_BUFFER_USAGE.COPY_DST,
    });
    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Readback' });
    enc.copyBufferToBuffer(src, 0, staging, 0, byteSize);
    this.device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPU_MAP_MODE.READ);
    const copy = new Uint8Array(staging.getMappedRange(0, byteSize)).slice();
    staging.unmap();
    staging.destroy();
    return copy;
  }

  private encodeDenoiseAndToneMapPass(enc: GPUCommandEncoderLike): GPUBufferLike {
    const pixelCount = this.width * this.height;
    const byteSize = pixelCount * 4;
    if (!this.denoisedPixelBuf || this.denoisedPixelBuf.size < byteSize) {
      this.denoisedPixelBuf?.destroy();
      this.denoisedPixelBuf = this.device.createBuffer({
        size: byteSize,
        usage:
          GPU_BUFFER_USAGE.STORAGE |
          GPU_BUFFER_USAGE.COPY_DST |
          GPU_BUFFER_USAGE.COPY_SRC,
      });
    }

    const gamma = Math.max(0.2, this.toneMapping.gamma);
    const invGamma = 1 / gamma;
    const brightness = Math.max(0.05, this.toneMapping.brightness);
    const vibrancy = Math.max(0, Math.min(1, this.toneMapping.vibrancy));

    const minDim = this.getScaleMinDim();
    const baseScale = minDim * 0.5 * 0.7;
    const currentScale = Math.max(1e-6, minDim * 0.5 * this.camera.zoom);
    const densityScale = Math.max(0.05, Math.min(4.0, (baseScale / currentScale) ** 2));

    const rawStrength = Number.isFinite(this._denoiseStrength) ? this._denoiseStrength : 0;
    const clampedStrength = rawStrength > 0 ? Math.max(0.05, Math.min(1.0, rawStrength)) : 0;
    const bypassThreshold = 4 * (0.6 + 0.4 * clampedStrength);
    const maxRadius = clampedStrength >= 0.8 ? 2 : 1;
    const sigmaSpatial1 = Math.max(0.6, 0.5 + 0.35 * clampedStrength);
    const sigmaSpatial2 = Math.max(0.85, 0.75 + 0.45 * clampedStrength);
    const sigmaColor = 0.14 + clampedStrength * 0.16;

    const uBuf = new ArrayBuffer(64);
    const u32 = new Uint32Array(uBuf);
    const i32 = new Int32Array(uBuf);
    const f32 = new Float32Array(uBuf);
    u32[0] = this.width;
    u32[1] = this.height;
    u32[2] = this.transparentBackground ? 1 : 0;
    i32[3] = maxRadius;
    f32[4] = invGamma;
    f32[5] = brightness;
    f32[6] = vibrancy;
    f32[7] = densityScale;
    f32[8] = bypassThreshold;
    f32[9] = 1 / (2 * sigmaSpatial1 * sigmaSpatial1);
    f32[10] = 1 / (2 * sigmaSpatial2 * sigmaSpatial2);
    f32[11] = 1 / (2 * sigmaColor * sigmaColor);
    f32[12] = clampedStrength;
    u32[13] = this.useDirectRgb ? 1 : 0;
    u32[14] = this.getHistStatsOffsetWords();
    f32[15] = Math.max(1, this.plottedSamples);

    this.device.queue.writeBuffer(this.denoiseUniformBuf, 0, uBuf);

    const pass = enc.beginComputePass({ label: 'OpenFlame GPU Denoise + ToneMap' });
    pass.setPipeline(this.denoiseTonePipeline);
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.denoiseTonePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.denoiseUniformBuf } },
          { binding: 1, resource: { buffer: this.histBuf } },
          { binding: 2, resource: { buffer: this.gradientLUTBuf } },
          { binding: 3, resource: { buffer: this.denoisedPixelBuf } },
        ],
      })
    );
    pass.dispatchWorkgroups(Math.ceil(this.width / 16), Math.ceil(this.height / 16));
    pass.end();

    return this.denoisedPixelBuf;
  }

  private runDenoiseGPU(presentToCanvas: boolean): void {
    if (this.disposed || this.plottedSamples <= 0 || this.solidShading.mode !== 'flame') {
      return;
    }
    const enc = this.device.createCommandEncoder({ label: 'OpenFlame GPU Denoise' });
    const denoisedBuf = this.encodeDenoiseAndToneMapPass(enc);
    if (presentToCanvas) {
      this.encodePostAndPresent(enc, denoisedBuf, true);
    }
    this.device.queue.submit([enc.finish()]);
    this._isDenoised = true;
    this.emitStateChange();
  }

  public async triggerDenoiseAsync(): Promise<void> {
    if (this.disposed || this.plottedSamples <= 0 || this.solidShading.mode !== 'flame') {
      return;
    }
    this.runDenoiseGPU(this.gpuCtx !== null);
    await this.waitIdle();
  }

  public async readbackImageData(): Promise<ImageData> {
    if (this.disposed) {
      return new ImageData(1, 1);
    }
    const enc = this.device.createCommandEncoder({ label: 'OpenFlame Export Frame' });
    let srcBuf: GPUBufferLike;
    if (this._isDenoised && this.denoisedPixelBuf) {
      srcBuf = this.denoisedPixelBuf;
    } else {
      this.encodeToneMapPasses(enc, false);
      srcBuf = this.basePixelBuf;
    }
    const finalBuf = this.encodePostAndPresent(enc, srcBuf, false);
    this.device.queue.submit([enc.finish()]);

    const bytes = await this.readbackBuffer(finalBuf, this.width * this.height * 4);
    const clamped = new Uint8ClampedArray(bytes.byteLength);
    clamped.set(bytes);
    return new ImageData(clamped, this.width, this.height);
  }

  public async exportZBufferImageDataAsync(): Promise<ImageData> {
    const pixelCount = this.width * this.height;
    const bytes = await this.readbackBuffer(this.zBuf, pixelCount * 4);
    const zU32 = new Uint32Array(bytes.buffer, bytes.byteOffset, pixelCount);
    const out = new Uint8ClampedArray(pixelCount * 4);

    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 0; i < pixelCount; i++) {
      if (zU32[i] > Z_EMPTY_THRESH_ORDERED_U32) {
        const z = orderedU32ToFloatJS(zU32[i]);
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
      }
    }
    const span = zMax > zMin ? zMax - zMin : 1;
    const invSpan = 1 / span;

    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      if (zU32[i] <= Z_EMPTY_THRESH_ORDERED_U32) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 255;
      } else {
        const z = orderedU32ToFloatJS(zU32[i]);
        const norm = zMax > zMin ? Math.max(0, Math.min(1, (z - zMin) * invSpan)) : 0.75;
        const val = Math.round(norm * 255);
        out[idx] = val;
        out[idx + 1] = val;
        out[idx + 2] = val;
        out[idx + 3] = 255;
      }
    }

    return new ImageData(out, this.width, this.height);
  }

  public async waitIdle(): Promise<void> {
    if (this.disposed) return;
    await this.device.queue.onSubmittedWorkDone();
  }
}
