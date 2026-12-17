import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dna, LayoutGrid, RefreshCw, ScrollText, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_SOLID_SHADING_SETTINGS,
  FlameRenderer,
} from '../engine/FlameRenderer';
import {
  generateScriptVariations,
  type FlameScript,
} from '../engine/flameScripts';
import {
  create3DBatchSlots,
  generateBatch,
  mutateFlame,
  type MutationStrength,
} from '../engine/generators';
import { buildGradientLUT } from '../engine/gradient';
import {
  generateRandomFlame,
  type RandomBatchOptions,
} from '../engine/randomizer';
import { webgpuDeviceManager } from '../engine/webgpu/WebGPUDeviceManager';
import { WebGPUFlameRenderer } from '../engine/webgpu/WebGPUFlameRenderer';
import type { Camera, FlamePreset, RenderBackend } from '../types/flame';

type RandomBatchSource = 'curated' | 'wild';
type BatchOptionKey = keyof RandomBatchOptions;

export type BatchModalMode = 'random' | 'mutate' | 'script';

interface BatchModalProps {
  open: boolean;
  mode: BatchModalMode;
  baseFlame?: FlamePreset;
  script?: FlameScript;
  preferredBackend?: RenderBackend;
  onClose: () => void;
  onSelectFlame: (preset: FlamePreset) => void;
}

const BATCH_COUNT = 6;
const CARD_WIDTH = 320;
const CARD_HEIGHT = 200;
const SAMPLES_PER_CARD = 150_000;

const STRENGTH_OPTIONS: ReadonlyArray<{ id: MutationStrength; label: string }> = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'medium', label: 'Medium' },
  { id: 'wild', label: 'Wild' },
];

const RANDOM_SOURCE_OPTIONS: ReadonlyArray<{
  id: RandomBatchSource;
  label: string;
  title: string;
}> = [
  {
    id: 'curated',
    label: 'Curated',
    title: 'Structured procedural styles (flowers, mandalas, gnarls, etc.)',
  },
  {
    id: 'wild',
    label: 'Wild / FX',
    title: 'Exploratory randomizer with post-transforms and final FX',
  },
];

const BATCH_OPTION_TOGGLES: ReadonlyArray<{
  key: BatchOptionKey;
  label: string;
  title: string;
}> = [
  {
    key: 'includeFinalTransform',
    label: 'Final FX',
    title: 'Include a random Final Transform (FX)',
  },
  {
    key: 'includeRandomVariation',
    label: '+Rand Var',
    title: 'Blend a random extra variation into a transform',
  },
  {
    key: 'randomizePalette',
    label: 'Rand Palette',
    title: 'Use randomized color palettes instead of preset/style palettes',
  },
];

function createRandomBatchPresets(
  source: RandomBatchSource,
  options: RandomBatchOptions
): FlamePreset[] {
  if (source === 'wild') {
    const threeDSlots = create3DBatchSlots(BATCH_COUNT, options);
    const twoDCount = Math.max(0, BATCH_COUNT - threeDSlots.length);
    const combined: FlamePreset[] = [
      ...threeDSlots,
      ...Array.from({ length: twoDCount }, (_, i) =>
        generateRandomFlame(i, options)
      ),
    ];
    for (let i = combined.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = combined[i];
      combined[i] = combined[j];
      combined[j] = tmp;
    }
    return combined;
  }
  return generateBatch(BATCH_COUNT, options);
}

