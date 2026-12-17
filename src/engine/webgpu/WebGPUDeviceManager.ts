import {
  getNavigatorGpu,
  type GPUAdapterLike,
  type GPUComputePipelineLike,
  type GPUDeviceLike,
  type GPURenderPipelineLike,
} from './webgpuTypes';

export interface WebGPUCapability {
  available: boolean;
  adapterLabel: string | null;
  reason: string | null;
}

export interface SharedWebGPUContext {
  device: GPUDeviceLike;
  adapter: GPUAdapterLike;
  canvasFormat: string;
  adapterLabel: string;
}

type DeviceLostListener = (reason: string) => void;

class WebGPUDeviceManagerImpl {
  private initPromise: Promise<SharedWebGPUContext | null> | null = null;
  private context: SharedWebGPUContext | null = null;
  private capability: WebGPUCapability | null = null;
  private chaosPipelineCache = new Map<string, GPUComputePipelineLike>();
  private failedChaosSignatures = new Map<string, string>();
  private namedComputePipelines = new Map<string, GPUComputePipelineLike>();
  private namedRenderPipelines = new Map<string, GPURenderPipelineLike>();
  private lostListeners = new Set<DeviceLostListener>();

  public async probe(): Promise<WebGPUCapability> {
    if (this.capability) {
      return this.capability;
    }
    const ctx = await this.getContext();
    if (ctx) {
      this.capability = {
        available: true,
        adapterLabel: ctx.adapterLabel,
        reason: null,
      };
      return this.capability;
    }
    return (
      this.capability ?? {
        available: false,
        adapterLabel: null,
        reason: 'WebGPU unavailable',
      }
    );
  }

  public getCachedCapability(): WebGPUCapability | null {
    return this.capability;
  }

  public getCachedContext(): SharedWebGPUContext | null {
    return this.context;
  }

  public onDeviceLost(listener: DeviceLostListener): () => void {
    this.lostListeners.add(listener);
    return () => {
      this.lostListeners.delete(listener);
    };
  }

  public async getContext(): Promise<SharedWebGPUContext | null> {
    if (this.context) {
      return this.context;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.initialize();
    const result = await this.initPromise;
    if (!result) {
      this.initPromise = null;
    }
    return result;
  }

  private async initialize(): Promise<SharedWebGPUContext | null> {
    const gpu = getNavigatorGpu();
    if (!gpu) {
      this.capability = {
        available: false,
        adapterLabel: null,
        reason: 'Browser does not expose WebGPU',
      };
      return null;
    }

    try {
      let adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) {
        adapter = await gpu.requestAdapter();
      }
      if (!adapter) {
        this.capability = {
          available: false,
          adapterLabel: null,
          reason: 'No compatible WebGPU adapter found',
        };
        return null;
      }

      const requiredLimits: Record<string, number> = {};
      // Request generous storage buffer size (up to 256MB) so 4K high-res exports work cleanly.
      const desiredStorageBytes = 256 * 1024 * 1024;
      if (adapter.limits?.maxStorageBufferBindingSize) {
        requiredLimits.maxStorageBufferBindingSize = Math.min(
          adapter.limits.maxStorageBufferBindingSize,
          desiredStorageBytes
        );
      }
      if (adapter.limits?.maxBufferSize) {
        requiredLimits.maxBufferSize = Math.min(
          adapter.limits.maxBufferSize,
          desiredStorageBytes
        );
      }

      let device: GPUDeviceLike;
      try {
        device = await adapter.requestDevice({
          label: 'OpenFlame Studio WebGPU Device',
          requiredLimits,
        });
      } catch {
        device = await adapter.requestDevice({
          label: 'OpenFlame Studio WebGPU Device',
        });
      }

      const canvasFormat = gpu.getPreferredCanvasFormat() || 'bgra8unorm';
      let adapterLabel = 'WebGPU';
      try {
        const info =
          adapter.info ??
          (typeof adapter.requestAdapterInfo === 'function'
            ? await adapter.requestAdapterInfo()
            : undefined);
        const parts = [info?.vendor, info?.description || info?.architecture || info?.device]
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((p) => p.trim());
        if (parts.length > 0) {
          adapterLabel = parts.join(' ');
        }
      } catch {
        // Adapter info is optional across browsers.
      }

      const shared: SharedWebGPUContext = {
        device,
        adapter,
        canvasFormat,
        adapterLabel,
      };
      this.context = shared;
      this.capability = {
        available: true,
        adapterLabel,
        reason: null,
      };

      void device.lost.then((lostInfo) => {
        if (this.context?.device !== device) return;
        const msg = lostInfo?.message || lostInfo?.reason || 'GPU device lost';
        this.context = null;
        this.initPromise = null;
        this.chaosPipelineCache.clear();
        this.failedChaosSignatures.clear();
        this.namedComputePipelines.clear();
        this.namedRenderPipelines.clear();
        this.capability = {
          available: false,
          adapterLabel: null,
          reason: `GPU context lost (${msg})`,
        };
        for (const listener of this.lostListeners) {
          try {
            listener(msg);
          } catch {
            // Isolate listener failures.
          }
        }
      });

      return shared;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to initialize WebGPU';
      this.capability = {
        available: false,
        adapterLabel: null,
        reason: msg,
      };
      return null;
    }
  }

