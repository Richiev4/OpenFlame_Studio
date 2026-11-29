import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildGradientCSS,
  GRADIENT_PRESETS,
  gradientStopsMatch,
} from '../engine/gradient';
import type {
  GradientCategoryNotes,
  GradientStop,
  SavedGradient,
} from '../types/flame';

export interface MapImportFeedback {
  addedCount: number;
  skippedCount: number;
  categories: string[];
  noteCount: number;
  hadZip: boolean;
  warning?: string;
}

interface GradientBrowserModalProps {
  open: boolean;
  currentStops: readonly GradientStop[];
  savedGradients: readonly SavedGradient[];
  categoryNotes: GradientCategoryNotes;
  initialCategory?: string | null;
  statusMessage?: string | null;
  errorMessage?: string | null;
  onClose: () => void;
  onSelectPreset: (presetId: string) => void;
  onSelectSaved: (saved: SavedGradient) => void;
  onDeleteSaved: (id: string) => void;
  onDeleteCategory: (category: string) => void;
  onImportMapFiles: (files: FileList | File[], fromFolder: boolean) => Promise<MapImportFeedback | null>;
}

const CATEGORY_ALL = '__all__';
const CATEGORY_BUILTIN = '__builtin__';
const CATEGORY_SAVED = '__saved__';

