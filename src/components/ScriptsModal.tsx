import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Code2,
  FolderOpen,
  Play,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import {
  DEFAULT_CUSTOM_SCRIPT,
  runCustomFlameScript,
  savedScriptToFlameScript,
  type FlameScript,
} from '../engine/flameScripts';
import { importScriptFiles } from '../engine/scriptImport';
import {
  exportScriptLibraryToJson,
  loadSavedScripts,
  loadScriptCategoryNotes,
  parseScriptLibraryBackupJson,
  persistSavedScripts,
  persistScriptCategoryNotes,
} from '../engine/storage';
import type {
  FlamePreset,
  SavedScript,
  ScriptCategoryNotes,
} from '../types/flame';
import {
  ScriptBrowserModal,
  type ScriptBackupRestoreFeedback,
  type ScriptImportFeedback,
} from './ScriptBrowserModal';

type ScriptsViewMode = 'browser' | 'editor';

export type ExecutedScriptSource =
  | { kind: 'builtin'; script: FlameScript }
  | { kind: 'code'; name: string; code: string; savedId?: string };

interface ScriptsModalProps {
  open: boolean;
  initialViewMode?: ScriptsViewMode;
  activeFlame: FlamePreset;
  canRevert: boolean;
  lastAppliedScriptName: string | null;
  onClose: () => void;
  onApplyScriptResult: (
    nextFlame: FlamePreset,
    scriptName: string,
    scriptSource?: ExecutedScriptSource
  ) => void;
  onPreviewScriptVariations: (script: FlameScript) => void;
  onRevertScript: () => void;
}

function mergeCategoryNotes(
  existing: ScriptCategoryNotes,
  incoming: ScriptCategoryNotes
): ScriptCategoryNotes {
  const merged: ScriptCategoryNotes = { ...existing };
  for (const [category, notes] of Object.entries(incoming)) {
    const current = merged[category] ?? [];
    const byName = new Map(current.map((n) => [n.filename.toLowerCase(), n]));
    for (const note of notes) {
      byName.set(note.filename.toLowerCase(), note);
    }
    merged[category] = Array.from(byName.values());
  }
  return merged;
}

