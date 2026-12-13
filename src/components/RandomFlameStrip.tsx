import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  Dices,
  Lock,
  RefreshCw,
  Save,
  ScrollText,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import {
  cloneSolidShadingSettings,
  FlameRenderer,
} from '../engine/FlameRenderer';
import { runCustomFlameScript } from '../engine/flameScripts';
import { clonePostProcessSettings } from '../engine/postProcess';
import {
  create3DBatchSlots,
  generateBatch as generateCuratedBatch,
  mutateFlame,
} from '../engine/generators';
import { clonePreset } from '../engine/presets';
import {
  DEFAULT_RANDOM_BATCH_OPTIONS,
  generateRandomFlame,
  renderFlamePreview,
  type RandomBatchOptions,
} from '../engine/randomizer';
import {
  loadSavedScripts,
  SAVED_SCRIPTS_UPDATED_EVENT,
} from '../engine/storage';
import type { FlamePreset, SavedScript } from '../types/flame';

type BatchGenerationMode = 'wild' | 'curated';
type BatchOptionKey = keyof RandomBatchOptions;

interface PreviewEntry {
  preset: FlamePreset;
  thumbnail: string | null;
  locked: boolean;
  unsaved: boolean;
}

interface PendingSaveItem {
  id: string;
  preset: FlamePreset;
  thumbnail: string | null;
  name: string;
  selected: boolean;
}

