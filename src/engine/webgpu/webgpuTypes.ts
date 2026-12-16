// Minimal self-contained WebGPU type definitions so TypeScript compiles cleanly
// across web preview and Windows Electron builds without external @webgpu/types.

export const GPU_BUFFER_USAGE = {
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
} as const;

export const GPU_TEXTURE_USAGE = {
  COPY_SRC: 0x01,
  COPY_DST: 0x02,
  TEXTURE_BINDING: 0x04,
  STORAGE_BINDING: 0x08,
  RENDER_ATTACHMENT: 0x10,
} as const;

export const GPU_SHADER_STAGE = {
  VERTEX: 0x1,
  FRAGMENT: 0x2,
  COMPUTE: 0x4,
} as const;

export const GPU_MAP_MODE = {
  READ: 0x0001,
  WRITE: 0x0002,
} as const;

export interface GPUAdapterInfoLike {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
}

export interface GPUSupportedLimitsLike {
  maxStorageBufferBindingSize: number;
  maxBufferSize: number;
  maxComputeWorkgroupsPerDimension: number;
  maxComputeInvocationsPerWorkgroup: number;
  maxComputeWorkgroupSizeX: number;
  maxTextureDimension2D: number;
}

export interface GPUDeviceLostInfoLike {
  reason?: string;
  message: string;
}

