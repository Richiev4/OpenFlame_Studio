import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FolderPlus,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Pin,
  Plus,
  Save,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  applyColorsToStops,
  buildGradientCSS,
  clamp01,
  cloneGradientStops,
  findMatchingGradientPresetId,
  generateRandomGradient,
  GRADIENT_PRESETS,
  gradientStopsMatch,
  interleaveGradientColor,
  isHardGradient,
  MAX_GRADIENT_STOPS,
  MIN_GRADIENT_STOPS,
  normalizeGradientStops,
  randomizeGradientColors,
  resampleGradientStops,
  reverseGradientColors,
  reverseGradientStops,
  rotateGradientStops,
  sampleGradientHexAt,
  setGradientHardMode,
} from '../engine/gradient';
import { importGradientFiles } from '../engine/gradientImport';
import {
  loadGradientCategoryNotes,
  loadSavedGradients,
  persistGradientCategoryNotes,
  persistSavedGradients,
} from '../engine/storage';
import type {
  GradientCategoryNotes,
  GradientStop,
  SavedGradient,
} from '../types/flame';
import {
  GradientBrowserModal,
  type MapImportFeedback,
} from './GradientBrowserModal';

interface GradientEditorProps {
  stops: readonly GradientStop[];
  onChange: (stops: GradientStop[]) => void;
}