interface RandomFlameStripProps {
  activeFlameId: string;
  activeFlame: FlamePreset;
  hasUnsavedChanges: boolean;
  savedOriginSignal: { sourceId: string; seq: number } | null;
  onLoadFlame: (preset: FlamePreset) => void;
  onSaveFlames: (
    items: Array<{
      preset: FlamePreset;
      name: string;
      thumbnail: string | null;
    }>
  ) => boolean;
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
  activeFlame,
  hasUnsavedChanges,
  savedOriginSignal,
  onLoadFlame,
  onSaveFlames,
}) => {
  const [entries, setEntries] = useState<PreviewEntry[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [generationMode, setGenerationMode] = useState<BatchGenerationMode>('wild');
  const [batchOptions, setBatchOptions] = useState<RandomBatchOptions>(() => ({
    ...DEFAULT_RANDOM_BATCH_OPTIONS,
  }));
  const [loadedScripts, setLoadedScripts] = useState<SavedScript[]>(() =>
    loadSavedScripts()
  );
  const [mixLoadedScripts, setMixLoadedScripts] = useState<boolean>(false);
  const [pendingSaveItems, setPendingSaveItems] = useState<PendingSaveItem[] | null>(
    null
  );
  const entriesRef = useRef<PreviewEntry[]>([]);
  const batchIdRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const activeFlameRef = useRef<FlamePreset>(activeFlame);
  activeFlameRef.current = activeFlame;
  const activeFlameIdRef = useRef<string>(activeFlameId);
  activeFlameIdRef.current = activeFlameId;
  const hasUnsavedChangesRef = useRef<boolean>(hasUnsavedChanges);
  hasUnsavedChangesRef.current = hasUnsavedChanges;
  const loadedScriptsRef = useRef<SavedScript[]>(loadedScripts);
  loadedScriptsRef.current = loadedScripts;
  const mixLoadedScriptsRef = useRef<boolean>(mixLoadedScripts);
  mixLoadedScriptsRef.current = mixLoadedScripts;
  const livePreviewRef = useRef<{
    canvas: HTMLCanvasElement;
    renderer: FlameRenderer;
  } | null>(null);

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

      const availableScripts = loadedScriptsRef.current;
      if (mixLoadedScriptsRef.current && availableScripts.length > 0 && freshPresets.length > 0) {
        const minCount = Math.max(1, Math.floor(freshPresets.length * 0.3));
        const maxCount = Math.max(minCount, Math.ceil(freshPresets.length * 0.65));
        const targetScriptedCount =
          minCount + Math.floor(Math.random() * (maxCount - minCount + 1));

        const slotIndices = Array.from({ length: freshPresets.length }, (_, i) => i);
        for (let i = slotIndices.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = slotIndices[i];
          slotIndices[i] = slotIndices[j];
          slotIndices[j] = tmp;
        }

        const chosenIndices = slotIndices.slice(0, targetScriptedCount);
        for (const slotIdx of chosenIndices) {
          const basePreset = freshPresets[slotIdx];
          const maxAttempts = Math.min(3, availableScripts.length);
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const script =
              availableScripts[Math.floor(Math.random() * availableScripts.length)];
            const result = runCustomFlameScript(script.code, basePreset);
            if (!result.error && result.flame) {
              const scriptedName = result.flame.name.trim();
              const combinedName =
                scriptedName && scriptedName !== basePreset.name
                  ? scriptedName.toLowerCase().includes(script.name.toLowerCase())
                    ? scriptedName
                    : `${scriptedName} · ${script.name}`
                  : `${basePreset.name} · ${script.name}`;
              freshPresets[slotIdx] = {
                ...result.flame,
                id: basePreset.id,
                name: combinedName.slice(0, 80),
              };
              break;
            }
          }
        }
      }

      let freshCursor = 0;
      const nextEntries: PreviewEntry[] = Array.from({ length: PREVIEW_COUNT }, (_, i) => {
        if (lockedIndices.has(i) && current[i]) {
          return current[i];
        }
        const preset = freshPresets[freshCursor++];
        return { preset, thumbnail: null, locked: false, unsaved: false };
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
        return { preset, thumbnail: null, locked: false, unsaved: false };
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

  const renderPreviewDataUrl = useCallback((preset: FlamePreset): string | null => {
    try {
      if (!livePreviewRef.current) {
        const canvas = document.createElement('canvas');
        const renderer = new FlameRenderer(canvas);
        renderer.resize(PREVIEW_WIDTH, PREVIEW_HEIGHT);
        livePreviewRef.current = { canvas, renderer };
      }
      const { canvas, renderer } = livePreviewRef.current;
      renderer.setPostProcess(clonePostProcessSettings(preset.postProcess));
      renderer.setSolidShading(cloneSolidShadingSettings(preset.shading3D));
      return renderFlamePreview(preset, renderer, canvas);
    } catch {
      return null;
    }
  }, []);

  const syncActiveEditsToEntry = useCallback((): PreviewEntry[] => {
    const current = entriesRef.current;
    if (!hasUnsavedChangesRef.current) return current;
    const targetId = activeFlameIdRef.current;
    const idx = current.findIndex((entry) => entry.preset.id === targetId);
    if (idx === -1) return current;

    const latestPreset = clonePreset(activeFlameRef.current);
    const rendered = renderPreviewDataUrl(latestPreset);
    const next = current.map((entry, i) =>
      i === idx
        ? {
            ...entry,
            preset: latestPreset,
            thumbnail: rendered ?? entry.thumbnail,
            unsaved: true,
          }
        : entry
    );
    commitEntries(next);
    return next;
  }, [commitEntries, renderPreviewDataUrl]);

  const handleLoadEntry = useCallback(
    (entry: PreviewEntry) => {
      if (entry.preset.id === activeFlameIdRef.current) return;
      const synced = syncActiveEditsToEntry();
      const latestTarget =
        synced.find((item) => item.preset.id === entry.preset.id) ?? entry;
      setSelectedId(latestTarget.preset.id);
      onLoadFlame(latestTarget.preset);
    },
    [onLoadFlame, syncActiveEditsToEntry]
  );

  const handleRequestGenerateBatch = useCallback(() => {
    const synced = syncActiveEditsToEntry();
    const unsavedUnlocked = synced.filter((entry) => !entry.locked && entry.unsaved);
    if (unsavedUnlocked.length === 0) {
      generateBatch(generationMode, batchOptions);
      return;
    }
    setPendingSaveItems(
      unsavedUnlocked.map((entry) => ({
        id: entry.preset.id,
        preset: clonePreset(entry.preset),
        thumbnail: entry.thumbnail,
        name: entry.preset.name,
        selected: true,
      }))
    );
  }, [batchOptions, generateBatch, generationMode, syncActiveEditsToEntry]);

  const handleConfirmSaveAndGenerate = useCallback(() => {
    if (!pendingSaveItems) return;
    const toSave = pendingSaveItems.filter((item) => item.selected);
    if (toSave.length > 0) {
      const ok = onSaveFlames(
        toSave.map((item) => ({
          preset: item.preset,
          name: item.name,
          thumbnail: item.thumbnail,
        }))
      );
      if (!ok) return;
    }
    setPendingSaveItems(null);
    generateBatch(generationMode, batchOptions);
  }, [batchOptions, generateBatch, generationMode, onSaveFlames, pendingSaveItems]);

  const handleDiscardAndGenerate = useCallback(() => {
    setPendingSaveItems(null);
    generateBatch(generationMode, batchOptions);
  }, [batchOptions, generateBatch, generationMode]);

  useEffect(() => {
    if (!savedOriginSignal) return;
    if (
      !entriesRef.current.some(
        (item) => item.preset.id === savedOriginSignal.sourceId && item.unsaved
      )
    ) {
      return;
    }
    setEntries((prev) => {
      if (!prev.some((item) => item.preset.id === savedOriginSignal.sourceId && item.unsaved)) {
        return prev;
      }
      const updated = prev.map((item) =>
        item.preset.id === savedOriginSignal.sourceId
          ? { ...item, unsaved: false }
          : item
      );
      entriesRef.current = updated;
      return updated;
    });
  }, [savedOriginSignal]);

  const activeEntryExists = entries.some((entry) => entry.preset.id === activeFlameId);

  useEffect(() => {
    if (!activeEntryExists || !hasUnsavedChanges) {
      return;
    }

    const existing = entriesRef.current.find((item) => item.preset.id === activeFlameId);
    if (!existing || existing.unsaved) {
      return;
    }

    setEntries((prev) => {
      const target = prev.find((item) => item.preset.id === activeFlameId);
      if (!target || target.unsaved) return prev;
      const updated = prev.map((item) =>
        item.preset.id === activeFlameId ? { ...item, unsaved: true } : item
      );
      entriesRef.current = updated;
      return updated;
    });
  }, [activeEntryExists, activeFlameId, hasUnsavedChanges]);

  useEffect(() => {
    if (!activeEntryExists || !hasUnsavedChanges) {
      return;
    }

    const snapshotFlame = clonePreset(activeFlame);
    const timer = window.setTimeout(() => {
      const url = renderPreviewDataUrl(snapshotFlame);
      setEntries((prev) => {
        const updated = prev.map((item) =>
          item.preset.id === activeFlameId
            ? {
                ...item,
                preset: snapshotFlame,
                thumbnail: url ?? item.thumbnail,
                unsaved: true,
              }
            : item
        );
        entriesRef.current = updated;
        return updated;
      });
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeEntryExists, activeFlame, activeFlameId, hasUnsavedChanges, renderPreviewDataUrl]);

  useEffect(() => {
    if (!pendingSaveItems) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingSaveItems(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingSaveItems]);

  useEffect(() => {
    const handleScriptsUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<readonly SavedScript[] | undefined>;
      const next = Array.isArray(customEvent.detail)
        ? [...customEvent.detail]
        : loadSavedScripts();
      loadedScriptsRef.current = next;
      setLoadedScripts(next);
    };

    const handleStorage = () => {
      const next = loadSavedScripts();
      loadedScriptsRef.current = next;
      setLoadedScripts(next);
    };

    window.addEventListener(SAVED_SCRIPTS_UPDATED_EVENT, handleScriptsUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SAVED_SCRIPTS_UPDATED_EVENT, handleScriptsUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    return () => {
      livePreviewRef.current = null;
    };
  }, []);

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
          role="switch"
          aria-checked={mixLoadedScripts && loadedScripts.length > 0}
          disabled={loadedScripts.length === 0}
          title={
            loadedScripts.length === 0
              ? 'No loaded scripts — import scripts in the Scripts browser first'
              : `Randomly apply loaded scripts (${loadedScripts.length} available) to some flames when generating`
          }
          onClick={() => setMixLoadedScripts((prev) => !prev)}
          className={`w-full h-6 px-2 inline-flex items-center justify-between gap-1.5 text-[10px] font-medium rounded border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            mixLoadedScripts && loadedScripts.length > 0
              ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
              : 'bg-[#141821] border-[#252c3b] text-slate-400 hover:text-slate-200 hover:border-[#343e52]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <ScrollText className="w-3 h-3 shrink-0" />
            <span className="truncate">Loaded Scripts</span>
          </span>
          <span className="font-mono text-[9px] tabular-nums opacity-80 shrink-0">
            {loadedScripts.length > 0
              ? `${mixLoadedScripts ? 'ON · ' : ''}${loadedScripts.length}`
              : '0'}
          </span>
        </button>

        <button
          type="button"
          disabled={unlockedCount === 0}
          onClick={handleRequestGenerateBatch}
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
          const isUnsaved = entry.unsaved || (isLoaded && hasUnsavedChanges);
          const isFocused = entry.preset.id === selectedId;
          const canGenerateMore =
            unlockedCount > (entry.locked ? 0 : 1);
          const displayThumbnail = entry.thumbnail;

          return (
            <div
              key={entry.preset.id}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedId(entry.preset.id)}
              onDoubleClick={() => handleLoadEntry(entry)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleLoadEntry(entry);
                }
              }}
              title={
                isUnsaved
                  ? `"${entry.preset.name}" (unsaved edits)`
                  : `Double-click to load "${entry.preset.name}"`
              }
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
              {displayThumbnail ? (
                <img
                  src={displayThumbnail}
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
                {isUnsaved && (
                  <span
                    title="Unsaved changes"
                    aria-label="Unsaved changes"
                    className="inline-flex items-center justify-center w-4 h-4 rounded bg-[#090b0f]/90 border border-red-500/75 text-red-500 shadow-sm"
                  >
                    <AlertCircle className="w-2.5 h-2.5" />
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

      {pendingSaveItems && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingSaveItems(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-strip-flames-title"
            className="w-full max-w-md bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
          >
            <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-amber-400 shrink-0" />
                <h2
                  id="save-strip-flames-title"
                  className="text-sm font-semibold text-slate-100"
                >
                  Save Edited Flames Before Generating?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPendingSaveItems(null)}
                aria-label="Cancel generating new flames"
                className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto studio-scroll">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs leading-relaxed text-slate-300">
                  {pendingSaveItems.length === 1
                    ? '1 edited flame will be replaced. Save it to your library before generating?'
                    : `${pendingSaveItems.length} edited flames will be replaced. Select which ones to save before generating:`}
                </p>
                {pendingSaveItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = pendingSaveItems.every((i) => i.selected);
                      setPendingSaveItems((prev) =>
                        prev
                          ? prev.map((i) => ({ ...i, selected: !allSelected }))
                          : null
                      );
                    }}
                    className="text-[11px] font-medium text-amber-400 hover:text-amber-300 whitespace-nowrap cursor-pointer shrink-0"
                  >
                    {pendingSaveItems.every((i) => i.selected)
                      ? 'Deselect All'
                      : 'Select All'}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {pendingSaveItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 p-2 rounded bg-[#141821] border border-[#252c3b]"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.selected}
                      aria-label={`Select ${item.name} to save`}
                      onClick={() =>
                        setPendingSaveItems((prev) =>
                          prev
                            ? prev.map((p) =>
                                p.id === item.id
                                  ? { ...p, selected: !p.selected }
                                  : p
                              )
                            : null
                        )
                      }
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        item.selected
                          ? 'bg-amber-500 border-amber-400 text-[#090b0f]'
                          : 'bg-[#0d1016] border-[#333c4f] text-transparent hover:border-slate-400'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>

                    <div className="w-14 aspect-[3/2] rounded overflow-hidden bg-[#07080b] border border-[#232a38] shrink-0">
                      {item.thumbnail && (
                        <img
                          src={item.thumbnail}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>

                    <input
                      type="text"
                      maxLength={64}
                      value={item.name}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        setPendingSaveItems((prev) =>
                          prev
                            ? prev.map((p) =>
                                p.id === item.id ? { ...p, name: nextName } : p
                              )
                            : null
                        );
                      }}
                      aria-label={`Flame name for ${item.preset.name}`}
                      placeholder="Flame name..."
                      className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-[#0d1016] border border-[#252c3b] focus:border-amber-500/60 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#0d1016] border-t border-[#222834] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingSaveItems(null)}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDiscardAndGenerate}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 border border-[#262d3d] hover:border-rose-800/70 transition-colors cursor-pointer"
                >
                  Don&apos;t Save
                </button>
              </div>

              <button
                type="button"
                disabled={!pendingSaveItems.some((i) => i.selected)}
                onClick={handleConfirmSaveAndGenerate}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-[#090b0f] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Save &amp; Generate
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
