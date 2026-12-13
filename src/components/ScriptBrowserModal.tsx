import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Play,
  ScrollText,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BUILT_IN_SCRIPTS,
  type FlameScript,
  type FlameScriptCategory,
} from '../engine/flameScripts';
import type { SavedScript, ScriptCategoryNotes } from '../types/flame';

export interface ScriptImportFeedback {
  addedCount: number;
  skippedCount: number;
  categories: string[];
  noteCount: number;
  hadZip: boolean;
  warning?: string;
}

export interface ScriptBackupRestoreFeedback {
  addedCount: number;
  skippedCount: number;
  noteCount: number;
  categories: string[];
  warning?: string;
}

interface ScriptBrowserModalProps {
  open: boolean;
  savedScripts: readonly SavedScript[];
  categoryNotes: ScriptCategoryNotes;
  initialCategory?: string | null;
  statusMessage?: string | null;
  errorMessage?: string | null;
  onClose: () => void;
  onRunBuiltIn: (script: FlameScript) => void;
  onPreviewBuiltIn: (script: FlameScript) => void;
  onRunSaved: (saved: SavedScript) => { ok: boolean; error?: string };
  onEditSaved: (saved: SavedScript) => void;
  onOpenCustomEditor?: () => void;
  onPreviewSaved: (saved: SavedScript) => void;
  onDeleteSaved: (id: string) => void;
  onDeleteCategory: (category: string) => void;
  onImportScriptFiles: (
    files: FileList | File[],
    fromFolder: boolean
  ) => Promise<ScriptImportFeedback | null>;
  onExportLibrary: () => void;
  onRestoreLibrary: (file: File) => Promise<ScriptBackupRestoreFeedback>;
}

const CATEGORY_ALL = '__all__';
const CATEGORY_BUILTIN = '__builtin__';
const CATEGORY_SAVED = '__saved__';

const BUILTIN_BADGE_STYLES: Record<FlameScriptCategory, string> = {
  'Wrap & Tile': 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  Symmetry: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  Organic: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  Lens: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
};

function getCodePreview(code: string): string {
  const lines = code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('//') && !line.startsWith('/*') && !line.startsWith('*'));
  return lines.slice(0, 2).join(' · ').slice(0, 120) || code.trim().slice(0, 120);
}