export const GradientEditor: React.FC<GradientEditorProps> = ({ stops, onChange }) => {
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [keepPoints, setKeepPoints] = useState<boolean>(false);
  const [stopCountDraft, setStopCountDraft] = useState<string | null>(null);
  const [interleaveColor, setInterleaveColor] = useState<string>('#000000');
  const [savedGradients, setSavedGradients] = useState<SavedGradient[]>(() =>
    loadSavedGradients()
  );
  const [categoryNotes, setCategoryNotes] = useState<GradientCategoryNotes>(() =>
    loadGradientCategoryNotes()
  );
  const [isSaveFormOpen, setIsSaveFormOpen] = useState<boolean>(false);
  const [saveNameDraft, setSaveNameDraft] = useState<string>('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [isBrowserOpen, setIsBrowserOpen] = useState<boolean>(false);
  const [browserInitialCategory, setBrowserInitialCategory] = useState<string | null>(null);
  const [rotateOffset, setRotateOffset] = useState<number>(0);
  const compactBarRef = useRef<HTMLDivElement | null>(null);
  const expandedBarRef = useRef<HTMLDivElement | null>(null);
  const mapFileInputRef = useRef<HTMLInputElement | null>(null);
  const mapFolderInputRef = useRef<HTMLInputElement | null>(null);
  const resampleSourceRef = useRef<readonly GradientStop[] | null>(null);
  const rotateSourceRef = useRef<{ stops: GradientStop[]; selectedIndex: number } | null>(null);
  const lastRotatedStopsRef = useRef<GradientStop[] | null>(null);
  const cancelStopCountDraftRef = useRef<boolean>(false);

  const safeSelectedIndex =
    stops.length === 0 ? -1 : Math.max(0, Math.min(stops.length - 1, selectedIndex));
  const selectedStop = safeSelectedIndex >= 0 ? stops[safeSelectedIndex] : null;

  useEffect(() => {
    const input = mapFolderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
  }, []);

  useEffect(() => {
    if (!isExpanded || isBrowserOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSaveFormOpen) {
          setIsSaveFormOpen(false);
          setSaveError(null);
          return;
        }
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExpanded, isSaveFormOpen, isBrowserOpen]);

  const gradientCSS = useMemo(() => buildGradientCSS(stops), [stops]);
  const matchedPresetId = useMemo(() => findMatchingGradientPresetId(stops), [stops]);
  const matchedSavedGradient = useMemo(
    () =>
      matchedPresetId !== null
        ? null
        : savedGradients.find((saved) => gradientStopsMatch(stops, saved.stops)) ?? null,
    [matchedPresetId, savedGradients, stops]
  );
  const selectedPaletteValue = matchedPresetId
    ? `preset:${matchedPresetId}`
    : matchedSavedGradient
      ? `saved:${matchedSavedGradient.id}`
      : '';
  const isHardMode = useMemo(() => isHardGradient(stops), [stops]);

  const clearResampleSource = () => {
    resampleSourceRef.current = null;
  };

  const clearRotateSource = () => {
    rotateSourceRef.current = null;
    lastRotatedStopsRef.current = null;
    setRotateOffset(0);
  };

  useEffect(() => {
    if (
      lastRotatedStopsRef.current !== null &&
      !gradientStopsMatch(stops, lastRotatedStopsRef.current)
    ) {
      rotateSourceRef.current = null;
      lastRotatedStopsRef.current = null;
      setRotateOffset(0);
    }
  }, [stops]);

  const getActiveBar = (expandedMode: boolean): HTMLDivElement | null =>
    expandedMode ? expandedBarRef.current : compactBarRef.current;

  const computePositionFromClientX = (clientX: number, expandedMode: boolean): number => {
    const bar = getActiveBar(expandedMode);
    if (!bar) return 0.5;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0.5;
    return Number(clamp01((clientX - rect.left) / rect.width).toFixed(4));
  };

  const findNearestStopIndex = (position: number): number => {
    if (stops.length === 0) return -1;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < stops.length; i++) {
      const dist = Math.abs(stops[i].position - position);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handleBarPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    expandedMode: boolean
  ) => {
    if (e.button !== 0) return;
    clearResampleSource();
    clearRotateSource();
    const position = computePositionFromClientX(e.clientX, expandedMode);

    if (stops.length >= MAX_GRADIENT_STOPS) {
      const nearest = findNearestStopIndex(position);
      if (nearest >= 0) setSelectedIndex(nearest);
      return;
    }

    const sampledColor = sampleGradientHexAt(stops, position);
    const newStop: GradientStop = isHardMode
      ? { position, color: sampledColor, hard: true }
      : { position, color: sampledColor };
    const nextStops = normalizeGradientStops([...stops, newStop]);
    const insertedIndex = nextStops.findIndex(
      (s) => Math.abs(s.position - position) < 1e-4 && s.color === sampledColor
    );
    setSelectedIndex(insertedIndex >= 0 ? insertedIndex : nextStops.length - 1);
    onChange(nextStops);
  };

  const handleRemoveStop = (index: number) => {
    if (stops.length <= MIN_GRADIENT_STOPS) return;
    clearResampleSource();
    clearRotateSource();
    const nextStops = stops.filter((_, i) => i !== index);
    onChange(normalizeGradientStops(nextStops));
    setSelectedIndex((curr) => {
      if (curr > index) return curr - 1;
      return Math.max(0, Math.min(nextStops.length - 1, curr));
    });
  };

  const handleStopPointerDown = (
    index: number,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    clearResampleSource();
    clearRotateSource();
    setSelectedIndex(index);
    setDraggingIndex(index);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStopPointerMove = (
    index: number,
    e: React.PointerEvent<HTMLButtonElement>,
    expandedMode: boolean
  ) => {
    if (draggingIndex !== index) return;
    e.stopPropagation();
    const nextPos = computePositionFromClientX(e.clientX, expandedMode);
    const updated = stops.map((stop, i) =>
      i === index ? { ...stop, position: nextPos } : stop
    );
    onChange(updated);
  };

  const handleStopPointerUp = (
    index: number,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (draggingIndex !== index) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingIndex(null);

    const movedStop = stops[index];
    if (!movedStop) return;
    const tagged = stops.map((s, i) => ({ stop: s, isTarget: i === index }));
    tagged.sort((a, b) => a.stop.position - b.stop.position);
    const nextSelected = tagged.findIndex((entry) => entry.isTarget);
    if (nextSelected >= 0) {
      setSelectedIndex(nextSelected);
    }
    onChange(tagged.map((entry) => entry.stop));
  };

  const handleStopKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleRemoveStop(index);
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      clearResampleSource();
      clearRotateSource();
      const delta = (e.shiftKey ? 0.05 : 0.01) * (e.key === 'ArrowRight' ? 1 : -1);
      const nextPos = Number(clamp01(stops[index].position + delta).toFixed(4));
      const tagged = stops.map((s, i) => ({
        stop: i === index ? { ...s, position: nextPos } : s,
        isTarget: i === index,
      }));
      tagged.sort((a, b) => a.stop.position - b.stop.position);
      const nextSelected = tagged.findIndex((entry) => entry.isTarget);
      if (nextSelected >= 0) {
        setSelectedIndex(nextSelected);
      }
      onChange(tagged.map((entry) => entry.stop));
    }
  };

  const handleUpdateSelectedColor = (color: string) => {
    if (safeSelectedIndex < 0) return;
    clearResampleSource();
    clearRotateSource();
    onChange(
      stops.map((stop, i) => (i === safeSelectedIndex ? { ...stop, color } : stop))
    );
  };

  const handleUpdateSelectedPosition = (nextPos: number) => {
    if (safeSelectedIndex < 0) return;
    clearResampleSource();
    clearRotateSource();
    const clamped = Number(clamp01(nextPos).toFixed(4));
    const tagged = stops.map((s, i) => ({
      stop: i === safeSelectedIndex ? { ...s, position: clamped } : s,
      isTarget: i === safeSelectedIndex,
    }));
    tagged.sort((a, b) => a.stop.position - b.stop.position);
    const nextSelected = tagged.findIndex((entry) => entry.isTarget);
    if (nextSelected >= 0) {
      setSelectedIndex(nextSelected);
    }
    onChange(tagged.map((entry) => entry.stop));
  };

  const handleStopCountSliderStart = () => {
    clearRotateSource();
    if (!resampleSourceRef.current) {
      resampleSourceRef.current = cloneGradientStops(stops);
    }
  };

  const handleStopCountChange = (rawCount: number) => {
    clearRotateSource();
    const clamped = Math.max(
      MIN_GRADIENT_STOPS,
      Math.min(MAX_GRADIENT_STOPS, Math.round(rawCount))
    );
    const source = resampleSourceRef.current ?? stops;
    const prevRatio =
      stops.length > 1 && safeSelectedIndex >= 0
        ? safeSelectedIndex / (stops.length - 1)
        : 0;
    const nextStops = resampleGradientStops(source, clamped);
    setSelectedIndex(Math.round(prevRatio * (nextStops.length - 1)));
    onChange(nextStops);
  };

  const handleStopCountSliderEnd = () => {
    clearResampleSource();
  };

  const commitStopCountDraft = () => {
    if (cancelStopCountDraftRef.current) {
      cancelStopCountDraftRef.current = false;
      setStopCountDraft(null);
      return;
    }
    if (stopCountDraft === null) return;
    const parsed = Number.parseInt(stopCountDraft, 10);
    setStopCountDraft(null);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const clamped = Math.max(MIN_GRADIENT_STOPS, Math.min(MAX_GRADIENT_STOPS, parsed));
    if (clamped !== stops.length) {
      clearResampleSource();
      handleStopCountChange(clamped);
    }
  };

  const handleSelectPalette = (value: string) => {
    setImportError(null);
    setImportNotice(null);
    if (value.startsWith('preset:')) {
      const presetId = value.slice('preset:'.length);
      const preset = GRADIENT_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      clearResampleSource();
      clearRotateSource();
      const incoming = cloneGradientStops(preset.stops);
      if (keepPoints) {
        onChange(applyColorsToStops(stops, incoming));
      } else {
        setSelectedIndex(0);
        onChange(isHardMode ? setGradientHardMode(incoming, true) : incoming);
      }
      return;
    }

    if (value.startsWith('saved:')) {
      const savedId = value.slice('saved:'.length);
      const saved = savedGradients.find((g) => g.id === savedId);
      if (!saved) return;
      clearResampleSource();
      clearRotateSource();
      const incoming = cloneGradientStops(saved.stops);
      if (keepPoints) {
        onChange(applyColorsToStops(stops, incoming));
      } else {
        setSelectedIndex(0);
        onChange(incoming);
      }
    }
  };

  const handleOpenMapPicker = () => {
    setImportError(null);
    setImportNotice(null);
    mapFileInputRef.current?.click();
  };

  const handleOpenMapFolderPicker = () => {
    setImportError(null);
    setImportNotice(null);
    mapFolderInputRef.current?.click();
  };

  const handleImportMapFiles = async (
    rawFiles: FileList | File[],
    fromFolder: boolean
  ): Promise<MapImportFeedback | null> => {
    const batch = await importGradientFiles(rawFiles, fromFolder);
    const { gradients: imported, notesByCategory, categories, skippedCount, hadZip } = batch;

    const importedKeys = new Set(
      imported.map((g) => `${(g.category ?? '').toLowerCase()}::${g.name.toLowerCase()}`)
    );
    const remainingExisting = savedGradients.filter(
      (g) => !importedKeys.has(`${(g.category ?? '').toLowerCase()}::${g.name.toLowerCase()}`)
    );
    const nextList = [...imported, ...remainingExisting];

    const persistResult = persistSavedGradients(nextList);
    setSavedGradients(nextList);

    let noteCount = 0;
    let noteWarning: string | undefined;
    const noteEntries = Object.entries(notesByCategory);
    if (noteEntries.length > 0) {
      const nextNotes: GradientCategoryNotes = { ...categoryNotes };
      for (const [cat, incomingNotes] of noteEntries) {
        const existing = nextNotes[cat] ?? [];
        const incomingNames = new Set(incomingNotes.map((n) => n.filename.toLowerCase()));
        const kept = existing.filter((n) => !incomingNames.has(n.filename.toLowerCase()));
        nextNotes[cat] = [...kept, ...incomingNotes];
        noteCount += incomingNotes.length;
      }
      setCategoryNotes(nextNotes);
      const notePersist = persistGradientCategoryNotes(nextNotes);
      if (!notePersist.ok) {
        noteWarning = notePersist.error;
      }
    }

    clearResampleSource();
    clearRotateSource();
    const incoming = cloneGradientStops(imported[0].stops);
    if (keepPoints) {
      onChange(applyColorsToStops(stops, incoming));
    } else {
      setSelectedIndex(0);
      onChange(incoming);
    }

    return {
      addedCount: imported.length,
      skippedCount,
      categories,
      noteCount,
      hadZip,
      warning: persistResult.ok ? noteWarning : persistResult.error,
    };
  };

  const handleToolbarMapInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    fromFolder: boolean
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    try {
      const feedback = await handleImportMapFiles(files, fromFolder);
      if (!feedback) return;

      const catLabel =
        feedback.categories.length === 1
          ? ` to "${feedback.categories[0]}"`
          : feedback.categories.length > 1
            ? ` across ${feedback.categories.length} folder categories`
            : '';
      const noteLabel =
        feedback.noteCount > 0
          ? ` + ${feedback.noteCount} .txt ${feedback.noteCount === 1 ? 'note' : 'notes'}`
          : '';
      const skippedLabel =
        feedback.skippedCount > 0 ? ` (${feedback.skippedCount} skipped)` : '';
      const summary = `Added ${feedback.addedCount} ${
        feedback.addedCount === 1 ? 'gradient' : 'gradients'
      }${catLabel}${noteLabel}${skippedLabel}.`;

      setImportError(feedback.warning ?? null);
      setImportNotice(summary);

      if (fromFolder || feedback.hadZip || feedback.addedCount > 1) {
        setBrowserInitialCategory(feedback.categories[0] ?? null);
        setIsBrowserOpen(true);
      }
    } catch (err) {
      setImportNotice(null);
      setImportError(
        err instanceof Error ? err.message : 'Unable to parse gradient file.'
      );
    }
  };

  const handleRandomize = () => {
    setImportError(null);
    setImportNotice(null);
    clearResampleSource();
    clearRotateSource();
    if (keepPoints) {
      onChange(randomizeGradientColors(stops));
      return;
    }
    const next = generateRandomGradient(stops.length, isHardMode);
    setSelectedIndex(0);
    onChange(next);
  };

  const handleToggleHardMode = () => {
    clearResampleSource();
    clearRotateSource();
    onChange(setGradientHardMode(stops, !isHardMode));
  };

  const handleReverse = () => {
    clearResampleSource();
    clearRotateSource();
    if (keepPoints) {
      onChange(reverseGradientColors(stops));
      return;
    }
    const next = reverseGradientStops(stops);
    setSelectedIndex(0);
    onChange(next);
  };

  const captureRotateSourceIfNeeded = () => {
    if (!rotateSourceRef.current) {
      rotateSourceRef.current = {
        stops: cloneGradientStops(stops),
        selectedIndex: safeSelectedIndex,
      };
    }
  };

  const handleRotateChange = (rawOffset: number) => {
    if (stops.length < 2) return;
    clearResampleSource();
    captureRotateSourceIfNeeded();
    const source = rotateSourceRef.current;
    if (!source) return;
    const maxSteps = Math.max(1, Math.floor(source.stops.length / 2));
    const offset = Math.max(-maxSteps, Math.min(maxSteps, Math.round(rawOffset)));
    const next = rotateGradientStops(source.stops, offset);
    lastRotatedStopsRef.current = next;
    setRotateOffset(offset);
    if (source.selectedIndex >= 0 && next.length > 0) {
      setSelectedIndex(
        (((source.selectedIndex + offset) % next.length) + next.length) % next.length
      );
    }
    onChange(next);
  };

  const handleResetRotate = () => {
    if (rotateOffset === 0) return;
    handleRotateChange(0);
  };

  const handleInterleaveColor = () => {
    if (stops.length < 2 || stops.length >= MAX_GRADIENT_STOPS) return;
    clearResampleSource();
    clearRotateSource();
    const next = interleaveGradientColor(stops, interleaveColor);
    setSelectedIndex((curr) => Math.max(0, Math.min(next.length - 1, curr * 2)));
    onChange(next);
  };

  const handleOpenSaveForm = () => {
    if (isSaveFormOpen) {
      setIsSaveFormOpen(false);
      setSaveError(null);
      return;
    }
    setSaveError(null);
    setSaveNameDraft(`Gradient ${savedGradients.length + 1}`);
    setIsSaveFormOpen(true);
  };

  const handleConfirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = (saveNameDraft.trim() || `Gradient ${savedGradients.length + 1}`).slice(
      0,
      48
    );
    const entry: SavedGradient = {
      id: `grad-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      stops: normalizeGradientStops(cloneGradientStops(stops)),
      savedAt: Date.now(),
    };
    const nextList = [entry, ...savedGradients];
    const result = persistSavedGradients(nextList);
    if (!result.ok) {
      setSaveError(result.error ?? 'Unable to save gradient.');
      return;
    }
    setSavedGradients(nextList);
    setSaveError(null);
    setIsSaveFormOpen(false);
  };

  const handleDeleteSavedGradient = (id: string) => {
    const nextList = savedGradients.filter((g) => g.id !== id);
    const result = persistSavedGradients(nextList);
    if (!result.ok) {
      setSaveError(result.error ?? 'Unable to update saved gradients.');
    }
    setSavedGradients(nextList);
  };

  const handleDeleteCategory = (category: string) => {
    const nextList = savedGradients.filter((g) => g.category !== category);
    const result = persistSavedGradients(nextList);
    if (!result.ok) {
      setImportError(result.error ?? 'Unable to update saved gradients.');
    }
    setSavedGradients(nextList);

    if (categoryNotes[category]) {
      const nextNotes = { ...categoryNotes };
      delete nextNotes[category];
      setCategoryNotes(nextNotes);
      persistGradientCategoryNotes(nextNotes);
    }
  };

  const handleStepSelected = (delta: -1 | 1) => {
    if (stops.length === 0) return;
    setSelectedIndex((curr) => {
      const base = Math.max(0, Math.min(stops.length - 1, curr));
      return Math.max(0, Math.min(stops.length - 1, base + delta));
    });
  };

  const renderGradientBar = (expandedMode: boolean) => {
    const denseThreshold = expandedMode ? 72 : 18;
    const ultraDenseThreshold = expandedMode ? 150 : 40;
    const isDense = stops.length > denseThreshold;
    const isUltraDense = stops.length > ultraDenseThreshold;

    return (
      <div className={expandedMode ? 'pt-1 pb-5' : 'pt-1 pb-3'}>
        <div
          ref={expandedMode ? expandedBarRef : compactBarRef}
          onPointerDown={(e) => handleBarPointerDown(e, expandedMode)}
          className={`relative w-full rounded border border-[#2d3648] cursor-crosshair select-none ${
            expandedMode ? 'h-14' : 'h-7'
          }`}
          style={{ background: gradientCSS }}
          title={
            stops.length >= MAX_GRADIENT_STOPS
              ? 'Click bar to select nearest stop (max 256 stops)'
              : 'Click anywhere to add a color stop'
          }
        >
          {stops.map((stop, index) => {
            const isSelected = index === safeSelectedIndex;
            const isDragging = index === draggingIndex;
            const showCompactTick = isDense && !isSelected;

            return (
              <button
                key={index}
                type="button"
                aria-label={`Color stop ${index + 1} at ${Math.round(stop.position * 100)}%`}
                onPointerDown={(e) => handleStopPointerDown(index, e)}
                onPointerMove={(e) => handleStopPointerMove(index, e, expandedMode)}
                onPointerUp={(e) => handleStopPointerUp(index, e)}
                onPointerCancel={(e) => handleStopPointerUp(index, e)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  handleRemoveStop(index);
                }}
                onKeyDown={(e) => handleStopKeyDown(index, e)}
                style={{ left: `${stop.position * 100}%` }}
                className={`absolute -translate-x-1/2 flex flex-col items-center justify-end focus:outline-none cursor-ew-resize ${
                  expandedMode ? '-bottom-3.5' : '-bottom-2.5'
                } ${
                  isSelected
                    ? 'z-30 w-3.5 h-4'
                    : showCompactTick
                      ? isUltraDense
                        ? 'z-10 w-1 h-3'
                        : 'z-10 w-1.5 h-3.5'
                      : 'z-10 w-3.5 h-4'
                }`}
              >
                {showCompactTick ? (
                  <span
                    className={`rounded-[1px] border border-slate-900/80 hover:border-white transition-colors ${
                      isUltraDense ? 'w-[2px] h-2.5' : 'w-1.5 h-3'
                    }`}
                    style={{ backgroundColor: stop.color }}
                  />
                ) : (
                  <>
                    <span
                      className={`w-0 h-0 border-l-[4px] border-r-[4px] border-b-[4px] border-l-transparent border-r-transparent ${
                        isSelected ? 'border-b-amber-400' : 'border-b-slate-300'
                      }`}
                    />
                    <span
                      className={`w-3.5 h-3 rounded-[2px] border transition-transform ${
                        isSelected
                          ? 'border-amber-400 ring-1 ring-amber-400/60 scale-110'
                          : 'border-slate-200/80 hover:border-white'
                      } ${isDragging ? 'scale-115' : ''}`}
                      style={{ backgroundColor: stop.color }}
                    />
                  </>
                )}
              </button>
            );
          })}
        </div>

        {expandedMode && (
          <div className="mt-3.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 select-none">
            <span>0%</span>
            <span>25%</span>
            <span>50%</span>
            <span>75%</span>
            <span>100%</span>
          </div>
        )}
      </div>
    );
  };

  const renderStopsCountControl = (compact: boolean) => (
    <div className={compact ? 'space-y-1.5' : 'flex items-center gap-3 min-w-[230px]'}>
      <div className={`flex items-center justify-between gap-2 text-xs ${compact ? '' : 'shrink-0'}`}>
        <div className="flex items-center gap-2">
          <label
            htmlFor={compact ? 'gradient-stops-compact' : 'gradient-stops-expanded'}
            className="text-slate-300 font-medium"
          >
            Stops
          </label>
          {compact && (
            <div
              role="group"
              aria-label="Gradient blend mode"
              className="inline-flex rounded border border-[#2a3242] overflow-hidden bg-[#141821]"
            >
              <button
                type="button"
                onClick={() => isHardMode && handleToggleHardMode()}
                aria-pressed={!isHardMode}
                className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  !isHardMode
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Smooth
              </button>
              <button
                type="button"
                onClick={() => !isHardMode && handleToggleHardMode()}
                aria-pressed={isHardMode}
                className={`px-1.5 py-0.5 text-[10px] font-medium border-l border-[#2a3242] transition-colors cursor-pointer ${
                  isHardMode
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Hard
              </button>
            </div>
          )}
        </div>
        <input
          type="number"
          aria-label="Number of gradient stops"
          min={MIN_GRADIENT_STOPS}
          max={MAX_GRADIENT_STOPS}
          value={stopCountDraft ?? String(stops.length)}
          onFocus={() => {
            cancelStopCountDraftRef.current = false;
            setStopCountDraft(String(stops.length));
          }}
          onChange={(e) => setStopCountDraft(e.target.value)}
          onBlur={commitStopCountDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              cancelStopCountDraftRef.current = true;
              setStopCountDraft(null);
              e.currentTarget.blur();
            }
          }}
          className="w-12 px-1.5 py-0.5 text-right font-mono tabular-nums text-xs text-slate-200 bg-[#141821] border border-[#2a3242] focus:border-amber-500/60 focus:outline-none rounded"
        />
      </div>
      <input
        id={compact ? 'gradient-stops-compact' : 'gradient-stops-expanded'}
        type="range"
        min={MIN_GRADIENT_STOPS}
        max={MAX_GRADIENT_STOPS}
        step={1}
        value={Math.min(MAX_GRADIENT_STOPS, Math.max(MIN_GRADIENT_STOPS, stops.length))}
        onPointerDown={handleStopCountSliderStart}
        onPointerUp={handleStopCountSliderEnd}
        onPointerCancel={handleStopCountSliderEnd}
        onBlur={handleStopCountSliderEnd}
        onChange={(e) => handleStopCountChange(Number(e.target.value))}
        className={`studio-slider ${compact ? 'w-full' : 'flex-1 min-w-[140px]'}`}
      />
    </div>
  );

  const renderRotateControl = (compact: boolean) => {
    const activeCount = rotateSourceRef.current?.stops.length ?? stops.length;
    const maxSteps = Math.max(1, Math.floor(activeCount / 2));
    const clampedOffset = Math.max(-maxSteps, Math.min(maxSteps, rotateOffset));
    const rotateDegrees =
      activeCount > 1 ? Math.round((clampedOffset / activeCount) * 360) : 0;
    const formattedDegrees =
      rotateDegrees > 0 ? `+${rotateDegrees}°` : `${rotateDegrees}°`;

    return (
      <div
        className={
          compact
            ? 'flex items-center gap-2'
            : 'inline-flex items-center gap-2 px-2 py-1 rounded border border-[#2a3242] bg-[#1a1f2b]'
        }
      >
        <label
          htmlFor={compact ? 'gradient-rotate-compact' : 'gradient-rotate-expanded'}
          className="text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 select-none"
        >
          Rotate
        </label>
        <input
          id={compact ? 'gradient-rotate-compact' : 'gradient-rotate-expanded'}
          type="range"
          min={-maxSteps}
          max={maxSteps}
          step={1}
          disabled={stops.length < 2}
          value={clampedOffset}
          onPointerDown={captureRotateSourceIfNeeded}
          onDoubleClick={handleResetRotate}
          onChange={(e) => handleRotateChange(Number(e.target.value))}
          aria-label="Rotate gradient"
          title="Rotate gradient (double-click to reset to 0°)"
          className={`studio-slider ${compact ? 'flex-1 min-w-0' : 'w-28'}`}
        />
        <span className="font-mono tabular-nums text-[11px] text-slate-400 w-10 text-right shrink-0">
          {formattedDegrees}
        </span>
      </div>
    );
  };

  const renderSelectedStopInspector = (expandedMode: boolean) =>
    selectedStop && (
      <div
        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#141821] border border-[#252c3b] rounded ${
          expandedMode ? 'flex-wrap sm:flex-nowrap gap-4' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <label className="relative w-6 h-6 rounded-[3px] border border-white/20 overflow-hidden cursor-pointer shrink-0">
            <span
              className="block w-full h-full"
              style={{ backgroundColor: selectedStop.color }}
            />
            <input
              type="color"
              aria-label="Selected stop color"
              value={selectedStop.color}
              onChange={(e) => handleUpdateSelectedColor(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
            />
          </label>
          <span className="font-mono tabular-nums text-xs text-slate-200 uppercase">
            {selectedStop.color}
          </span>

          <div className="flex items-center gap-0.5 ml-1 pl-2 border-l border-[#252c3b]">
            <button
              type="button"
              disabled={safeSelectedIndex <= 0}
              onClick={() => handleStepSelected(-1)}
              title="Previous stop"
              aria-label="Previous stop"
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1f2634] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono tabular-nums text-[11px] text-slate-400 px-1">
              {safeSelectedIndex + 1}/{stops.length}
            </span>
            <button
              type="button"
              disabled={safeSelectedIndex >= stops.length - 1}
              onClick={() => handleStepSelected(1)}
              title="Next stop"
              aria-label="Next stop"
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1f2634] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {expandedMode && (
          <div className="flex items-center gap-2 flex-1 max-w-xs">
            <span className="text-[11px] text-slate-400 shrink-0">Position</span>
            <input
              type="range"
              aria-label="Selected stop position"
              min={0}
              max={1}
              step={0.001}
              value={selectedStop.position}
              onChange={(e) => handleUpdateSelectedPosition(parseFloat(e.target.value))}
              className="studio-slider flex-1"
            />
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono tabular-nums text-[11px] text-slate-400">
            {(selectedStop.position * 100).toFixed(expandedMode ? 1 : 0)}%
          </span>
          <button
            type="button"
            disabled={stops.length <= MIN_GRADIENT_STOPS}
            onClick={() => handleRemoveStop(safeSelectedIndex)}
            title={
              stops.length <= MIN_GRADIENT_STOPS
                ? 'Minimum 2 stops required'
                : 'Remove selected stop'
            }
            className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-950/50 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );

  const groupedSavedGradients = useMemo(() => {
    const uncategorized: SavedGradient[] = [];
    const byCategory = new Map<string, SavedGradient[]>();
    for (const grad of savedGradients) {
      if (!grad.category) {
        uncategorized.push(grad);
      } else {
        const list = byCategory.get(grad.category);
        if (list) list.push(grad);
        else byCategory.set(grad.category, [grad]);
      }
    }
    const categories = Array.from(byCategory.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], undefined, { sensitivity: 'base' })
    );
    return { uncategorized, categories };
  }, [savedGradients]);

  const renderPaletteSelect = (expandedMode: boolean) => (
    <select
      aria-label="Gradient preset"
      value={selectedPaletteValue}
      onChange={(e) => {
        if (e.target.value) {
          handleSelectPalette(e.target.value);
        }
      }}
      className={`${
        expandedMode ? 'w-44 py-1' : 'flex-1 min-w-0 py-1.5'
      } px-2 text-xs font-medium bg-[#141821] hover:bg-[#1a1f2b] text-slate-200 border border-[#2a3242] focus:border-amber-500/60 focus:outline-none rounded transition-colors cursor-pointer`}
    >
      {selectedPaletteValue === '' && <option value="">Custom Palette</option>}
      <optgroup label="Built-in Presets">
        {GRADIENT_PRESETS.map((preset) => (
          <option key={preset.id} value={`preset:${preset.id}`}>
            {preset.name}
          </option>
        ))}
      </optgroup>
      {groupedSavedGradients.uncategorized.length > 0 && (
        <optgroup label="Saved Gradients">
          {groupedSavedGradients.uncategorized.map((saved) => (
            <option key={saved.id} value={`saved:${saved.id}`}>
              {saved.name}
            </option>
          ))}
        </optgroup>
      )}
      {groupedSavedGradients.categories.map(([catName, items]) => (
        <optgroup key={catName} label={catName}>
          {items.map((saved) => (
            <option key={saved.id} value={`saved:${saved.id}`}>
              {saved.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );

  const renderKeepPointsToggle = (expandedMode: boolean) => (
    <button
      type="button"
      onClick={() => setKeepPoints((prev) => !prev)}
      aria-pressed={keepPoints}
      title="Keep current stop positions and only change colors when randomizing, reversing, or applying palettes"
      className={`inline-flex items-center gap-1 px-2 ${
        expandedMode ? 'py-1' : 'py-1'
      } text-xs font-medium border rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        keepPoints
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
          : 'bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border-[#2a3242]'
      }`}
    >
      <Pin className={`w-3 h-3 ${keepPoints ? 'text-amber-300' : 'text-slate-400'}`} />
      Keep Points
    </button>
  );

  const renderInterleaveControl = (expandedMode: boolean) => {
    const canInterleave = stops.length >= 2 && stops.length < MAX_GRADIENT_STOPS;
    return (
      <div className="inline-flex items-center rounded border border-[#2a3242] bg-[#141821] overflow-hidden shrink-0">
        <label
          className="relative w-6 h-full min-h-[26px] border-r border-[#2a3242] cursor-pointer shrink-0 flex items-center justify-center"
          title={`Color to insert between stops (${interleaveColor.toUpperCase()})`}
        >
          <span
            className="block w-3.5 h-3.5 rounded-[2px] border border-white/25"
            style={{ backgroundColor: interleaveColor }}
          />
          <input
            type="color"
            aria-label="Interleave color"
            value={interleaveColor}
            onChange={(e) => setInterleaveColor(e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
          />
        </label>
        <button
          type="button"
          disabled={!canInterleave}
          onClick={handleInterleaveColor}
          title={
            canInterleave
              ? `Insert ${interleaveColor.toUpperCase()} between every pair of existing stops`
              : 'Maximum 256 stops reached'
          }
          className={`inline-flex items-center gap-1 px-2 ${
            expandedMode ? 'py-1' : 'py-1'
          } text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap`}
        >
          <Plus className="w-3 h-3 text-amber-400" />
          {expandedMode ? 'Insert Between' : 'Between'}
        </button>
      </div>
    );
  };

  const renderSaveForm = () =>
    isSaveFormOpen && (
      <form
        onSubmit={handleConfirmSave}
        className="flex flex-col gap-1.5 p-2 rounded bg-[#141821] border border-amber-500/35"
      >
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={saveNameDraft}
            onChange={(e) => setSaveNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setIsSaveFormOpen(false);
                setSaveError(null);
              }
            }}
            placeholder="Gradient name..."
            maxLength={48}
            autoFocus
            aria-label="Gradient name"
            className="flex-1 min-w-0 px-2 py-1 text-xs bg-[#0d1017] text-slate-100 border border-[#2a3242] focus:border-amber-500/60 focus:outline-none rounded"
          />
          <button
            type="submit"
            title="Save gradient"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 rounded transition-colors cursor-pointer shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSaveFormOpen(false);
              setSaveError(null);
            }}
            title="Cancel"
            aria-label="Cancel saving gradient"
            className="p-1 text-slate-400 hover:text-slate-200 hover:bg-[#1f2634] rounded transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {saveError && <p className="text-[11px] text-rose-400">{saveError}</p>}
      </form>
    );

  const renderImportFeedback = () => (
    <>
      {importNotice && (
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-emerald-950/35 border border-emerald-500/35 text-[11px] text-emerald-300">
          <span className="min-w-0">{importNotice}</span>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            aria-label="Dismiss import notice"
            className="text-emerald-300/80 hover:text-emerald-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {importError && (
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-rose-950/40 border border-rose-500/35 text-[11px] text-rose-300">
          <span className="min-w-0">{importError}</span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            aria-label="Dismiss import error"
            className="text-rose-300/80 hover:text-rose-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );

  const expandedDock =
    isExpanded && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-label="Expanded full-width gradient editor"
            className="fixed inset-x-0 bottom-0 z-50 bg-[#0d1017]/95 backdrop-blur-md border-t border-[#2a3242] shadow-[0_-12px_40px_rgba(0,0,0,0.65)]"
          >
            <div className="w-full px-5 py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-400/90 mr-1">
                    Gradient Editor
                  </span>
                  {renderPaletteSelect(true)}

                  <button
                    type="button"
                    onClick={handleRandomize}
                    title="Randomize Gradient"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Shuffle className="w-3.5 h-3.5 text-amber-400" />
                    Random
                  </button>

                  {renderRotateControl(false)}

                  <button
                    type="button"
                    onClick={handleReverse}
                    title="Reverse Gradient"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Reverse
                  </button>

                  {renderInterleaveControl(true)}

                  <button
                    type="button"
                    onClick={() => {
                      setBrowserInitialCategory(null);
                      setIsBrowserOpen(true);
                    }}
                    title="Open Gradient Browser"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-amber-400" />
                    Browser ({GRADIENT_PRESETS.length + savedGradients.length})
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenMapPicker}
                    title="Add .map gradient file(s) or .zip gradient archives"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-amber-400" />
                    Add .map / .zip
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenMapFolderPicker}
                    title="Add a whole folder of .map gradients as a browser category"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                    Add Folder
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenSaveForm}
                    title="Save current gradient for future use"
                    className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border rounded transition-colors cursor-pointer whitespace-nowrap ${
                      isSaveFormOpen
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border-[#2a3242]'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5 text-amber-400" />
                    Save
                  </button>

                  <div
                    role="group"
                    aria-label="Gradient blend mode"
                    className="inline-flex rounded border border-[#2a3242] overflow-hidden bg-[#141821]"
                  >
                    <button
                      type="button"
                      onClick={() => isHardMode && handleToggleHardMode()}
                      aria-pressed={!isHardMode}
                      className={`px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        !isHardMode
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Smooth
                    </button>
                    <button
                      type="button"
                      onClick={() => !isHardMode && handleToggleHardMode()}
                      aria-pressed={isHardMode}
                      className={`px-2 py-1 text-xs font-medium border-l border-[#2a3242] transition-colors cursor-pointer ${
                        isHardMode
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Hard
                    </button>
                  </div>

                  {renderKeepPointsToggle(true)}
                </div>

                <div className="flex items-center gap-3 flex-1 justify-end min-w-[260px]">
                  {renderStopsCountControl(false)}

                  <button
                    type="button"
                    onClick={() => setIsExpanded(false)}
                    title="Collapse gradient editor (Esc)"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    Close
                  </button>
                </div>
              </div>

              {renderImportFeedback()}
              {renderSaveForm()}

              {renderGradientBar(true)}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[260px]">
                  {renderSelectedStopInspector(true)}
                </div>
                <p className="text-[11px] text-slate-500">
                  Click bar to add · Drag to move · Double-click or Del to remove · Esc to close
                </p>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-3">
      <input
        ref={mapFileInputRef}
        type="file"
        accept=".map,.zip,.txt,text/plain,application/zip,application/x-zip-compressed"
        multiple
        onChange={(e) => handleToolbarMapInputChange(e, false)}
        className="hidden"
        aria-label="Add .map or .zip gradient files"
      />
      <input
        ref={mapFolderInputRef}
        type="file"
        multiple
        onChange={(e) => handleToolbarMapInputChange(e, true)}
        className="hidden"
        aria-label="Add folder of .map gradients"
      />

      <div className="flex items-center gap-1.5">
        {renderPaletteSelect(false)}

        <button
          type="button"
          onClick={handleRandomize}
          title="Randomize Gradient"
          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Shuffle className="w-3.5 h-3.5 text-amber-400" />
          Random
        </button>

        <button
          type="button"
          onClick={handleOpenSaveForm}
          title="Save current gradient for future use"
          aria-label="Save current gradient"
          className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium border rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isSaveFormOpen
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
              : 'bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border-[#2a3242]'
          }`}
        >
          <Save className="w-3.5 h-3.5 text-amber-400" />
        </button>

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          title={isExpanded ? 'Collapse full-width editor' : 'Expand full-width gradient editor'}
          aria-label={isExpanded ? 'Collapse full-width editor' : 'Expand full-width gradient editor'}
          className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium border rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isExpanded
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
              : 'bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border-[#2a3242]'
          }`}
        >
          {isExpanded ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setBrowserInitialCategory(null);
            setIsBrowserOpen(true);
          }}
          title="Open Gradient Browser"
          className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">
            Browser ({GRADIENT_PRESETS.length + savedGradients.length})
          </span>
        </button>

        <button
          type="button"
          onClick={handleOpenMapPicker}
          title="Add .map gradient file(s) or .zip gradient archives"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-3.5 h-3.5 text-amber-400" />
          .map / .zip
        </button>

        <button
          type="button"
          onClick={handleOpenMapFolderPicker}
          title="Add whole folder of .map gradients as a category"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
          Folder
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={handleReverse}
          title="Reverse Gradient"
          aria-label="Reverse Gradient"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
          Reverse
        </button>

        <div className="flex items-center gap-1.5">
          {renderKeepPointsToggle(false)}
          {renderInterleaveControl(false)}
        </div>
      </div>

      {!isExpanded && renderImportFeedback()}
      {!isExpanded && renderSaveForm()}

      {renderRotateControl(true)}

      {renderStopsCountControl(true)}

      {renderGradientBar(false)}

      {renderSelectedStopInspector(false)}

      <p className="text-[11px] text-slate-500">
        Click bar to add · Drag to move · Double-click or Del to remove
      </p>

      {expandedDock}

      <GradientBrowserModal
        open={isBrowserOpen}
        currentStops={stops}
        savedGradients={savedGradients}
        categoryNotes={categoryNotes}
        initialCategory={browserInitialCategory}
        statusMessage={importNotice}
        errorMessage={importError}
        onClose={() => setIsBrowserOpen(false)}
        onSelectPreset={(presetId) => handleSelectPalette(`preset:${presetId}`)}
        onSelectSaved={(saved) => handleSelectPalette(`saved:${saved.id}`)}
        onDeleteSaved={handleDeleteSavedGradient}
        onDeleteCategory={handleDeleteCategory}
        onImportMapFiles={handleImportMapFiles}
      />
    </div>
  );
};

