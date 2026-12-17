import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Code2,
  FolderOpen,
  LayoutGrid,
  Play,
  ScrollText,
  Search,
  Star,
  X,
  Zap,
} from 'lucide-react';
import { BUILT_IN_SCRIPTS, type FlameScript } from '../engine/flameScripts';
import type { SavedScript } from '../types/flame';

export type QuickScriptEntry =
  | {
      key: string;
      kind: 'builtin';
      name: string;
      subtitle: string;
      category: string;
      searchText: string;
      script: FlameScript;
    }
  | {
      key: string;
      kind: 'saved';
      name: string;
      subtitle: string;
      category: string;
      searchText: string;
      saved: SavedScript;
    };

export function getBuiltInScriptKey(id: string): string {
  return `builtin:${id}`;
}

export function getSavedScriptKey(id: string): string {
  return `saved:${id}`;
}

interface QuickScriptMenuProps {
  open: boolean;
  savedScripts: readonly SavedScript[];
  favoriteScriptKeys: readonly string[];
  gpuScriptKeys: readonly string[];
  recentScriptKeys: readonly string[];
  triggerClassName: string;
  onToggleOpen: () => void;
  onHoverOpen: () => void;
  onClose: () => void;
  onRunBuiltIn: (script: FlameScript) => void;
  onPreviewBuiltIn: (script: FlameScript) => void;
  onRunSaved: (saved: SavedScript) => { ok: boolean; error?: string };
  onPreviewSaved: (saved: SavedScript) => void;
  onToggleFavorite: (scriptKey: string) => void;
  onToggleGpu: (scriptKey: string) => void;
  onOpenScriptBrowser: () => void;
  onOpenCustomEditor: () => void;
}

const FILTER_ALL = '__all__';
const FILTER_FAVORITES = '__favorites__';
const FILTER_GPU = '__gpu__';
const FILTER_RECENT = '__recent__';
const FILTER_BUILTIN = '__builtin__';
const FILTER_SAVED = '__saved__';

interface ScriptSection {
  id: string;
  label: string;
  items: QuickScriptEntry[];
}

