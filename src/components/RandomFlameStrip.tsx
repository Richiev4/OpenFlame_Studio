import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dices, Lock, RefreshCw, Sparkles, Unlock } from 'lucide-react';
import { FlameRenderer } from '../engine/FlameRenderer';
import {
  create3DBatchSlots,
  generateBatch as generateCuratedBatch,
  mutateFlame,
} from '../engine/generators';
import {
  DEFAULT_RANDOM_BATCH_OPTIONS,
  generateRandomFlame,
  renderFlamePreview,
  type RandomBatchOptions,
} from '../engine/randomizer';
import type { FlamePreset } from '../types/flame';

type BatchGenerationMode = 'wild' | 'curated';
type BatchOptionKey = keyof RandomBatchOptions;

interface PreviewEntry {
  preset: FlamePreset;
  thumbnail: string | null;
  locked: boolean;
}

interface RandomFlameStripProps {
  activeFlameId: string;
  onLoadFlame: (preset: FlamePreset) => void;
}

const PREVIEW_COUNT = 15;
const PREVIEW_WIDTH = 168;
const PREVIEW_HEIGHT = 112;

const GENERATION_MODE_OPTIONS: ReadonlyArray<{
  id: BatchGenerationMode;
  label: string;
  title: string;
}> = [
  {
    id: 'wild',
    label: 'Wild / FX',
    title: 'Exploratory randomizer with post-transforms and final FX',
  },
  {
    id: 'curated',
    label: 'Curated',
    title: 'Structured procedural styles (flowers, mandalas, gnarls, etc.)',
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
    label: '+Var',
    title: 'Blend a random extra variation into a transform',
  },
  {
    key: 'randomizePalette',
    label: 'Palette',
    title: 'Use randomized color palettes instead of preset/style palettes',
  },
];