export const GradientBrowserModal: React.FC<GradientBrowserModalProps> = ({
  open,
  currentStops,
  savedGradients,
  categoryNotes,
  initialCategory,
  statusMessage,
  errorMessage,
  onClose,
  onSelectPreset,
  onSelectSaved,
  onDeleteSaved,
  onDeleteCategory,
  onImportMapFiles,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>(CATEGORY_ALL);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [localFeedback, setLocalFeedback] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState<boolean>(false);
  const [activeNoteIndex, setActiveNoteIndex] = useState<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (initialCategory) {
      setSelectedCategory(`cat:${initialCategory}`);
    }
    setLocalFeedback(null);
    setLocalError(null);
  }, [open, initialCategory]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const folderCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const grad of savedGradients) {
      if (grad.category) {
        counts.set(grad.category, (counts.get(grad.category) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], undefined, { sensitivity: 'base' })
    );
  }, [savedGradients]);

  const uncategorizedSavedCount = useMemo(
    () => savedGradients.filter((g) => !g.category).length,
    [savedGradients]
  );

  // Reset note viewer tab when switching categories.
  useEffect(() => {
    setActiveNoteIndex(0);
    setIsDetailsExpanded(false);
  }, [selectedCategory]);

  // If the active folder category was deleted, fall back to All.
  useEffect(() => {
    if (!selectedCategory.startsWith('cat:')) return;
    const activeCat = selectedCategory.slice(4);
    const stillExists = folderCategories.some(([name]) => name === activeCat);
    if (!stillExists) {
      setSelectedCategory(CATEGORY_ALL);
    }
  }, [folderCategories, selectedCategory]);

  const browserItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    type BrowserItem =
      | { kind: 'preset'; id: string; name: string; category: string; stops: readonly GradientStop[] }
      | { kind: 'saved'; item: SavedGradient; category: string };

    const items: BrowserItem[] = [];

    if (selectedCategory === CATEGORY_ALL || selectedCategory === CATEGORY_BUILTIN) {
      for (const preset of GRADIENT_PRESETS) {
        items.push({
          kind: 'preset',
          id: preset.id,
          name: preset.name,
          category: 'Built-in',
          stops: preset.stops,
        });
      }
    }

    if (selectedCategory !== CATEGORY_BUILTIN) {
      for (const saved of savedGradients) {
        if (selectedCategory === CATEGORY_SAVED && saved.category) continue;
        if (
          selectedCategory.startsWith('cat:') &&
          saved.category !== selectedCategory.slice(4)
        ) {
          continue;
        }
        items.push({
          kind: 'saved',
          item: saved,
          category: saved.category ?? 'Saved',
        });
      }
    }

    if (!query) return items;

    return items.filter((entry) => {
      const name = entry.kind === 'preset' ? entry.name : entry.item.name;
      return (
        name.toLowerCase().includes(query) ||
        entry.category.toLowerCase().includes(query)
      );
    });
  }, [savedGradients, searchQuery, selectedCategory]);

  const handleFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    fromFolder: boolean
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setIsImporting(true);
    setLocalError(null);
    setLocalFeedback(null);
    try {
      const result = await onImportMapFiles(files, fromFolder);
      if (result) {
        if (result.categories.length === 1) {
          setSelectedCategory(`cat:${result.categories[0]}`);
        } else if (result.categories.length > 1) {
          setSelectedCategory(`cat:${result.categories[0]}`);
        }

        const catLabel =
          result.categories.length === 1
            ? ` to "${result.categories[0]}"`
            : result.categories.length > 1
              ? ` across ${result.categories.length} folder categories`
              : '';
        const noteLabel =
          result.noteCount > 0
            ? ` + ${result.noteCount} .txt ${result.noteCount === 1 ? 'note' : 'notes'}`
            : '';
        const skippedLabel =
          result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : '';
        setLocalFeedback(
          `Added ${result.addedCount} ${result.addedCount === 1 ? 'gradient' : 'gradients'}${catLabel}${noteLabel}${skippedLabel}.`
        );
        if (result.warning) {
          setLocalError(result.warning);
        }
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to import gradient files.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const activeFolderCategory = selectedCategory.startsWith('cat:')
    ? selectedCategory.slice(4)
    : null;
  const activeCategoryNotes = activeFolderCategory
    ? categoryNotes[activeFolderCategory] ?? []
    : [];
  const safeNoteIndex = Math.min(
    activeNoteIndex,
    Math.max(0, activeCategoryNotes.length - 1)
  );
  const currentNote = activeCategoryNotes[safeNoteIndex] ?? null;
  const displayError = localError || errorMessage;
  const displayFeedback = localFeedback || statusMessage;
  const totalCount = GRADIENT_PRESETS.length + savedGradients.length;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gradient-browser-title"
        className="w-full max-w-4xl h-[82vh] bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".map,.zip,.txt,text/plain,application/zip,application/x-zip-compressed"
          multiple
          onChange={(e) => handleFilesSelected(e, false)}
          className="hidden"
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          onChange={(e) => handleFilesSelected(e, true)}
          className="hidden"
        />

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#222834] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4 text-amber-400" />
            <h2
              id="gradient-browser-title"
              className="text-sm font-semibold text-slate-100"
            >
              Gradient Browser
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {totalCount}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              title="Add .map gradient file(s) or .zip gradient archives"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-200 border border-[#262d3d] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-amber-400" />
              Add .map / .zip
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/40 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
              Add Folder
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close gradient browser"
              className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & status bar */}
        <div className="px-5 py-2.5 bg-[#0d1016] border-b border-[#222834] space-y-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search gradients or categories..."
                aria-label="Search gradients"
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-[#141821] border border-[#252c3b] focus:border-amber-500/60 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {activeFolderCategory && (
              <button
                type="button"
                onClick={() => {
                  onDeleteCategory(activeFolderCategory);
                  setLocalFeedback(`Removed category "${activeFolderCategory}".`);
                }}
                title={`Delete all gradients in "${activeFolderCategory}"`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-rose-950/60 hover:border-rose-800/70 text-slate-300 hover:text-rose-200 border border-[#262d3d] transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                Remove Category
              </button>
            )}
          </div>

          {displayFeedback && (
            <div className="flex items-center justify-between gap-2 text-xs text-emerald-300">
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{displayFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setLocalFeedback(null)}
                className="text-emerald-300/70 hover:text-emerald-100 cursor-pointer"
                aria-label="Dismiss status"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {displayError && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-rose-950/45 border border-rose-500/35 text-xs text-rose-200">
              <span>{displayError}</span>
              <button
                type="button"
                onClick={() => setLocalError(null)}
                className="text-rose-300/80 hover:text-rose-100 cursor-pointer shrink-0"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Body: Categories sidebar + Swatch Grid */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          <aside className="sm:w-48 shrink-0 border-b sm:border-b-0 sm:border-r border-[#222834] bg-[#0b0e14] p-2.5 overflow-x-auto sm:overflow-y-auto studio-scroll">
            <div className="flex sm:flex-col gap-1">
              <button
                type="button"
                onClick={() => setSelectedCategory(CATEGORY_ALL)}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  selectedCategory === CATEGORY_ALL
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                    : 'text-slate-300 hover:bg-[#141821] border border-transparent'
                }`}
              >
                <span className="truncate">All Gradients</span>
                <span className="font-mono text-[10px] opacity-75">{totalCount}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategory(CATEGORY_BUILTIN)}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  selectedCategory === CATEGORY_BUILTIN
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                    : 'text-slate-300 hover:bg-[#141821] border border-transparent'
                }`}
              >
                <span className="truncate">Built-in</span>
                <span className="font-mono text-[10px] opacity-75">
                  {GRADIENT_PRESETS.length}
                </span>
              </button>

              {uncategorizedSavedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory(CATEGORY_SAVED)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                    selectedCategory === CATEGORY_SAVED
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                      : 'text-slate-300 hover:bg-[#141821] border border-transparent'
                  }`}
                >
                  <span className="truncate">Saved</span>
                  <span className="font-mono text-[10px] opacity-75">
                    {uncategorizedSavedCount}
                  </span>
                </button>
              )}

              {folderCategories.length > 0 && (
                <div className="hidden sm:block pt-2 pb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Folders
                </div>
              )}

              {folderCategories.map(([catName, count]) => {
                const key = `cat:${catName}`;
                const isSelected = selectedCategory === key;
                const notesForCat = categoryNotes[catName];
                const hasNotes = Boolean(notesForCat && notesForCat.length > 0);
                return (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => setSelectedCategory(key)}
                    title={
                      hasNotes
                        ? `${catName} (includes ${notesForCat.map((n) => n.filename).join(', ')})`
                        : catName
                    }
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                      isSelected
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                        : 'text-slate-300 hover:bg-[#141821] border border-transparent'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <FolderOpen className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="truncate">{catName}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      {hasNotes && (
                        <FileText
                          className="w-3 h-3 text-amber-400/80"
                          aria-label="Includes details text file"
                        />
                      )}
                      <span className="font-mono text-[10px] opacity-75">{count}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 space-y-3">
            {currentNote && (
              <div className="rounded-md border border-[#263044] bg-[#131823] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsDetailsExpanded((prev) => !prev)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#181f2e] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-xs font-medium text-slate-200 truncate">
                      {activeCategoryNotes.length === 1
                        ? currentNote.filename
                        : `Category Details (${activeCategoryNotes.length} text files)`}
                    </span>
                    {!isDetailsExpanded && (
                      <span className="hidden sm:inline text-[11px] text-slate-500 truncate">
                        — {currentNote.content.split('\n')[0]}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-300/90 shrink-0">
                    {isDetailsExpanded ? 'Hide Details' : 'View Details'}
                    {isDetailsExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </span>
                </button>

                {isDetailsExpanded && (
                  <div className="border-t border-[#222a3a] bg-[#0c0f16]">
                    {activeCategoryNotes.length > 1 && (
                      <div className="px-3 pt-2 flex flex-wrap items-center gap-1.5 border-b border-[#1d2433] pb-2">
                        {activeCategoryNotes.map((note, idx) => (
                          <button
                            key={note.filename}
                            type="button"
                            onClick={() => setActiveNoteIndex(idx)}
                            className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                              idx === safeNoteIndex
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                                : 'bg-[#141821] text-slate-400 hover:text-slate-200 border-[#242c3b]'
                            }`}
                          >
                            {note.filename}
                          </button>
                        ))}
                      </div>
                    )}
                    <pre className="p-3 max-h-56 overflow-y-auto studio-scroll text-[11px] leading-relaxed font-mono text-slate-300 whitespace-pre-wrap break-words">
                      {currentNote.content}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {browserItems.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-xs font-medium text-slate-300">
                  No gradients match this filter
                </p>
                <p className="text-[11px] text-slate-500">
                  Try clearing your search or use Add .map / .zip or Add Folder to import gradients.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {browserItems.map((entry) => {
                  if (entry.kind === 'preset') {
                    const isActive = gradientStopsMatch(currentStops, entry.stops);
                    return (
                      <button
                        key={`preset-${entry.id}`}
                        type="button"
                        onClick={() => onSelectPreset(entry.id)}
                        className={`text-left p-2 rounded-md border transition-colors cursor-pointer space-y-1.5 ${
                          isActive
                            ? 'bg-amber-500/10 border-amber-500/55 ring-1 ring-amber-500/30'
                            : 'bg-[#141821] border-[#242b3a] hover:border-[#364156]'
                        }`}
                      >
                        <div
                          className="h-9 w-full rounded border border-white/10"
                          style={{ background: buildGradientCSS(entry.stops) }}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-100 truncate">
                            {entry.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {entry.stops.length}
                          </span>
                        </div>
                        {selectedCategory === CATEGORY_ALL && (
                          <div className="text-[10px] text-slate-500 truncate">
                            Built-in
                          </div>
                        )}
                      </button>
                    );
                  }

                  const saved = entry.item;
                  const isActive = gradientStopsMatch(currentStops, saved.stops);
                  return (
                    <div
                      key={saved.id}
                      className={`group relative rounded-md border transition-colors ${
                        isActive
                          ? 'bg-amber-500/10 border-amber-500/55 ring-1 ring-amber-500/30'
                          : 'bg-[#141821] border-[#242b3a] hover:border-[#364156]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectSaved(saved)}
                        className="w-full text-left p-2 cursor-pointer space-y-1.5"
                      >
                        <div
                          className="h-9 w-full rounded border border-white/10"
                          style={{ background: buildGradientCSS(saved.stops) }}
                        />
                        <div className="flex items-center justify-between gap-2 pr-6">
                          <span className="text-xs font-medium text-slate-100 truncate">
                            {saved.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {saved.stops.length}
                          </span>
                        </div>
                        {selectedCategory === CATEGORY_ALL && (
                          <div className="text-[10px] text-slate-500 truncate">
                            {entry.category}
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSaved(saved.id)}
                        title={`Delete "${saved.name}"`}
                        aria-label={`Delete gradient ${saved.name}`}
                        className="absolute bottom-2 right-2 p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-950/60 opacity-70 group-hover:opacity-100 transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 border-t border-[#222834] bg-[#0b0e14] flex items-center justify-between gap-3 text-[11px] text-slate-500 shrink-0">
          <span>Click any gradient to apply immediately · Esc to close</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 text-xs font-medium rounded bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
