import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  Check,
  Download,
  FolderOpen,
  FolderPlus,
  GitMerge,
  Pencil,
  RefreshCw,
  Replace,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { buildGradientCSS } from '../engine/gradient';
import { parseFlameImportJson } from '../engine/storage';
import type { SavedFlame } from '../types/flame';

interface PendingLibraryImport {
  fileName: string;
  flames: SavedFlame[];
}

interface SavedFlamesModalProps {
  open: boolean;
  savedFlames: readonly SavedFlame[];
  activeFlameId: string;
  defaultName: string;
  storageError: string | null;
  onClose: () => void;
  onSaveNew: (name: string) => void;
  onOverwrite: (id: string, name?: string) => void;
  onRename: (id: string, nextName: string) => boolean;
  onLoad: (flame: SavedFlame) => void;
  onDelete: (id: string) => void;
  onExportCurrentJson: (name: string) => void;
  onExportSavedJson: (flame: SavedFlame) => void;
  onExportLibraryJson: () => void;
  onClearLibrary: () => void;
  onImportFlames: (
    flames: SavedFlame[],
    kind: 'single' | 'library',
    mode: 'merge' | 'overwrite'
  ) => boolean;
}

function formatSavedDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export const SavedFlamesModal: React.FC<SavedFlamesModalProps> = ({
  open,
  savedFlames,
  activeFlameId,
  defaultName,
  storageError,
  onClose,
  onSaveNew,
  onOverwrite,
  onRename,
  onLoad,
  onDelete,
  onExportCurrentJson,
  onExportSavedJson,
  onExportLibraryJson,
  onClearLibrary,
  onImportFlames,
}) => {
  const [nameInput, setNameInput] = useState(defaultName);
  const [localError, setLocalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [backupExportedInConfirm, setBackupExportedInConfirm] = useState(false);
  const [pendingLibraryImport, setPendingLibraryImport] =
    useState<PendingLibraryImport | null>(null);
  const [backupExportedInImport, setBackupExportedInImport] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const libraryFileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  const activeSavedFlame = savedFlames.find((f) => f.id === activeFlameId) ?? null;

  useEffect(() => {
    if (!open) return;
    setNameInput(defaultName);
    setLocalError(null);
    setFeedback(null);
    setConfirmClearOpen(false);
    setBackupExportedInConfirm(false);
    setPendingLibraryImport(null);
    setBackupExportedInImport(false);
    setEditingId(null);
    setEditingName('');
    window.setTimeout(() => nameInputRef.current?.select(), 0);
  }, [open, defaultName]);

  useEffect(() => {
    if (savedFlames.length === 0) {
      setConfirmClearOpen(false);
      setBackupExportedInConfirm(false);
    }
    if (editingId && !savedFlames.some((f) => f.id === editingId)) {
      setEditingId(null);
      setEditingName('');
    }
  }, [editingId, savedFlames]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          e.stopPropagation();
          setEditingId(null);
          setEditingName('');
          return;
        }
        if (pendingLibraryImport) {
          e.stopPropagation();
          setPendingLibraryImport(null);
          setBackupExportedInImport(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingId, open, onClose, pendingLibraryImport]);

  if (!open) return null;

  const startRename = (flame: SavedFlame) => {
    setLocalError(null);
    setEditingId(flame.id);
    setEditingName(flame.name);
    window.setTimeout(() => editInputRef.current?.select(), 0);
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingName('');
  };

  const submitRename = (flame: SavedFlame) => {
    const cleaned = editingName.trim().slice(0, 64);
    if (!cleaned) {
      setLocalError('Flame name cannot be empty.');
      return;
    }
    setLocalError(null);
    if (cleaned !== flame.name) {
      const ok = onRename(flame.id, cleaned);
      if (ok) {
        setFeedback(`Renamed "${flame.name}" to "${cleaned}"`);
      }
    }
    setEditingId(null);
    setEditingName('');
  };

  const trimmedName = nameInput.trim();
  const displayError = localError || storageError;

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = trimmedName || 'Untitled Flame';
    setLocalError(null);
    onSaveNew(finalName);
    setFeedback(`Saved "${finalName}"`);
  };

  const handleUpdateActive = () => {
    if (!activeSavedFlame) return;
    const finalName = trimmedName || activeSavedFlame.name;
    setLocalError(null);
    onOverwrite(activeSavedFlame.id, finalName);
    setFeedback(`Updated "${finalName}"`);
  };

  const processImportedFile = async (file: File, libraryOnly: boolean) => {
    setLocalError(null);
    setFeedback(null);
    try {
      const text = await file.text();
      const result = parseFlameImportJson(text, file.name);
      if (libraryOnly && result.kind !== 'library') {
        setLocalError(
          'This file is a single flame JSON, not a library backup. Use Import JSON in the header to load a single flame.'
        );
        return;
      }

      if (result.kind === 'library') {
        if (savedFlames.length > 0) {
          setConfirmClearOpen(false);
          setBackupExportedInConfirm(false);
          setBackupExportedInImport(false);
          setPendingLibraryImport({ fileName: file.name, flames: result.flames });
          return;
        }
        const ok = onImportFlames(result.flames, 'library', 'overwrite');
        if (ok) {
          setFeedback(
            `Imported ${result.flames.length} ${result.flames.length === 1 ? 'flame' : 'flames'} from "${file.name}"`
          );
        }
        return;
      }

      const ok = onImportFlames(result.flames, 'single', 'merge');
      if (ok) {
        setFeedback(`Imported "${file.name}"`);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to import flame file.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processImportedFile(file, false);
  };

  const handleLibraryFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processImportedFile(file, true);
  };

  const handleResolvePendingLibraryImport = (mode: 'merge' | 'overwrite') => {
    if (!pendingLibraryImport) return;
    const { fileName, flames } = pendingLibraryImport;
    setLocalError(null);
    setPendingLibraryImport(null);
    setBackupExportedInImport(false);
    const ok = onImportFlames(flames, 'library', mode);
    if (ok) {
      const unit = flames.length === 1 ? 'flame' : 'flames';
      setFeedback(
        mode === 'merge'
          ? `Merged ${flames.length} ${unit} from "${fileName}" into library`
          : `Replaced library with ${flames.length} ${unit} from "${fileName}"`
      );
    }
  };

  const handleExportLibrary = () => {
    if (savedFlames.length === 0) return;
    setLocalError(null);
    onExportLibraryJson();
    setFeedback(
      `Exported ${savedFlames.length} ${savedFlames.length === 1 ? 'flame' : 'flames'} to library backup`
    );
  };

  const handleConfirmClearLibrary = () => {
    const count = savedFlames.length;
    setLocalError(null);
    setConfirmClearOpen(false);
    setBackupExportedInConfirm(false);
    onClearLibrary();
    setFeedback(
      `Cleared ${count} ${count === 1 ? 'flame' : 'flames'} and created a new empty library`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-flames-title"
        className="w-full max-w-xl max-h-[85vh] bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-amber-400" />
            <h2
              id="saved-flames-title"
              className="text-sm font-semibold text-slate-100"
            >
              Saved Flames
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {savedFlames.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#262d3d] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-slate-400" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={() => onExportCurrentJson(trimmedName || defaultName)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#262d3d] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              Export Current
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close saved flames dialog"
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSaveSubmit}
          className="px-5 py-4 bg-[#0d1016] border-b border-[#222834] space-y-2.5 shrink-0"
        >
          <label
            htmlFor="flame-save-name"
            className="block text-xs font-medium text-slate-300"
          >
            Save Current Flame
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={nameInputRef}
              id="flame-save-name"
              type="text"
              maxLength={64}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Name this flame..."
              className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#141821] border border-[#252c3b] focus:border-amber-500/60 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {activeSavedFlame && (
              <button
                type="button"
                onClick={handleUpdateActive}
                title={`Overwrite "${activeSavedFlame.name}" with current edits`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#1a202d] hover:bg-[#232a3a] text-amber-300 border border-amber-500/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Update
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Save New
            </button>
          </div>

          {displayError && (
            <div className="px-3 py-2 rounded bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200">
              {displayError}
            </div>
          )}

          {feedback && !displayError && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-300">
              <Check className="w-3.5 h-3.5" />
              <span>{feedback}</span>
            </div>
          )}
        </form>

        <div className="px-5 py-2.5 bg-[#0b0e14] border-b border-[#222834] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-medium text-slate-400">
            Library ({savedFlames.length}{' '}
            {savedFlames.length === 1 ? 'flame' : 'flames'})
          </span>
          <div className="flex items-center gap-1.5">
            <input
              ref={libraryFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleLibraryFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => libraryFileInputRef.current?.click()}
              title="Import a previously exported flame library backup JSON"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#262d3d] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              Import Library
            </button>
            <button
              type="button"
              disabled={savedFlames.length === 0}
              onClick={handleExportLibrary}
              title="Export all saved flames as a single JSON library backup"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#262d3d] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5 text-amber-400" />
              Export Library
            </button>
            <button
              type="button"
              disabled={savedFlames.length === 0}
              onClick={() => {
                setLocalError(null);
                setPendingLibraryImport(null);
                setBackupExportedInImport(false);
                setBackupExportedInConfirm(false);
                setConfirmClearOpen((prev) => !prev);
              }}
              title="Clear all saved flames and start a new empty library"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-rose-950/60 hover:border-rose-800/70 text-slate-300 hover:text-rose-200 border border-[#262d3d] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-rose-400" />
              New Library
            </button>
          </div>
        </div>

        {pendingLibraryImport && savedFlames.length > 0 && (
          <div className="px-5 py-3.5 bg-amber-950/30 border-b border-amber-700/50 space-y-2.5 shrink-0">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-amber-100">
                  Import library &ldquo;{pendingLibraryImport.fileName}&rdquo;?
                </p>
                <p className="text-amber-200/80 leading-relaxed">
                  This file contains {pendingLibraryImport.flames.length}{' '}
                  {pendingLibraryImport.flames.length === 1 ? 'flame' : 'flames'}, and
                  your current library already has {savedFlames.length} saved{' '}
                  {savedFlames.length === 1 ? 'flame' : 'flames'}. Merge them together or
                  overwrite your existing library?
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  onExportLibraryJson();
                  setBackupExportedInImport(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-amber-300 border border-amber-500/40 transition-colors cursor-pointer mr-auto"
              >
                <Download className="w-3.5 h-3.5" />
                {backupExportedInImport ? 'Backup Exported' : 'Export Backup First'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingLibraryImport(null);
                  setBackupExportedInImport(false);
                }}
                className="px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1c2230] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleResolvePendingLibraryImport('merge')}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
              >
                <GitMerge className="w-3.5 h-3.5" />
                Merge
              </button>
              <button
                type="button"
                onClick={() => handleResolvePendingLibraryImport('overwrite')}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
              >
                <Replace className="w-3.5 h-3.5" />
                Overwrite
              </button>
            </div>
          </div>
        )}

        {confirmClearOpen && savedFlames.length > 0 && (
          <div className="px-5 py-3.5 bg-rose-950/35 border-b border-rose-800/60 space-y-2.5 shrink-0">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-rose-100">
                  Clear library and start a new one?
                </p>
                <p className="text-rose-200/80 leading-relaxed">
                  This will permanently remove all {savedFlames.length} saved{' '}
                  {savedFlames.length === 1 ? 'flame' : 'flames'} from this browser. Your
                  current canvas stays open. Export a backup first if you want to restore
                  them later.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  onExportLibraryJson();
                  setBackupExportedInConfirm(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-amber-300 border border-amber-500/40 transition-colors cursor-pointer mr-auto"
              >
                <Download className="w-3.5 h-3.5" />
                {backupExportedInConfirm ? 'Backup Exported' : 'Export Backup First'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-2.5 py-1 text-xs font-medium rounded bg-[#141821] hover:bg-[#1c2230] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClearLibrary}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear &amp; Start New
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-5">
          {savedFlames.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-xs font-medium text-slate-300">No saved flames yet</p>
              <p className="text-[11px] text-slate-500">
                Save your current flame above or import a .flame.json or library backup file.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {savedFlames.map((flame) => {
                const isActive = flame.id === activeFlameId;
                return (
                  <div
                    key={flame.id}
                    className={`flex items-center gap-3.5 p-2.5 rounded-md border transition-colors ${
                      isActive
                        ? 'bg-[#171d29] border-amber-500/50'
                        : 'bg-[#141821] border-[#242b3a] hover:border-[#343e52]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onLoad(flame);
                        onClose();
                      }}
                      className="w-24 h-15 rounded overflow-hidden border border-[#252c3b] bg-[#07080b] shrink-0 cursor-pointer group relative"
                      title={`Load ${flame.name}`}
                    >
                      {flame.thumbnail ? (
                        <img
                          src={flame.thumbnail}
                          alt={flame.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      ) : (
                        <div
                          className="w-full h-full opacity-75"
                          style={{ background: buildGradientCSS(flame.gradientStops) }}
                        />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-1">
                      {editingId === flame.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitRename(flame);
                          }}
                          className="flex items-center gap-1.5 min-w-0"
                        >
                          <input
                            ref={editInputRef}
                            type="text"
                            maxLength={64}
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            aria-label={`New name for ${flame.name}`}
                            className="flex-1 min-w-0 px-2 py-0.5 text-xs bg-[#0d1016] border border-amber-500/60 rounded text-slate-100 focus:outline-none"
                          />
                          <button
                            type="submit"
                            title="Save name"
                            aria-label="Save name"
                            className="p-1 rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={cancelRename}
                            title="Cancel rename"
                            aria-label="Cancel rename"
                            className="p-1 rounded bg-[#181d29] hover:bg-[#22293a] text-slate-300 border border-[#262e3f] transition-colors cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            onDoubleClick={() => startRename(flame)}
                            title="Double-click to rename"
                            className="text-xs font-semibold text-slate-100 truncate"
                          >
                            {flame.name}
                          </span>
                          {isActive && (
                            <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300 shrink-0">
                              Active
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono tabular-nums">
                          {flame.transforms.length}{' '}
                          {flame.transforms.length === 1 ? 'transform' : 'transforms'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatSavedDate(flame.savedAt)}</span>
                      </div>

                      <div
                        className="h-1.5 w-28 rounded-sm border border-black/40"
                        style={{ background: buildGradientCSS(flame.gradientStops) }}
                      />
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onLoad(flame);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#1d2433] hover:bg-[#263044] text-slate-100 border border-[#2f394e] transition-colors cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                        Load
                      </button>

                      <button
                        type="button"
                        onClick={() => startRename(flame)}
                        title="Rename saved flame"
                        aria-label={`Rename ${flame.name}`}
                        className="p-1.5 rounded bg-[#181d29] hover:bg-[#22293a] text-slate-300 hover:text-amber-300 border border-[#262e3f] transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onOverwrite(flame.id);
                          setFeedback(`Overwrote "${flame.name}"`);
                        }}
                        title="Overwrite with current flame"
                        className="p-1.5 rounded bg-[#181d29] hover:bg-[#22293a] text-slate-300 hover:text-amber-300 border border-[#262e3f] transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onExportSavedJson(flame)}
                        title="Export as JSON file"
                        className="p-1.5 rounded bg-[#181d29] hover:bg-[#22293a] text-slate-300 hover:text-slate-100 border border-[#262e3f] transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDelete(flame.id)}
                        title="Delete saved flame"
                        className="p-1.5 rounded bg-[#181d29] hover:bg-rose-950/60 hover:border-rose-800/70 text-slate-400 hover:text-rose-200 border border-[#262e3f] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