  public getChaosPipelineError(key: string): string | null {
    return this.failedChaosSignatures.get(key) ?? null;
  }

  public getOrCreateChaosPipeline(
    key: string,
    buildWGSL: () => string,
    onValidationError?: (reason: string) => void
  ): GPUComputePipelineLike | null {
    if (!this.context) {
      throw new Error('WebGPU device not initialized');
    }
    const previousError = this.failedChaosSignatures.get(key);
    if (previousError) {
      onValidationError?.(previousError);
      return null;
    }
    const existing = this.chaosPipelineCache.get(key);
    if (existing) {
      return existing;
    }
    const device = this.context.device;
    const code = buildWGSL();
    const hasErrorScope =
      typeof device.pushErrorScope === 'function' &&
      typeof device.popErrorScope === 'function';
    if (hasErrorScope) {
      device.pushErrorScope!('validation');
    }
    const module = device.createShaderModule({
      label: `OpenFlame Chaos [${key}]`,
      code,
    });
    const pipeline = device.createComputePipeline({
      label: `OpenFlame Chaos Pipeline [${key}]`,
      layout: 'auto',
      compute: {
        module,
        entryPoint: 'main',
      },
    });
    // Cap cache size so long sessions with many variation combos don't retain unbounded pipelines.
    if (this.chaosPipelineCache.size >= 48) {
      const oldestKey = this.chaosPipelineCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.chaosPipelineCache.delete(oldestKey);
      }
    }
    this.chaosPipelineCache.set(key, pipeline);

    const reportFailure = (msg: string) => {
      if (this.context?.device !== device) return;
      if (this.failedChaosSignatures.has(key)) return;
      const summary = msg.length > 120 ? `${msg.slice(0, 117)}...` : msg;
      this.failedChaosSignatures.set(key, summary);
      if (this.chaosPipelineCache.get(key) === pipeline) {
        this.chaosPipelineCache.delete(key);
      }
      console.warn(`[OpenFlame WebGPU] Chaos shader validation failed [${key}]:`, msg);
      onValidationError?.(summary);
    };

    if (hasErrorScope) {
      void device.popErrorScope!().then((err) => {
        if (err) {
          reportFailure(err.message || 'WGSL validation error');
        }
      });
    }
    if (typeof module.getCompilationInfo === 'function') {
      void module.getCompilationInfo().then((info) => {
        const firstErr = info.messages.find((m) => m.type === 'error');
        if (firstErr) {
          reportFailure(
            `WGSL error (L${firstErr.lineNum}:${firstErr.linePos}): ${firstErr.message}`
          );
        }
      });
    }

    return pipeline;
  }

  public getOrCreateComputePipeline(
    name: string,
    code: string,
    entryPoint = 'main'
  ): GPUComputePipelineLike {
    if (!this.context) {
      throw new Error('WebGPU device not initialized');
    }
    const existing = this.namedComputePipelines.get(name);
    if (existing) {
      return existing;
    }
    const module = this.context.device.createShaderModule({
      label: `OpenFlame Compute [${name}]`,
      code,
    });
    const pipeline = this.context.device.createComputePipeline({
      label: `OpenFlame Compute Pipeline [${name}]`,
      layout: 'auto',
      compute: {
        module,
        entryPoint,
      },
    });
    this.namedComputePipelines.set(name, pipeline);
    return pipeline;
  }

  public getOrCreateRenderPipeline(
    name: string,
    code: string,
    vertexEntry = 'vs_main',
    fragmentEntry = 'fs_main'
  ): GPURenderPipelineLike {
    if (!this.context) {
      throw new Error('WebGPU device not initialized');
    }
    const fullKey = `${name}:${this.context.canvasFormat}`;
    const existing = this.namedRenderPipelines.get(fullKey);
    if (existing) {
      return existing;
    }
    const module = this.context.device.createShaderModule({
      label: `OpenFlame Render [${name}]`,
      code,
    });
    const pipeline = this.context.device.createRenderPipeline({
      label: `OpenFlame Render Pipeline [${name}]`,
      layout: 'auto',
      vertex: {
        module,
        entryPoint: vertexEntry,
      },
      fragment: {
        module,
        entryPoint: fragmentEntry,
        targets: [{ format: this.context.canvasFormat }],
      },
      primitive: {
        topology: 'triangle-list',
      },
    });
    this.namedRenderPipelines.set(fullKey, pipeline);
    return pipeline;
  }
}

export const webgpuDeviceManager = new WebGPUDeviceManagerImpl();