export const BatchModal: React.FC<BatchModalProps> = ({
  open,
  mode,
  baseFlame,
  script,
  preferredBackend = 'gpu',
  onClose,
  onSelectFlame,
}) => {
  const [presets, setPresets] = useState<FlamePreset[]>([]);
  const [renderedFlags, setRenderedFlags] = useState<boolean[]>([]);
  const [isRolling, setIsRolling] = useState<boolean>(false);
  const [strength, setStrength] = useState<MutationStrength>('medium');
  const [randomSource, setRandomSource] = useState<RandomBatchSource>('curated');
  const [batchOptions, setBatchOptions] = useState<RandomBatchOptions>({
    includeFinalTransform: false,
    includeRandomVariation: false,
    randomizePalette: true,
  });
  const [seedFlame, setSeedFlame] = useState<FlamePreset | undefined>(baseFlame);
  const [generation, setGeneration] = useState<number>(1);

  const cardCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const rollIdRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const gpuRendererRef = useRef<WebGPUFlameRenderer | null>(null);

  const cancelPendingRender = useCallback(() => {
    rollIdRef.current += 1;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (gpuRendererRef.current) {
      gpuRendererRef.current.dispose();
      gpuRendererRef.current = null;
    }
  }, []);

  const renderBatchPresets = useCallback(
    (nextPresets: FlamePreset[]) => {
      cancelPendingRender();
      const rollId = rollIdRef.current;

      setPresets(nextPresets);
      setRenderedFlags(new Array(nextPresets.length).fill(false));
      setIsRolling(true);

      const resolveCamera = (preset: FlamePreset): Camera => ({
        ...preset.camera,
        camPitch: preset.camera.camPitch ?? preset.camPitch ?? 0,
        camYaw: preset.camera.camYaw ?? preset.camYaw ?? 0,
        camBank: preset.camera.camBank ?? preset.camBank ?? 0,
        camZ: preset.camera.camZ ?? preset.camZ ?? 0,
        camPerspective: preset.camera.camPerspective ?? preset.camPerspective ?? 0,
        camDOF: preset.camera.camDOF ?? preset.camDOF ?? 0,
        camZFocus: preset.camera.camZFocus ?? preset.camZFocus ?? 0,
        camDOFShape: preset.camera.camDOFShape ?? preset.camDOFShape ?? 'circle',
        camDOFSides: preset.camera.camDOFSides ?? preset.camDOFSides ?? 6,
        camDOFExponent: preset.camera.camDOFExponent ?? preset.camDOFExponent ?? 2,
      });

      const runCpuFallback = () => {
        if (rollIdRef.current !== rollId) return;
        const offscreen = document.createElement('canvas');
        let renderer: FlameRenderer;
        try {
          renderer = new FlameRenderer(offscreen);
          renderer.resize(CARD_WIDTH, CARD_HEIGHT);
        } catch {
          setIsRolling(false);
          return;
        }

        let index = 0;

        const renderNextCard = () => {
          if (rollIdRef.current !== rollId) return;

          if (index >= nextPresets.length) {
            setIsRolling(false);
            rafIdRef.current = null;
            return;
          }

          const currentIndex = index;
          const preset = nextPresets[currentIndex];
          const targetCanvas = cardCanvasRefs.current[currentIndex];

          renderer.setTransforms(preset.transforms);
          renderer.setFinalTransforms(preset.finalTransforms);
          renderer.setCamera(resolveCamera(preset));
          renderer.setColoringMode(preset.coloringMode ?? 'ifs');
          renderer.setColorScale(preset.colorScale ?? 1);
          renderer.setGradientLUT(buildGradientLUT(preset.gradientStops));
          renderer.setToneMapping(preset.toneMapping);
          renderer.setTransparentBackground(false);
          renderer.setSolidShading(preset.shading3D ?? DEFAULT_SOLID_SHADING_SETTINGS);
          renderer.accumulatePass(SAMPLES_PER_CARD);
          renderer.renderToCanvas();

          if (targetCanvas) {
            const ctx = targetCanvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
              ctx.drawImage(offscreen, 0, 0, CARD_WIDTH, CARD_HEIGHT);
            }
          }

          setRenderedFlags((prev) =>
            prev.map((done, idx) => (idx === currentIndex ? true : done))
          );

          index += 1;
          rafIdRef.current = requestAnimationFrame(renderNextCard);
        };

        rafIdRef.current = requestAnimationFrame(renderNextCard);
      };

      if (preferredBackend !== 'gpu') {
        runCpuFallback();
        return;
      }

      void (async () => {
        const shared = await webgpuDeviceManager.getContext();
        if (rollIdRef.current !== rollId) return;
        if (!shared) {
          runCpuFallback();
          return;
        }

        let gpuRenderer: WebGPUFlameRenderer;
        try {
          gpuRenderer = new WebGPUFlameRenderer(shared, null);
          gpuRenderer.setTargetSamples(0);
          gpuRenderer.resize(CARD_WIDTH, CARD_HEIGHT);
          gpuRendererRef.current = gpuRenderer;
        } catch {
          runCpuFallback();
          return;
        }

        let cpuFallbackCanvas: HTMLCanvasElement | null = null;
        let cpuFallbackRenderer: FlameRenderer | null = null;

        try {
          for (let currentIndex = 0; currentIndex < nextPresets.length; currentIndex++) {
            if (rollIdRef.current !== rollId) return;
            // Yield a frame first so canvas refs mount cleanly
            await new Promise<void>((res) => {
              rafIdRef.current = requestAnimationFrame(() => {
                rafIdRef.current = null;
                res();
              });
            });
            if (rollIdRef.current !== rollId) return;

            const preset = nextPresets[currentIndex];
            const targetCanvas = cardCanvasRefs.current[currentIndex];
            const effectiveCamera = resolveCamera(preset);

            gpuRenderer.setTransforms(preset.transforms);
            gpuRenderer.setFinalTransforms(preset.finalTransforms);
            gpuRenderer.setCamera(effectiveCamera);
            gpuRenderer.setColoringMode(preset.coloringMode ?? 'ifs');
            gpuRenderer.setColorScale(preset.colorScale ?? 1);
            gpuRenderer.setGradientLUT(buildGradientLUT(preset.gradientStops));
            gpuRenderer.setToneMapping(preset.toneMapping);
            gpuRenderer.setTransparentBackground(false);
            gpuRenderer.setSolidShading(
              preset.shading3D ?? DEFAULT_SOLID_SHADING_SETTINGS
            );

            let renderedOnGpu = false;
            const dispatched =
              !gpuRenderer.getPipelineError() &&
              gpuRenderer.accumulatePass(SAMPLES_PER_CARD);
            if (dispatched) {
              await gpuRenderer.waitIdle();
              if (rollIdRef.current !== rollId) return;
              if (!gpuRenderer.getPipelineError()) {
                const imgData = await gpuRenderer.readbackImageData();
                if (rollIdRef.current !== rollId) return;
                if (targetCanvas) {
                  const ctx = targetCanvas.getContext('2d');
                  if (ctx) {
                    ctx.putImageData(imgData, 0, 0);
                  }
                }
                renderedOnGpu = true;
              }
            }

            if (!renderedOnGpu) {
              if (!cpuFallbackRenderer) {
                cpuFallbackCanvas = document.createElement('canvas');
                cpuFallbackRenderer = new FlameRenderer(cpuFallbackCanvas);
                cpuFallbackRenderer.resize(CARD_WIDTH, CARD_HEIGHT);
              }
              cpuFallbackRenderer.setTransforms(preset.transforms);
              cpuFallbackRenderer.setFinalTransforms(preset.finalTransforms);
              cpuFallbackRenderer.setCamera(effectiveCamera);
              cpuFallbackRenderer.setColoringMode(preset.coloringMode ?? 'ifs');
              cpuFallbackRenderer.setColorScale(preset.colorScale ?? 1);
              cpuFallbackRenderer.setGradientLUT(buildGradientLUT(preset.gradientStops));
              cpuFallbackRenderer.setToneMapping(preset.toneMapping);
              cpuFallbackRenderer.setTransparentBackground(false);
              cpuFallbackRenderer.setSolidShading(
                preset.shading3D ?? DEFAULT_SOLID_SHADING_SETTINGS
              );
              cpuFallbackRenderer.accumulatePass(SAMPLES_PER_CARD);
              cpuFallbackRenderer.renderToCanvas();
              if (targetCanvas && cpuFallbackCanvas) {
                const ctx = targetCanvas.getContext('2d');
                if (ctx) {
                  ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
                  ctx.drawImage(cpuFallbackCanvas, 0, 0, CARD_WIDTH, CARD_HEIGHT);
                }
              }
            }

            setRenderedFlags((prev) =>
              prev.map((done, idx) => (idx === currentIndex ? true : done))
            );
          }
          if (rollIdRef.current === rollId) {
            setIsRolling(false);
          }
        } finally {
          if (gpuRendererRef.current === gpuRenderer) {
            gpuRendererRef.current = null;
          }
          gpuRenderer.dispose();
        }
      })();
    },
    [cancelPendingRender, preferredBackend]
  );

  const rollBatch = useCallback(
    (
      overrideStrength?: MutationStrength,
      overrideSeed?: FlamePreset,
      overrideSource?: RandomBatchSource,
      overrideOptions?: RandomBatchOptions
    ) => {
      if (mode === 'script') {
        if (!baseFlame || !script) return;
        const nextPresets = generateScriptVariations(script, baseFlame, BATCH_COUNT);
        renderBatchPresets(nextPresets);
        return;
      }
      if (mode === 'mutate') {
        const activeSeed = overrideSeed ?? seedFlame ?? baseFlame;
        if (!activeSeed) return;
        const activeStrength = overrideStrength ?? strength;
        const nextPresets = mutateFlame(activeSeed, activeStrength, BATCH_COUNT);
        renderBatchPresets(nextPresets);
        return;
      }
      const nextPresets = createRandomBatchPresets(
        overrideSource ?? randomSource,
        overrideOptions ?? batchOptions
      );
      renderBatchPresets(nextPresets);
    },
    [
      baseFlame,
      batchOptions,
      mode,
      randomSource,
      renderBatchPresets,
      script,
      seedFlame,
      strength,
    ]
  );

  useEffect(() => {
    if (!open) {
      cancelPendingRender();
      setIsRolling(false);
      return;
    }

    if (mode === 'script' && baseFlame && script) {
      const nextPresets = generateScriptVariations(script, baseFlame, BATCH_COUNT);
      renderBatchPresets(nextPresets);
    } else if (mode === 'mutate' && baseFlame) {
      setSeedFlame(baseFlame);
      setGeneration(1);
      const nextPresets = mutateFlame(baseFlame, strength, BATCH_COUNT);
      renderBatchPresets(nextPresets);
    } else {
      const nextPresets = createRandomBatchPresets(randomSource, batchOptions);
      renderBatchPresets(nextPresets);
    }

    return () => {
      cancelPendingRender();
    };
    // Intentionally trigger initial roll only when modal opens or switches mode/baseFlame/script.
    // Strength, random source, and modifier changes are handled directly by their click handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, baseFlame, script, renderBatchPresets, cancelPendingRender]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const isMutateMode = mode === 'mutate';
  const isScriptMode = mode === 'script';
  const activeSeedName = (seedFlame ?? baseFlame)?.name ?? 'Active Flame';

  const handlePickPreset = (preset: FlamePreset) => {
    onSelectFlame(preset);
    onClose();
  };

  const handleSelectStrength = (nextStrength: MutationStrength) => {
    setStrength(nextStrength);
    rollBatch(nextStrength);
  };

  const handleSelectRandomSource = (nextSource: RandomBatchSource) => {
    setRandomSource(nextSource);
    rollBatch(undefined, undefined, nextSource, batchOptions);
  };

  const handleToggleBatchOption = (key: BatchOptionKey) => {
    const nextOptions: RandomBatchOptions = {
      ...batchOptions,
      [key]: !batchOptions[key],
    };
    setBatchOptions(nextOptions);
    rollBatch(undefined, undefined, randomSource, nextOptions);
  };

  const handleMutateFromHere = (preset: FlamePreset) => {
    setSeedFlame(preset);
    setGeneration((gen) => gen + 1);
    rollBatch(strength, preset);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-modal-title"
        className="w-full max-w-[1040px] max-h-[90vh] bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="px-5 py-3.5 bg-[#0d1016] border-b border-[#222834] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {isScriptMode ? (
              <ScrollText className="w-4 h-4 text-amber-400 shrink-0" />
            ) : isMutateMode ? (
              <Dna className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <LayoutGrid className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h2
                id="batch-modal-title"
                className="text-sm font-semibold text-slate-100 leading-tight"
              >
                {isScriptMode
                  ? `Script Variations: ${script?.name ?? 'Flame Script'}`
                  : isMutateMode
                    ? 'Mutate Active Flame'
                    : 'Random Batch'}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {isScriptMode
                  ? `6 seeded runs of ${script?.name ?? 'script'} on ${baseFlame?.name ?? 'Active Flame'} · Click any card to apply`
                  : isMutateMode
                    ? `Gen ${generation} from ${activeSeedName} · Click a card to load or evolve further`
                    : 'Click any flame to load it into the studio editor'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isScriptMode ? null : isMutateMode ? (
              <div
                role="radiogroup"
                aria-label="Mutation strength"
                className="inline-flex items-center p-0.5 rounded bg-[#141821] border border-[#252c3b]"
              >
                {STRENGTH_OPTIONS.map((opt) => {
                  const active = opt.id === strength;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleSelectStrength(opt.id)}
                      className={`h-7 px-2.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#222a3a] text-amber-300 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="radiogroup"
                  aria-label="Random batch generation mode"
                  className="inline-flex items-center p-0.5 rounded bg-[#141821] border border-[#252c3b]"
                >
                  {RANDOM_SOURCE_OPTIONS.map((opt) => {
                    const active = opt.id === randomSource;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        title={opt.title}
                        onClick={() => handleSelectRandomSource(opt.id)}
                        className={`h-7 px-2.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#222a3a] text-amber-300 shadow-sm'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  role="group"
                  aria-label="Random batch modifiers"
                  className="inline-flex items-center gap-1"
                >
                  {BATCH_OPTION_TOGGLES.map((item) => {
                    const active = batchOptions[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={active}
                        title={item.title}
                        onClick={() => handleToggleBatchOption(item.key)}
                        className={`h-8 px-2.5 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                            : 'bg-[#141821] border-[#252c3b] text-slate-400 hover:text-slate-200 hover:border-[#343e52]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => rollBatch()}
              className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRolling ? 'animate-spin' : ''}`} />
              {isScriptMode
                ? 'Re-Roll Variations'
                : isMutateMode
                  ? 'Re-Mutate'
                  : 'Roll New Batch'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={
                isScriptMode
                  ? 'Close Script Variations dialog'
                  : isMutateMode
                    ? 'Close Mutate dialog'
                    : 'Close Random Batch dialog'
              }
              className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto studio-scroll">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {presets.map((preset, idx) => {
              const isRendered = Boolean(renderedFlags[idx]);
              return (
                <div
                  key={preset.id}
                  className="group relative flex flex-col rounded-md overflow-hidden bg-[#0c0f15] border border-[#232a38] hover:border-amber-500/70 focus-within:ring-2 focus-within:ring-amber-400/60 transition-all shadow-md hover:shadow-amber-500/5"
                >
                  <button
                    type="button"
                    onClick={() => handlePickPreset(preset)}
                    className="flex flex-col w-full text-left focus:outline-none cursor-pointer"
                  >
                    <div className="relative w-full aspect-[16/10] bg-[#07080b] overflow-hidden">
                      <canvas
                        ref={(el) => {
                          cardCanvasRefs.current[idx] = el;
                        }}
                        width={CARD_WIDTH}
                        height={CARD_HEIGHT}
                        className="block w-full h-full object-cover"
                      />
                      {!isRendered && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[#090c12]/90">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400 animate-pulse">
                            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                            Rendering 150k...
                          </span>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-amber-400/0 group-hover:bg-amber-400/5 transition-colors pointer-events-none" />
                    </div>

                    <div className="px-3 py-2 bg-[#11151d] border-t border-[#1e2432] flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-200 group-hover:text-amber-300 transition-colors truncate">
                        {preset.name}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                        {(() => {
                          const activeFxCount = preset.finalTransforms.filter(
                            (fx) => fx.enabled !== false
                          ).length;
                          if (activeFxCount === 0) return null;
                          return (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold">
                              {activeFxCount > 1 ? `${activeFxCount} FX` : 'FX'}
                            </span>
                          );
                        })()}
                        <span className="text-slate-500">
                          {preset.transforms.length}T
                        </span>
                      </div>
                    </div>
                  </button>

                  {isMutateMode && isRendered && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMutateFromHere(preset);
                      }}
                      title="Generate 6 new mutations seeded from this card"
                      className="absolute right-2.5 bottom-11 z-10 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-[#0d1016]/90 hover:bg-amber-500 text-amber-300 hover:text-[#090b0f] border border-amber-500/50 hover:border-amber-400 shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer backdrop-blur-[2px]"
                    >
                      <Dna className="w-3 h-3" />
                      Mutate From Here
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