export const RandomFlameStrip: React.FC<RandomFlameStripProps> = ({
  activeFlameId,
  onLoadFlame,
}) => {
  const [entries, setEntries] = useState<PreviewEntry[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [generationMode, setGenerationMode] = useState<BatchGenerationMode>('wild');
  const [batchOptions, setBatchOptions] = useState<RandomBatchOptions>(() => ({
    ...DEFAULT_RANDOM_BATCH_OPTIONS,
  }));
  const entriesRef = useRef<PreviewEntry[]>([]);
  const batchIdRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);

  const commitEntries = useCallback((next: PreviewEntry[]) => {
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const renderPendingEntries = useCallback(
    (nextEntries: PreviewEntry[]) => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      const batchId = ++batchIdRef.current;
      commitEntries(nextEntries);

      const pendingPresets = nextEntries
        .filter((item) => item.thumbnail === null)
        .map((item) => item.preset);

      if (pendingPresets.length === 0) {
        setIsGenerating(false);
        return;
      }

      setIsGenerating(true);

      const canvas = document.createElement('canvas');
      let renderer: FlameRenderer;
      try {
        renderer = new FlameRenderer(canvas);
        renderer.resize(PREVIEW_WIDTH, PREVIEW_HEIGHT);
      } catch {
        setIsGenerating(false);
        return;
      }

      let index = 0;

      const renderNext = () => {
        if (batchIdRef.current !== batchId) return;

        if (index >= pendingPresets.length) {
          setIsGenerating(false);
          rafIdRef.current = null;
          return;
        }

        const preset = pendingPresets[index];
        const thumbnail = renderFlamePreview(preset, renderer, canvas);

        setEntries((prev) => {
          const updated = prev.map((item) =>
            item.preset.id === preset.id ? { ...item, thumbnail } : item
          );
          entriesRef.current = updated;
          return updated;
        });

        index += 1;
        rafIdRef.current = requestAnimationFrame(renderNext);
      };

      rafIdRef.current = requestAnimationFrame(renderNext);
    },
    [commitEntries]
  );

  const generateBatch = useCallback(
    (mode: BatchGenerationMode, options: RandomBatchOptions) => {
      const current = entriesRef.current;
      const lockedIndices = new Set<number>();
      for (let i = 0; i < PREVIEW_COUNT; i++) {
        if (current[i]?.locked) {
          lockedIndices.add(i);
        }
      }

      const neededCount = PREVIEW_COUNT - lockedIndices.size;
      if (neededCount <= 0) {
        return;
      }

      let freshPresets: FlamePreset[];
      if (mode === 'curated') {
        freshPresets = generateCuratedBatch(neededCount, options);
      } else {
        const threeDSlots = create3DBatchSlots(neededCount, options);
        const twoDCount = Math.max(0, neededCount - threeDSlots.length);
        freshPresets = [
          ...threeDSlots,
          ...Array.from({ length: twoDCount }, (_, i) =>
            generateRandomFlame(i, options)
          ),
        ];
        for (let i = freshPresets.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = freshPresets[i];
          freshPresets[i] = freshPresets[j];
          freshPresets[j] = tmp;
        }
      }

      let freshCursor = 0;
      const nextEntries: PreviewEntry[] = Array.from({ length: PREVIEW_COUNT }, (_, i) => {
        if (lockedIndices.has(i) && current[i]) {
          return current[i];
        }
        const preset = freshPresets[freshCursor++];
        return { preset, thumbnail: null, locked: false };
      });

      renderPendingEntries(nextEntries);
    },
    [renderPendingEntries]
  );

  const generateMoreLike = useCallback(
    (sourcePreset: FlamePreset) => {
      const current = entriesRef.current;
      const keepIndices = new Set<number>();
      for (let i = 0; i < PREVIEW_COUNT; i++) {
        const item = current[i];
        if (item && (item.locked || item.preset.id === sourcePreset.id)) {
          keepIndices.add(i);
        }
      }

      const neededCount = PREVIEW_COUNT - keepIndices.size;
      if (neededCount <= 0) {
        return;
      }

      const mutatedPresets = mutateFlame(sourcePreset, 'medium', neededCount);
      let mutCursor = 0;
      const nextEntries: PreviewEntry[] = Array.from({ length: PREVIEW_COUNT }, (_, i) => {
        if (keepIndices.has(i) && current[i]) {
          return current[i];
        }
        const preset = mutatedPresets[mutCursor++];
        return { preset, thumbnail: null, locked: false };
      });

      setSelectedId(sourcePreset.id);
      renderPendingEntries(nextEntries);
    },
    [renderPendingEntries]
  );

  const toggleLock = useCallback((presetId: string) => {
    setEntries((prev) => {
      const updated = prev.map((item) =>
        item.preset.id === presetId ? { ...item, locked: !item.locked } : item
      );
      entriesRef.current = updated;
      return updated;
    });
  }, []);

  useEffect(() => {
    generateBatch(generationMode, batchOptions);
    return () => {
      batchIdRef.current += 1;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [batchOptions, generateBatch, generationMode]);

  const toggleBatchOption = (key: BatchOptionKey) => {
    setBatchOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const lockedCount = entries.filter((entry) => entry.locked).length;
  const unlockedCount = PREVIEW_COUNT - lockedCount;

  return (
    <aside
      aria-label="Random flame previews"
      className="w-[196px] shrink-0 h-full bg-[#0d1016] border-r border-[#222834] flex flex-col overflow-hidden"
    >
      <div className="p-3 border-b border-[#222834] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Dices className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <h2 className="text-xs font-semibold tracking-wide text-slate-200 truncate">
              Random
            </h2>
          </div>
          <span className="font-mono text-[10px] tabular-nums text-slate-500">
            {lockedCount > 0 ? `${lockedCount}/${PREVIEW_COUNT} locked` : PREVIEW_COUNT}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Random batch generation mode"
          className="grid grid-cols-2 p-0.5 rounded bg-[#141821] border border-[#252c3b]"
        >
          {GENERATION_MODE_OPTIONS.map((opt) => {
            const active = opt.id === generationMode;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                title={opt.title}
                onClick={() => setGenerationMode(opt.id)}
                className={`h-6 px-1.5 text-[11px] font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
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
          className="grid grid-cols-3 gap-1"
        >
          {BATCH_OPTION_TOGGLES.map((item) => {
            const active = batchOptions[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                title={item.title}
                onClick={() => toggleBatchOption(item.key)}
                className={`h-6 px-1 text-[10px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                    : 'bg-[#141821] border-[#252c3b] text-slate-500 hover:text-slate-300 hover:border-[#343e52]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={unlockedCount === 0}
          onClick={() => generateBatch(generationMode, batchOptions)}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] disabled:opacity-50 disabled:cursor-not-allowed text-slate-200 hover:text-amber-300 border border-[#2a3242] rounded transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isGenerating ? 'animate-spin text-amber-400' : ''}`} />
          {unlockedCount === 0 ? 'All Locked' : `Generate ${unlockedCount}`}
        </button>

        <p className="text-[10px] text-slate-500 text-center">
          Double-click preview to load
        </p>
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll p-2.5 space-y-2">
        {entries.map((entry, idx) => {
          const isLoaded = entry.preset.id === activeFlameId;
          const isFocused = entry.preset.id === selectedId;
          const canGenerateMore =
            unlockedCount > (entry.locked ? 0 : 1);

          return (
            <div
              key={entry.preset.id}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedId(entry.preset.id)}
              onDoubleClick={() => onLoadFlame(entry.preset)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onLoadFlame(entry.preset);
                }
              }}
              title={`Double-click to load "${entry.preset.name}"`}
              className={`group relative block w-full aspect-[3/2] rounded overflow-hidden border transition-all cursor-pointer text-left bg-[#07080b] focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-400 ${
                isLoaded
                  ? 'border-amber-400 ring-1 ring-amber-400/40'
                  : entry.locked
                    ? 'border-amber-500/60'
                    : isFocused
                      ? 'border-slate-500'
                      : 'border-[#232a38] hover:border-amber-500/60'
              }`}
            >
              {entry.thumbnail ? (
                <img
                  src={entry.thumbnail}
                  alt={entry.preset.name}
                  draggable={false}
                  className="w-full h-full object-cover select-none"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-[#0b0e14]">
                  <span className="text-[10px] font-mono text-slate-600 animate-pulse">
                    Rendering...
                  </span>
                </div>
              )}

              <div className="absolute top-1 left-1 flex items-center gap-1">
                <span className="px-1 py-0.5 rounded bg-[#090b0f]/75 text-[9px] font-mono tabular-nums text-slate-400">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                {isLoaded && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/90 text-[9px] font-semibold text-[#090b0f]">
                    Active
                  </span>
                )}
              </div>

              <div className="absolute top-1 right-1 flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canGenerateMore}
                  aria-label={`Generate more flames like ${entry.preset.name}`}
                  title={
                    canGenerateMore
                      ? 'Generate more flames like this'
                      : 'Unlock another slot to generate more like this'
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    generateMoreLike(entry.preset);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  className="w-5 h-5 inline-flex items-center justify-center rounded bg-[#090b0f]/80 hover:bg-amber-500 text-slate-300 hover:text-[#090b0f] border border-[#2a3242]/90 hover:border-amber-400 opacity-75 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                </button>

                <button
                  type="button"
                  aria-pressed={entry.locked}
                  aria-label={
                    entry.locked
                      ? `Unlock ${entry.preset.name}`
                      : `Lock ${entry.preset.name}`
                  }
                  title={
                    entry.locked
                      ? 'Unlock flame (allow replacement)'
                      : 'Lock flame (keep on regenerate)'
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLock(entry.preset.id);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  className={`w-5 h-5 inline-flex items-center justify-center rounded border transition-all cursor-pointer ${
                    entry.locked
                      ? 'bg-amber-500/90 border-amber-400 text-[#090b0f] opacity-100 shadow-sm'
                      : 'bg-[#090b0f]/80 hover:bg-[#1a2030] border-[#2a3242]/90 hover:border-amber-500/60 text-slate-300 hover:text-amber-300 opacity-75 group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                >
                  {entry.locked ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Unlock className="w-3 h-3" />
                  )}
                </button>
              </div>

              <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-[#07080b]/95 via-[#07080b]/60 to-transparent">
                <div className="text-[10px] font-medium text-slate-200 truncate group-hover:text-amber-200 transition-colors">
                  {entry.preset.name}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