export const QuickScriptMenu: React.FC<QuickScriptMenuProps> = ({
  open,
  savedScripts,
  favoriteScriptKeys,
  gpuScriptKeys,
  recentScriptKeys,
  triggerClassName,
  onToggleOpen,
  onHoverOpen,
  onClose,
  onRunBuiltIn,
  onPreviewBuiltIn,
  onRunSaved,
  onPreviewSaved,
  onToggleFavorite,
  onToggleGpu,
  onOpenScriptBrowser,
  onOpenCustomEditor,
}) => {
  const [query, setQuery] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<string>(FILTER_ALL);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [runError, setRunError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const favoriteSet = useMemo(() => new Set(favoriteScriptKeys), [favoriteScriptKeys]);
  const gpuSet = useMemo(() => new Set(gpuScriptKeys), [gpuScriptKeys]);

  const allEntries = useMemo<QuickScriptEntry[]>(() => {
    const builtIns: QuickScriptEntry[] = BUILT_IN_SCRIPTS.map((script) => ({
      key: getBuiltInScriptKey(script.id),
      kind: 'builtin',
      name: script.name,
      subtitle: `${script.category} · Built-in`,
      category: 'Built-in',
      searchText: `${script.name} ${script.category} ${script.description} built-in`.toLowerCase(),
      script,
    }));

    const saved: QuickScriptEntry[] = savedScripts.map((item) => {
      const cat = item.category ?? 'Saved';
      const detail = item.filename && item.filename !== item.name ? ` · ${item.filename}` : '';
      return {
        key: getSavedScriptKey(item.id),
        kind: 'saved',
        name: item.name,
        subtitle: `${cat}${detail}`,
        category: cat,
        searchText: `${item.name} ${cat} ${item.description ?? ''} ${item.filename ?? ''}`.toLowerCase(),
        saved: item,
      };
    });

    return [...builtIns, ...saved];
  }, [savedScripts]);

  const entryByKey = useMemo(() => {
    const map = new Map<string, QuickScriptEntry>();
    for (const entry of allEntries) {
      map.set(entry.key, entry);
    }
    return map;
  }, [allEntries]);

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

  const pinnedEntries = useMemo(
    () =>
      favoriteScriptKeys
        .map((key) => entryByKey.get(key))
        .filter((entry): entry is QuickScriptEntry => Boolean(entry)),
    [entryByKey, favoriteScriptKeys]
  );

  const gpuEntries = useMemo(
    () =>
      gpuScriptKeys
        .map((key) => entryByKey.get(key))
        .filter((entry): entry is QuickScriptEntry => Boolean(entry)),
    [entryByKey, gpuScriptKeys]
  );

  const recentEntries = useMemo(
    () =>
      recentScriptKeys
        .map((key) => entryByKey.get(key))
        .filter((entry): entry is QuickScriptEntry => Boolean(entry)),
    [entryByKey, recentScriptKeys]
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setRunError(null);
    setHighlightedIndex(0);
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (activeFilter === FILTER_FAVORITES && pinnedEntries.length === 0) {
      setActiveFilter(FILTER_ALL);
      return;
    }
    if (activeFilter === FILTER_GPU && gpuEntries.length === 0) {
      setActiveFilter(FILTER_ALL);
      return;
    }
    if (activeFilter === FILTER_RECENT && recentEntries.length === 0) {
      setActiveFilter(FILTER_ALL);
      return;
    }
    if (activeFilter === FILTER_SAVED && uncategorizedSavedCount === 0) {
      setActiveFilter(FILTER_ALL);
      return;
    }
    if (activeFilter.startsWith('cat:')) {
      const catName = activeFilter.slice(4);
      if (!folderCategories.some(([name]) => name === catName)) {
        setActiveFilter(FILTER_ALL);
      }
    }
  }, [
    activeFilter,
    folderCategories,
    gpuEntries.length,
    pinnedEntries.length,
    recentEntries.length,
    uncategorizedSavedCount,
  ]);

  const sections = useMemo<ScriptSection[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const matchesQuery = (entry: QuickScriptEntry) =>
      !trimmed || entry.searchText.includes(trimmed);

    if (trimmed) {
      let pool = allEntries;
      if (activeFilter === FILTER_FAVORITES) {
        pool = pinnedEntries;
      } else if (activeFilter === FILTER_GPU) {
        pool = gpuEntries;
      } else if (activeFilter === FILTER_RECENT) {
        pool = recentEntries;
      } else if (activeFilter === FILTER_BUILTIN) {
        pool = allEntries.filter((e) => e.kind === 'builtin');
      } else if (activeFilter === FILTER_SAVED) {
        pool = allEntries.filter((e) => e.kind === 'saved' && !e.saved.category);
      } else if (activeFilter.startsWith('cat:')) {
        const cat = activeFilter.slice(4);
        pool = allEntries.filter((e) => e.kind === 'saved' && e.saved.category === cat);
      }

      const matches = pool.filter(matchesQuery);
      return matches.length > 0
        ? [{ id: 'search-results', label: `Matches (${matches.length})`, items: matches }]
        : [];
    }

    if (activeFilter === FILTER_FAVORITES) {
      return pinnedEntries.length > 0
        ? [{ id: 'pinned', label: 'Pinned', items: pinnedEntries }]
        : [];
    }

    if (activeFilter === FILTER_GPU) {
      return gpuEntries.length > 0
        ? [{ id: 'gpu', label: 'GPU-Friendly', items: gpuEntries }]
        : [];
    }

    if (activeFilter === FILTER_RECENT) {
      return recentEntries.length > 0
        ? [{ id: 'recent', label: 'Recent', items: recentEntries }]
        : [];
    }

    if (activeFilter === FILTER_BUILTIN) {
      const items = allEntries.filter((e) => e.kind === 'builtin');
      return [{ id: 'builtin', label: 'Built-in Scripts', items }];
    }

    if (activeFilter === FILTER_SAVED) {
      const items = allEntries.filter((e) => e.kind === 'saved' && !e.saved.category);
      return items.length > 0 ? [{ id: 'saved', label: 'Saved Scripts', items }] : [];
    }

    if (activeFilter.startsWith('cat:')) {
      const cat = activeFilter.slice(4);
      const items = allEntries.filter((e) => e.kind === 'saved' && e.saved.category === cat);
      return items.length > 0 ? [{ id: `cat-${cat}`, label: cat, items }] : [];
    }

    const result: ScriptSection[] = [];
    const shownQuickKeys = new Set<string>();

    if (pinnedEntries.length > 0) {
      result.push({ id: 'pinned', label: 'Pinned', items: pinnedEntries });
      pinnedEntries.forEach((e) => shownQuickKeys.add(e.key));
    }

    const nonPinnedRecents = recentEntries.filter((e) => !shownQuickKeys.has(e.key)).slice(0, 5);
    if (nonPinnedRecents.length > 0) {
      result.push({ id: 'recent', label: 'Recent', items: nonPinnedRecents });
      nonPinnedRecents.forEach((e) => shownQuickKeys.add(e.key));
    }

    const builtIns = allEntries.filter((e) => e.kind === 'builtin');
    if (builtIns.length > 0) {
      result.push({ id: 'builtin', label: 'Built-in', items: builtIns });
    }

    const uncategorized = allEntries.filter((e) => e.kind === 'saved' && !e.saved.category);
    if (uncategorized.length > 0) {
      result.push({ id: 'saved', label: 'Saved', items: uncategorized });
    }

    for (const [catName] of folderCategories) {
      const catItems = allEntries.filter(
        (e) => e.kind === 'saved' && e.saved.category === catName
      );
      if (catItems.length > 0) {
        result.push({ id: `cat-${catName}`, label: catName, items: catItems });
      }
    }

    return result;
  }, [
    activeFilter,
    allEntries,
    folderCategories,
    gpuEntries,
    pinnedEntries,
    query,
    recentEntries,
  ]);

  const flatRows = useMemo(() => {
    const rows: Array<{ rowId: string; entry: QuickScriptEntry }> = [];
    for (const section of sections) {
      for (const entry of section.items) {
        rows.push({ rowId: `${section.id}::${entry.key}`, entry });
      }
    }
    return rows;
  }, [sections]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, activeFilter]);

  useEffect(() => {
    if (!open || flatRows.length === 0) return;
    const clamped = Math.min(highlightedIndex, flatRows.length - 1);
    const activeRow = listRef.current?.querySelector<HTMLElement>(
      `[data-quick-script-index="${clamped}"]`
    );
    activeRow?.scrollIntoView({ block: 'nearest' });
  }, [flatRows.length, highlightedIndex, open]);

  const executeEntry = (entry: QuickScriptEntry) => {
    if (entry.kind === 'builtin') {
      onRunBuiltIn(entry.script);
      setRunError(null);
      onClose();
      return;
    }

    const res = onRunSaved(entry.saved);
    if (res.ok) {
      setRunError(null);
      onClose();
    } else {
      setRunError(res.error ?? `Failed to run "${entry.name}".`);
    }
  };

  const previewEntry = (entry: QuickScriptEntry) => {
    onClose();
    if (entry.kind === 'builtin') {
      onPreviewBuiltIn(entry.script);
    } else {
      onPreviewSaved(entry.saved);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatRows.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % flatRows.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatRows.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + flatRows.length) % flatRows.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = flatRows[Math.min(highlightedIndex, flatRows.length - 1)];
      if (target) {
        executeEntry(target.entry);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const filterButtonClass = (active: boolean) =>
    `h-6 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
      active
        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
        : 'text-slate-400 hover:text-slate-200 hover:bg-[#1a202d] border border-transparent'
    }`;

  let runningRowIndex = 0;

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Quick Script Menu (Ctrl/Cmd+K)"
        onClick={onToggleOpen}
        onMouseEnter={onHoverOpen}
        className={triggerClassName}
      >
        <ScrollText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        Scripts
        <ChevronDown className="w-3 h-3 text-slate-500" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Quick Script Menu"
          className="absolute left-0 top-full mt-1.5 z-50 w-[340px] sm:w-[396px] bg-[#12161f] border border-[#262d3d] rounded-md shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Search Input */}
          <div className="p-2.5 bg-[#0e121a] border-b border-[#222834] space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (runError) setRunError(null);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search scripts to run..."
                aria-label="Search scripts"
                className="w-full h-8 pl-8 pr-14 text-xs bg-[#141821] border border-[#262d3d] focus:border-amber-500/60 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-500 pointer-events-none">
                  Ctrl+K
                </span>
              )}
            </div>

            {/* Category Filters */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 studio-scroll">
              <button
                type="button"
                onClick={() => setActiveFilter(FILTER_ALL)}
                className={filterButtonClass(activeFilter === FILTER_ALL)}
              >
                All <span className="font-mono tabular-nums opacity-70">{allEntries.length}</span>
              </button>

              {pinnedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter(FILTER_FAVORITES)}
                  className={filterButtonClass(activeFilter === FILTER_FAVORITES)}
                >
                  Pinned{' '}
                  <span className="font-mono tabular-nums opacity-70">{pinnedEntries.length}</span>
                </button>
              )}

              {gpuEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter(FILTER_GPU)}
                  className={filterButtonClass(activeFilter === FILTER_GPU)}
                >
                  GPU{' '}
                  <span className="font-mono tabular-nums opacity-70">{gpuEntries.length}</span>
                </button>
              )}

              {recentEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter(FILTER_RECENT)}
                  className={filterButtonClass(activeFilter === FILTER_RECENT)}
                >
                  Recent{' '}
                  <span className="font-mono tabular-nums opacity-70">{recentEntries.length}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveFilter(FILTER_BUILTIN)}
                className={filterButtonClass(activeFilter === FILTER_BUILTIN)}
              >
                Built-in{' '}
                <span className="font-mono tabular-nums opacity-70">{BUILT_IN_SCRIPTS.length}</span>
              </button>

              {uncategorizedSavedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter(FILTER_SAVED)}
                  className={filterButtonClass(activeFilter === FILTER_SAVED)}
                >
                  Saved{' '}
                  <span className="font-mono tabular-nums opacity-70">
                    {uncategorizedSavedCount}
                  </span>
                </button>
              )}

              {folderCategories.map(([catName, count]) => {
                const key = `cat:${catName}`;
                return (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => setActiveFilter(key)}
                    className={filterButtonClass(activeFilter === key)}
                  >
                    {catName}{' '}
                    <span className="font-mono tabular-nums opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {runError && (
            <div
              role="alert"
              className="mx-2.5 mt-2 px-2.5 py-1.5 rounded bg-rose-950/55 border border-rose-700/60 text-[11px] text-rose-200 flex items-center justify-between gap-2"
            >
              <span className="truncate">{runError}</span>
              <button
                type="button"
                onClick={() => setRunError(null)}
                aria-label="Dismiss script error"
                className="text-rose-300 hover:text-rose-100 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Script List */}
          <div
            ref={listRef}
            className="max-h-[340px] overflow-y-auto studio-scroll py-1.5"
          >
            {sections.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-300">No matching scripts</p>
                <p className="text-[11px] text-slate-500">
                  Try another search term or import scripts in the Script Browser.
                </p>
              </div>
            ) : (
              sections.map((section) => (
                <div key={section.id} className="mb-1 last:mb-0">
                  <div className="px-3 py-1 text-[11px] font-medium text-slate-500 flex items-center justify-between">
                    <span className="truncate">{section.label}</span>
                    <span className="font-mono text-[10px] tabular-nums opacity-75">
                      {section.items.length}
                    </span>
                  </div>
                  {section.items.map((entry) => {
                    const rowIndex = runningRowIndex++;
                    const isHighlighted =
                      rowIndex === Math.min(highlightedIndex, flatRows.length - 1);
                    const isPinned = favoriteSet.has(entry.key);
                    const isGpu = gpuSet.has(entry.key);

                    return (
                      <div
                        key={`${section.id}::${entry.key}`}
                        data-quick-script-index={rowIndex}
                        onMouseEnter={() => setHighlightedIndex(rowIndex)}
                        className={`group mx-1.5 px-2 py-1.5 rounded flex items-center justify-between gap-2 transition-colors ${
                          isHighlighted
                            ? 'bg-[#1d2433] text-slate-100'
                            : 'text-slate-200 hover:bg-[#1a202d]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => executeEntry(entry)}
                          title={`Run "${entry.name}" on active flame`}
                          className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                        >
                          <Play
                            className={`w-3 h-3 shrink-0 transition-opacity ${
                              isHighlighted
                                ? 'text-amber-400 fill-current opacity-100'
                                : 'text-slate-500 opacity-50 group-hover:opacity-100 group-hover:text-amber-400'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-100 truncate">
                              {entry.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {entry.subtitle}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(entry.key);
                            }}
                            title={isPinned ? 'Unpin from favorites' : 'Pin to favorites'}
                            aria-label={
                              isPinned
                                ? `Unpin ${entry.name} from favorites`
                                : `Pin ${entry.name} to favorites`
                            }
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              isPinned
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-slate-500 hover:text-amber-300 opacity-60 group-hover:opacity-100'
                            }`}
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleGpu(entry.key);
                            }}
                            title={
                              isGpu
                                ? 'Marked as works well with GPU (click to remove)'
                                : 'Mark as works well with GPU'
                            }
                            aria-label={
                              isGpu
                                ? `Unmark ${entry.name} as GPU-friendly`
                                : `Mark ${entry.name} as GPU-friendly`
                            }
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              isGpu
                                ? 'text-emerald-400 hover:text-emerald-300'
                                : 'text-slate-500 hover:text-emerald-300 opacity-60 group-hover:opacity-100'
                            }`}
                          >
                            <Zap
                              className={`w-3.5 h-3.5 ${isGpu ? 'fill-current' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              previewEntry(entry);
                            }}
                            title={`Preview 6 variations of "${entry.name}"`}
                            aria-label={`Preview 6 variations of ${entry.name}`}
                            className="h-6 px-1.5 inline-flex items-center gap-1 text-[11px] font-medium rounded text-slate-300 hover:text-amber-300 hover:bg-[#262f42] transition-colors cursor-pointer"
                          >
                            <LayoutGrid className="w-3 h-3 text-amber-400/90" />
                            <span>6×</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* Footer Actions */}
          <div className="px-2.5 py-2 bg-[#0d1017] border-t border-[#222834] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenScriptBrowser();
              }}
              className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded text-slate-200 hover:text-amber-300 hover:bg-[#1a202d] transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              Script Browser…
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCustomEditor();
              }}
              className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded text-slate-300 hover:text-sky-300 hover:bg-[#1a202d] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5 text-sky-400" />
              Custom Editor…
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