export const ScriptBrowserModal: React.FC<ScriptBrowserModalProps> = ({
  open,
  savedScripts,
  categoryNotes,
  initialCategory,
  statusMessage,
  errorMessage,
  onClose,
  onRunBuiltIn,
  onPreviewBuiltIn,
  onRunSaved,
  onEditSaved,
  onOpenCustomEditor,
  onPreviewSaved,
  onDeleteSaved,
  onDeleteCategory,
  onImportScriptFiles,
  onExportLibrary,
  onRestoreLibrary,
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
  const backupInputRef = useRef<HTMLInputElement | null>(null);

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
    for (const script of savedScripts) {
      if (script.category) {
        counts.set(script.category, (counts.get(script.category) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], undefined, { sensitivity: 'base' })
    );
  }, [savedScripts]);

  const uncategorizedSavedCount = useMemo(
    () => savedScripts.filter((s) => !s.category).length,
    [savedScripts]
  );

  useEffect(() => {
    setActiveNoteIndex(0);
    setIsDetailsExpanded(false);
  }, [selectedCategory]);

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
      | { kind: 'builtin'; script: FlameScript; category: string }
      | { kind: 'saved'; item: SavedScript; category: string };

    const items: BrowserItem[] = [];

    if (selectedCategory === CATEGORY_ALL || selectedCategory === CATEGORY_BUILTIN) {
      for (const script of BUILT_IN_SCRIPTS) {
        items.push({
          kind: 'builtin',
          script,
          category: 'Built-in',
        });
      }
    }

    if (selectedCategory !== CATEGORY_BUILTIN) {
      for (const saved of savedScripts) {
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
      if (entry.kind === 'builtin') {
        return (
          entry.script.name.toLowerCase().includes(query) ||
          entry.script.description.toLowerCase().includes(query) ||
          entry.script.category.toLowerCase().includes(query) ||
          entry.category.toLowerCase().includes(query)
        );
      }
      return (
        entry.item.name.toLowerCase().includes(query) ||
        (entry.item.description?.toLowerCase().includes(query) ?? false) ||
        (entry.item.filename?.toLowerCase().includes(query) ?? false) ||
        entry.category.toLowerCase().includes(query)
      );
    });
  }, [savedScripts, searchQuery, selectedCategory]);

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
      const result = await onImportScriptFiles(files, fromFolder);
      if (result) {
        if (result.categories.length >= 1) {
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
            ? ` + ${result.noteCount} ${result.noteCount === 1 ? 'note' : 'notes'}`
            : '';
        const skippedLabel =
          result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : '';
        setLocalFeedback(
          `Added ${result.addedCount} ${result.addedCount === 1 ? 'script' : 'scripts'}${catLabel}${noteLabel}${skippedLabel}.`
        );
        if (result.warning) {
          setLocalError(result.warning);
        }
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to import script files.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleBackupLibrary = () => {
    if (savedScripts.length === 0) return;
    setLocalError(null);
    onExportLibrary();
    setLocalFeedback(
      `Backed up ${savedScripts.length} saved ${savedScripts.length === 1 ? 'script' : 'scripts'} to JSON.`
    );
  };

  const handleRestoreFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setLocalError(null);
    setLocalFeedback(null);
    try {
      const result = await onRestoreLibrary(file);
      if (result.addedCount === 0 && result.skippedCount > 0) {
        setLocalFeedback(
          `All ${result.skippedCount} ${result.skippedCount === 1 ? 'script' : 'scripts'} from "${file.name}" are already in your library.`
        );
      } else {
        const noteLabel =
          result.noteCount > 0
            ? ` + ${result.noteCount} ${result.noteCount === 1 ? 'note' : 'notes'}`
            : '';
        const skippedLabel =
          result.skippedCount > 0 ? ` (${result.skippedCount} already present)` : '';
        setLocalFeedback(
          `Restored ${result.addedCount} ${result.addedCount === 1 ? 'script' : 'scripts'}${noteLabel}${skippedLabel} from "${file.name}".`
        );
      }
      if (result.warning) {
        setLocalError(result.warning);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to restore scripts backup.'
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
  const totalCount = BUILT_IN_SCRIPTS.length + savedScripts.length;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="script-browser-title"
        className="w-full max-w-4xl h-[82vh] bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".js,.mjs,.jwfscript,.zip,.txt,.md,text/javascript,application/javascript,text/plain,application/zip,application/x-zip-compressed"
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
        <input
          ref={backupInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleRestoreFileSelected}
          className="hidden"
        />

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#222834] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-amber-400" />
            <h2
              id="script-browser-title"
              className="text-sm font-semibold text-slate-100"
            >
              Script Browser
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
              title="Add script file(s) (.js, .mjs, .jwfscript) or .zip script packs"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-200 border border-[#262d3d] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-amber-400" />
              Add Script / .zip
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
            {onOpenCustomEditor && (
              <button
                type="button"
                onClick={onOpenCustomEditor}
                title="Open Custom Script Editor"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-200 border border-[#262d3d] transition-colors cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5 text-sky-400" />
                Custom Editor
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close script browser"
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
                placeholder="Search scripts or categories..."
                aria-label="Search scripts"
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

            <button
              type="button"
              disabled={savedScripts.length === 0}
              onClick={handleBackupLibrary}
              title="Export all saved scripts and category notes as a JSON backup"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#262d3d] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <Archive className="w-3.5 h-3.5 text-amber-400" />
              Backup Library
            </button>

            <button
              type="button"
              disabled={isImporting}
              onClick={() => backupInputRef.current?.click()}
              title="Restore scripts and category notes from a JSON backup file"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#262d3d] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-slate-400" />
              Restore Backup
            </button>

            {activeFolderCategory && (
              <button
                type="button"
                onClick={() => {
                  onDeleteCategory(activeFolderCategory);
                  setLocalFeedback(`Removed category "${activeFolderCategory}".`);
                }}
                title={`Delete all scripts in "${activeFolderCategory}"`}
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
              <span className="break-words">{displayError}</span>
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

        {/* Body: Categories sidebar + Script Grid */}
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
                <span className="truncate">All Scripts</span>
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
                  {BUILT_IN_SCRIPTS.length}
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
                  No scripts match this filter
                </p>
                <p className="text-[11px] text-slate-500">
                  Try clearing your search or use Add Script / .zip or Add Folder to import scripts.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {browserItems.map((entry) => {
                  if (entry.kind === 'builtin') {
                    const { script } = entry;
                    return (
                      <div
                        key={`builtin-${script.id}`}
                        className="flex flex-col justify-between p-3 rounded-md border bg-[#141821] border-[#242b3a] hover:border-[#364156] transition-colors space-y-2.5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100 leading-snug">
                              {script.name}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-medium rounded border whitespace-nowrap shrink-0 ${BUILTIN_BADGE_STYLES[script.category]}`}
                            >
                              {script.category}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-400 line-clamp-3">
                            {script.description}
                          </p>
                          {selectedCategory === CATEGORY_ALL && (
                            <div className="text-[10px] text-slate-500">Built-in</div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-[#1e2432] flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onRunBuiltIn(script);
                              setLocalError(null);
                              setLocalFeedback(`Ran "${script.name}" on active flame.`);
                            }}
                            className="flex-1 h-7 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Run
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onPreviewBuiltIn(script);
                            }}
                            title="Preview 6 seeded variations"
                            className="h-7 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1a1f2b] hover:bg-[#232b3b] text-slate-200 hover:text-amber-300 border border-[#2a3242] transition-colors cursor-pointer"
                          >
                            <LayoutGrid className="w-3 h-3 text-amber-400" />
                            6×
                          </button>
                        </div>
                      </div>
                    );
                  }

                  const saved = entry.item;
                  const lineCount = saved.code.replace(/\r\n/g, '\n').split('\n').length;
                  return (
                    <div
                      key={saved.id}
                      className="group relative flex flex-col justify-between p-3 rounded-md border bg-[#141821] border-[#242b3a] hover:border-[#364156] transition-colors space-y-2.5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2 pr-6">
                          <span
                            title={saved.filename ?? saved.name}
                            className="text-xs font-semibold text-slate-100 leading-snug truncate"
                          >
                            {saved.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {lineCount}L
                          </span>
                        </div>
                        {saved.description ? (
                          <p className="text-[11px] leading-relaxed text-slate-400 line-clamp-2">
                            {saved.description}
                          </p>
                        ) : (
                          <p className="text-[10px] font-mono leading-relaxed text-slate-500 line-clamp-2 bg-[#0c0f15] px-2 py-1 rounded border border-[#1d2331]">
                            {getCodePreview(saved.code)}
                          </p>
                        )}
                        {selectedCategory === CATEGORY_ALL && (
                          <div className="text-[10px] text-slate-500 truncate">
                            {entry.category}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onDeleteSaved(saved.id)}
                        title={`Delete "${saved.name}"`}
                        aria-label={`Delete script ${saved.name}`}
                        className="absolute top-2.5 right-2.5 p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-950/60 opacity-70 group-hover:opacity-100 transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <div className="pt-2 border-t border-[#1e2432] flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const res = onRunSaved(saved);
                            if (res.ok) {
                              setLocalError(null);
                              setLocalFeedback(`Ran "${saved.name}" on active flame.`);
                            } else {
                              setLocalFeedback(null);
                              setLocalError(res.error ?? `Failed to run "${saved.name}".`);
                            }
                          }}
                          className="flex-1 h-7 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Run
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditSaved(saved)}
                          title="Load script into Custom Script Editor"
                          className="h-7 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1a1f2b] hover:bg-[#232b3b] text-slate-200 border border-[#2a3242] transition-colors cursor-pointer"
                        >
                          <Code2 className="w-3 h-3 text-sky-400" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onPreviewSaved(saved);
                          }}
                          title="Preview 6 seeded variations"
                          className="h-7 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1a1f2b] hover:bg-[#232b3b] text-slate-200 hover:text-amber-300 border border-[#2a3242] transition-colors cursor-pointer"
                        >
                          <LayoutGrid className="w-3 h-3 text-amber-400" />
                          6×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 border-t border-[#222834] bg-[#0b0e14] flex items-center justify-between gap-3 text-[11px] text-slate-500 shrink-0">
          <span>
            Run directly, click Edit to customize, or 6× to preview variations · Esc to close
          </span>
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