export const ScriptsModal: React.FC<ScriptsModalProps> = ({
  open,
  initialViewMode = 'browser',
  activeFlame,
  canRevert,
  lastAppliedScriptName,
  onClose,
  onApplyScriptResult,
  onPreviewScriptVariations,
  onRevertScript,
}) => {
  const [viewMode, setViewMode] = useState<ScriptsViewMode>(initialViewMode);
  const [customScriptName, setCustomScriptName] = useState<string>('Custom Swirl Fold');
  const [customCode, setCustomCode] = useState<string>(DEFAULT_CUSTOM_SCRIPT);
  const [customError, setCustomError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [savedScripts, setSavedScripts] = useState<SavedScript[]>(() =>
    loadSavedScripts()
  );
  const [categoryNotes, setCategoryNotes] = useState<ScriptCategoryNotes>(() =>
    loadScriptCategoryNotes()
  );

  useEffect(() => {
    if (!open) return;
    setViewMode(initialViewMode);
    setCustomError(null);
    setStatusMessage(null);
  }, [initialViewMode, open]);

  useEffect(() => {
    if (!open || viewMode !== 'editor') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, viewMode, onClose]);

  const commitScripts = useCallback(
    (nextScripts: SavedScript[], nextNotes?: ScriptCategoryNotes): string | undefined => {
      setSavedScripts(nextScripts);
      const scriptPersist = persistSavedScripts(nextScripts);
      let warning = scriptPersist.ok ? undefined : scriptPersist.error;
      if (nextNotes) {
        setCategoryNotes(nextNotes);
        const notesPersist = persistScriptCategoryNotes(nextNotes);
        if (!notesPersist.ok && !warning) {
          warning = notesPersist.error;
        }
      }
      return warning;
    },
    []
  );

  const importIntoLibrary = useCallback(
    async (
      files: FileList | File[],
      fromFolder: boolean
    ): Promise<ScriptImportFeedback | null> => {
      const batch = await importScriptFiles(files, fromFolder);
      const nextScripts = [...batch.scripts, ...savedScripts];
      const nextNotes = mergeCategoryNotes(categoryNotes, batch.notesByCategory);
      const warning = commitScripts(nextScripts, nextNotes);
      const noteCount = Object.values(batch.notesByCategory).reduce(
        (sum, list) => sum + list.length,
        0
      );
      return {
        addedCount: batch.scripts.length,
        skippedCount: batch.skippedCount,
        categories: batch.categories,
        noteCount,
        hadZip: batch.hadZip,
        warning,
      };
    },
    [categoryNotes, commitScripts, savedScripts]
  );

  const handleExportScriptLibrary = useCallback(() => {
    if (savedScripts.length === 0) return;
    exportScriptLibraryToJson(savedScripts, categoryNotes);
  }, [categoryNotes, savedScripts]);

  const handleRestoreScriptLibrary = useCallback(
    async (file: File): Promise<ScriptBackupRestoreFeedback> => {
      const text = await file.text();
      const parsed = parseScriptLibraryBackupJson(text);

      const existingKeys = new Set(
        savedScripts.map(
          (s) => `${(s.category ?? '').toLowerCase()}::${s.name.toLowerCase()}::${s.code}`
        )
      );
      const existingIds = new Set(savedScripts.map((s) => s.id));

      const addedScripts: SavedScript[] = [];
      const addedCategories = new Set<string>();
      let skippedCount = 0;

      parsed.scripts.forEach((script, index) => {
        const key = `${(script.category ?? '').toLowerCase()}::${script.name.toLowerCase()}::${script.code}`;
        if (existingKeys.has(key)) {
          skippedCount += 1;
          return;
        }
        existingKeys.add(key);

        let id = script.id;
        if (existingIds.has(id)) {
          id = `script-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`;
        }
        existingIds.add(id);

        if (script.category) {
          addedCategories.add(script.category);
        }
        addedScripts.push({ ...script, id });
      });

      const nextScripts = [...addedScripts, ...savedScripts];
      const nextCategories = new Set(
        nextScripts.map((s) => s.category).filter((c): c is string => Boolean(c))
      );
      const incomingNotes: ScriptCategoryNotes = {};
      for (const [cat, notes] of Object.entries(parsed.categoryNotes)) {
        if (nextCategories.has(cat)) {
          incomingNotes[cat] = notes;
        }
      }
      const nextNotes = mergeCategoryNotes(categoryNotes, incomingNotes);
      const noteCount = Object.values(incomingNotes).reduce(
        (sum, list) => sum + list.length,
        0
      );

      const warning =
        addedScripts.length > 0 || noteCount > 0
          ? commitScripts(nextScripts, nextNotes)
          : undefined;

      return {
        addedCount: addedScripts.length,
        skippedCount,
        noteCount,
        categories: Array.from(addedCategories),
        warning,
      };
    },
    [categoryNotes, commitScripts, savedScripts]
  );

  if (!open) {
    return null;
  }

  const handleRunBuiltIn = (script: FlameScript) => {
    const transformed = script.apply(activeFlame);
    onApplyScriptResult(transformed, script.name, { kind: 'builtin', script });
    setCustomError(null);
    setStatusMessage(
      `Applied "${script.name}" (${transformed.transforms.length}T, ${transformed.finalTransforms.length} FX)`
    );
  };

  const handleRunCustom = () => {
    const result = runCustomFlameScript(customCode, activeFlame);
    if (result.error || !result.flame) {
      setCustomError(result.error ?? 'Failed to execute custom script.');
      setStatusMessage(null);
      return;
    }

    setCustomError(null);
    const label = customScriptName.trim() || 'Custom Script';
    onApplyScriptResult(result.flame, label, {
      kind: 'code',
      name: label,
      code: customCode,
    });
    setStatusMessage(
      `Executed "${label}" (${result.flame.transforms.length}T, ${result.flame.finalTransforms.length} FX)`
    );
  };

  const handleSaveCustomToLibrary = () => {
    const trimmedCode = customCode.trim();
    if (!trimmedCode) {
      setCustomError('Script cannot be empty.');
      return;
    }
    const name = customScriptName.trim().slice(0, 64) || 'Custom Script';
    const entry: SavedScript = {
      id: `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      code: customCode,
      savedAt: Date.now(),
    };
    const warning = commitScripts([entry, ...savedScripts]);
    setCustomError(warning ?? null);
    setStatusMessage(`Saved "${name}" to Script Browser.`);
  };

  const handleRunSavedScript = (saved: SavedScript): { ok: boolean; error?: string } => {
    const result = runCustomFlameScript(saved.code, activeFlame);
    if (result.error || !result.flame) {
      return { ok: false, error: result.error ?? 'Failed to execute script.' };
    }
    onApplyScriptResult(result.flame, saved.name, {
      kind: 'code',
      name: saved.name,
      code: saved.code,
      savedId: saved.id,
    });
    setCustomError(null);
    setStatusMessage(
      `Applied "${saved.name}" (${result.flame.transforms.length}T, ${result.flame.finalTransforms.length} FX)`
    );
    return { ok: true };
  };

  const handleEditSavedScript = (saved: SavedScript) => {
    setCustomScriptName(saved.name);
    setCustomCode(saved.code);
    setCustomError(null);
    setStatusMessage(`Loaded "${saved.name}" into Custom Script Editor.`);
    setViewMode('editor');
  };

  const handleOpenCustomEditor = () => {
    setCustomError(null);
    setStatusMessage(null);
    setViewMode('editor');
  };

  const handlePreviewSavedScript = (saved: SavedScript) => {
    onPreviewScriptVariations(savedScriptToFlameScript(saved));
  };

  const handleDeleteSavedScript = (id: string) => {
    const nextScripts = savedScripts.filter((s) => s.id !== id);
    const remainingCategories = new Set(
      nextScripts.map((s) => s.category).filter((c): c is string => Boolean(c))
    );
    const nextNotes: ScriptCategoryNotes = {};
    for (const [cat, notes] of Object.entries(categoryNotes)) {
      if (remainingCategories.has(cat)) {
        nextNotes[cat] = notes;
      }
    }
    commitScripts(nextScripts, nextNotes);
  };

  const handleDeleteCategory = (category: string) => {
    const nextScripts = savedScripts.filter((s) => s.category !== category);
    const nextNotes = { ...categoryNotes };
    delete nextNotes[category];
    commitScripts(nextScripts, nextNotes);
  };

  const handleRevert = () => {
    onRevertScript();
    setCustomError(null);
    setStatusMessage('Reverted flame to state before script.');
  };

  if (viewMode === 'browser') {
    return (
      <ScriptBrowserModal
        open={open}
        savedScripts={savedScripts}
        categoryNotes={categoryNotes}
        onClose={onClose}
        onRunBuiltIn={handleRunBuiltIn}
        onPreviewBuiltIn={onPreviewScriptVariations}
        onRunSaved={handleRunSavedScript}
        onEditSaved={handleEditSavedScript}
        onOpenCustomEditor={handleOpenCustomEditor}
        onPreviewSaved={handlePreviewSavedScript}
        onDeleteSaved={handleDeleteSavedScript}
        onDeleteCategory={handleDeleteCategory}
        onImportScriptFiles={importIntoLibrary}
        onExportLibrary={handleExportScriptLibrary}
        onRestoreLibrary={handleRestoreScriptLibrary}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="scripts-modal-title"
        className="w-full max-w-[600px] h-full bg-[#101319] border-l border-[#252c3b] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#0d1016] border-b border-[#222834] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Code2 className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="scripts-modal-title"
                className="text-sm font-semibold text-slate-100 leading-tight"
              >
                Custom Script Editor
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Target: <span className="text-slate-200">{activeFlame.name}</span> ·{' '}
                <span className="font-mono">
                  {activeFlame.transforms.length}T
                  {activeFlame.finalTransforms.length > 0
                    ? ` · ${activeFlame.finalTransforms.length} FX`
                    : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('browser')}
              title="Back to Script Browser"
              className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1d2433] text-slate-200 border border-[#262d3d] transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              Browser
            </button>
            {canRevert && (
              <button
                type="button"
                onClick={handleRevert}
                title={
                  lastAppliedScriptName
                    ? `Revert "${lastAppliedScriptName}"`
                    : 'Revert to flame state before script'
                }
                className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/45 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Revert
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Custom Script Editor"
              className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="mx-5 mt-3 px-3 py-2 rounded bg-emerald-950/40 border border-emerald-700/50 text-xs text-emerald-200 flex items-center justify-between gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{statusMessage}</span>
            </span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              aria-label="Dismiss status message"
              className="text-emerald-400/70 hover:text-emerald-200 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col p-5 gap-3 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <input
                type="text"
                value={customScriptName}
                onChange={(e) => setCustomScriptName(e.target.value)}
                placeholder="Script name..."
                aria-label="Custom script name"
                className="h-7 flex-1 min-w-[140px] max-w-[240px] px-2.5 text-xs bg-[#141821] border border-[#252c3b] focus:border-amber-500/60 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              <span className="hidden sm:inline font-mono text-slate-500 truncate">
                (flame, helpers) =&gt; FlamePreset
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleSaveCustomToLibrary}
                title="Save this script to Script Browser"
                className="h-7 inline-flex items-center gap-1 px-2 text-[11px] font-medium rounded bg-[#141821] hover:bg-[#1d2433] text-slate-200 border border-[#262d3d] transition-colors cursor-pointer"
              >
                <BookmarkPlus className="w-3 h-3 text-amber-400" />
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomScriptName('Custom Swirl Fold');
                  setCustomCode(DEFAULT_CUSTOM_SCRIPT);
                  setCustomError(null);
                }}
                className="h-7 inline-flex items-center gap-1 px-2 text-[11px] font-medium rounded bg-[#141821] hover:bg-[#1d2433] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
          </div>

          <textarea
            value={customCode}
            onChange={(e) => {
              setCustomCode(e.target.value);
              if (customError) setCustomError(null);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleRunCustom();
              }
            }}
            spellCheck={false}
            aria-label="Custom flame script JavaScript editor"
            className="flex-1 min-h-[240px] w-full p-3.5 rounded-md bg-[#090c11] border border-[#252c3b] focus:border-amber-500/60 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 focus:outline-none resize-none studio-scroll"
          />

          {customError && (
            <div
              role="alert"
              className="px-3 py-2.5 rounded bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200 flex items-start gap-2 shrink-0"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="font-mono break-words">{customError}</span>
            </div>
          )}

          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={!canRevert}
              onClick={handleRevert}
              className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded bg-[#141821] hover:bg-[#1d2433] disabled:opacity-40 disabled:pointer-events-none text-slate-200 border border-[#262d3d] transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5 text-amber-400" />
              Revert to Before Script
            </button>

            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[10px] font-mono text-slate-500">
                Ctrl/⌘ + Enter
              </span>
              <button
                type="button"
                onClick={handleRunCustom}
                className="h-8 inline-flex items-center gap-1.5 px-4 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Run Script
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