export interface GPUBufferLike {
  readonly size: number;
  readonly usage: number;
  mapAsync(mode: number, offset?: number, size?: number): Promise<void>;
  getMappedRange(offset?: number, size?: number): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

export interface GPUTextureViewLike {
  label?: string;
}

export interface GPUTextureLike {
  readonly width: number;
  readonly height: number;
  createView(descriptor?: Record<string, unknown>): GPUTextureViewLike;
  destroy(): void;
}

export interface GPUSamplerLike {
  label?: string;
}

export interface GPUShaderModuleLike {
  getCompilationInfo?(): Promise<{
    messages: ReadonlyArray<{
      type: 'error' | 'warning' | 'info';
      message: string;
      lineNum: number;
      linePos: number;
    }>;
  }>;
}

export interface GPUBindGroupLayoutLike {
  label?: string;
}

export interface GPUBindGroupLike {
  label?: string;
}

export interface GPUPipelineLayoutLike {
  label?: string;
}

export interface GPUComputePipelineLike {
  getBindGroupLayout(index: number): GPUBindGroupLayoutLike;
}

export interface GPURenderPipelineLike {
  getBindGroupLayout(index: number): GPUBindGroupLayoutLike;
}

export interface GPUComputePassEncoderLike {
  setPipeline(pipeline: GPUComputePipelineLike): void;
  setBindGroup(index: number, bindGroup: GPUBindGroupLike): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  end(): void;
}

export interface GPURenderPassEncoderLike {
  setPipeline(pipeline: GPURenderPipelineLike): void;
  setBindGroup(index: number, bindGroup: GPUBindGroupLike): void;
  draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void;
  end(): void;
}

export interface GPUCommandBufferLike {
  label?: string;
}

export interface GPUCommandEncoderLike {
  beginComputePass(descriptor?: { label?: string }): GPUComputePassEncoderLike;
  beginRenderPass(descriptor: {
    label?: string;
    colorAttachments: Array<{
      view: GPUTextureViewLike;
      loadOp: 'load' | 'clear';
      storeOp: 'store' | 'discard';
      clearValue?: { r: number; g: number; b: number; a: number };
    }>;
  }): GPURenderPassEncoderLike;
  clearBuffer(buffer: GPUBufferLike, offset?: number, size?: number): void;
  copyBufferToBuffer(
    source: GPUBufferLike,
    sourceOffset: number,
    destination: GPUBufferLike,
    destinationOffset: number,
    size: number
  ): void;
  finish(): GPUCommandBufferLike;
}

export interface GPUQueueLike {
  submit(commandBuffers: GPUCommandBufferLike[]): void;
  writeBuffer(
    buffer: GPUBufferLike,
    bufferOffset: number,
    data: ArrayBufferView | ArrayBuffer,
    dataOffset?: number,
    size?: number
  ): void;
  writeTexture(
    destination: { texture: GPUTextureLike; mipLevel?: number; origin?: { x?: number; y?: number; z?: number } },
    data: ArrayBufferView | ArrayBuffer,
    dataLayout: { offset?: number; bytesPerRow?: number; rowsPerImage?: number },
    size: { width: number; height?: number; depthOrArrayLayers?: number }
  ): void;
  onSubmittedWorkDone(): Promise<void>;
}

export interface GPUDeviceLike {
  readonly queue: GPUQueueLike;
  readonly limits: GPUSupportedLimitsLike;
  readonly lost: Promise<GPUDeviceLostInfoLike>;
  createBuffer(descriptor: {
    label?: string;
    size: number;
    usage: number;
    mappedAtCreation?: boolean;
  }): GPUBufferLike;
  createTexture(descriptor: {
    label?: string;
    size: { width: number; height: number; depthOrArrayLayers?: number };
    format: string;
    usage: number;
  }): GPUTextureLike;
  createSampler(descriptor?: {
    magFilter?: 'nearest' | 'linear';
    minFilter?: 'nearest' | 'linear';
    addressModeU?: 'clamp-to-edge' | 'repeat' | 'mirror-repeat';
    addressModeV?: 'clamp-to-edge' | 'repeat' | 'mirror-repeat';
  }): GPUSamplerLike;
  createShaderModule(descriptor: { label?: string; code: string }): GPUShaderModuleLike;
  createBindGroup(descriptor: {
    label?: string;
    layout: GPUBindGroupLayoutLike;
    entries: Array<{
      binding: number;
      resource:
        | { buffer: GPUBufferLike; offset?: number; size?: number }
        | GPUTextureViewLike
        | GPUSamplerLike;
    }>;
  }): GPUBindGroupLike;
  createComputePipeline(descriptor: {
    label?: string;
    layout: 'auto' | GPUPipelineLayoutLike;
    compute: { module: GPUShaderModuleLike; entryPoint: string };
  }): GPUComputePipelineLike;
  createComputePipelineAsync?(descriptor: {
    label?: string;
    layout: 'auto' | GPUPipelineLayoutLike;
    compute: { module: GPUShaderModuleLike; entryPoint: string };
  }): Promise<GPUComputePipelineLike>;
  createRenderPipeline(descriptor: {
    label?: string;
    layout: 'auto' | GPUPipelineLayoutLike;
    vertex: { module: GPUShaderModuleLike; entryPoint: string };
    fragment: {
      module: GPUShaderModuleLike;
      entryPoint: string;
      targets: Array<{ format: string }>;
    };
    primitive?: { topology?: string };
  }): GPURenderPipelineLike;
  createCommandEncoder(descriptor?: { label?: string }): GPUCommandEncoderLike;
  pushErrorScope?(filter: 'validation' | 'out-of-memory' | 'internal'): void;
  popErrorScope?(): Promise<{ message: string } | null>;
  destroy(): void;
}

export interface GPUAdapterLike {
  readonly limits: GPUSupportedLimitsLike;
  readonly info?: GPUAdapterInfoLike;
  requestAdapterInfo?(): Promise<GPUAdapterInfoLike>;
  requestDevice(descriptor?: {
    label?: string;
    requiredLimits?: Record<string, number>;
  }): Promise<GPUDeviceLike>;
}

export interface GPUCanvasContextLike {
  configure(configuration: {
    device: GPUDeviceLike;
    format: string;
    alphaMode?: 'opaque' | 'premultiplied';
    usage?: number;
  }): void;
  unconfigure?(): void;
  getCurrentTexture(): GPUTextureLike;
}

export interface GPULike {
  requestAdapter(options?: {
    powerPreference?: 'low-power' | 'high-performance';
    forceFallbackAdapter?: boolean;
  }): Promise<GPUAdapterLike | null>;
  getPreferredCanvasFormat(): string;
}

export function getNavigatorGpu(): GPULike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { gpu?: GPULike };
  return nav.gpu ?? null;
}

export function getWebGPUCanvasContext(
  canvas: HTMLCanvasElement
): GPUCanvasContextLike | null {
  try {
    const ctx = canvas.getContext('webgpu') as unknown as GPUCanvasContextLike | null;
    return ctx ?? null;
  } catch {
    return null;
  }
}
