import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, RefreshCw, Save, X } from 'lucide-react';
import type { SavedFlame } from '../types/flame';

interface SaveBeforeSwitchModalProps {
  open: boolean;
  currentFlameName: string;
  nextFlameName: string;
  activeSavedFlame: SavedFlame | null;
  onUpdateExisting: (name: string) => void;
  onSaveAsNew: (name: string) => void;
  onDiscard: () => void;
  onCancel: () => void;
}

export const SaveBeforeSwitchModal: React.FC<SaveBeforeSwitchModalProps> = ({
  open,
  currentFlameName,
  nextFlameName,
  activeSavedFlame,
  onUpdateExisting,
  onSaveAsNew,
  onDiscard,
  onCancel,
}) => {
  const [nameInput, setNameInput] = useState(currentFlameName);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNameInput(currentFlameName);
    const timer = window.setTimeout(() => nameInputRef.current?.select(), 0);
    return () => window.clearTimeout(timer);
  }, [open, currentFlameName]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const trimmedName = nameInput.trim();

  const handleSaveAsNewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveAsNew(trimmedName || currentFlameName || 'Untitled Flame');
  };

  const handleUpdateClick = () => {
    if (!activeSavedFlame) return;
    onUpdateExisting(trimmedName || activeSavedFlame.name);
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-before-switch-title"
        className="w-full max-w-md bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-amber-400 shrink-0" />
            <h2
              id="save-before-switch-title"
              className="text-sm font-semibold text-slate-100"
            >
              Save Current Flame Before Switching?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel switching flame"
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveAsNewSubmit}>
          <div className="p-5 space-y-4">
            <p className="text-xs leading-relaxed text-slate-300">
              You are about to load{' '}
              <span className="font-semibold text-slate-100">"{nextFlameName}"</span>.
              {activeSavedFlame ? (
                <>
                  {' '}
                  Update{' '}
                  <span className="font-semibold text-amber-300">
                    "{activeSavedFlame.name}"
                  </span>{' '}
                  or save your current edits as a new flame before switching?
                </>
              ) : (
                <>
                  {' '}
                  Save{' '}
                  <span className="font-semibold text-amber-300">
                    "{currentFlameName}"
                  </span>{' '}
                  as a new saved flame before switching?
                </>
              )}
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="switch-flame-save-name"
                className="block text-xs font-medium text-slate-300"
              >
                Flame Name
              </label>
              <input
                ref={nameInputRef}
                id="switch-flame-save-name"
                type="text"
                maxLength={64}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Name this flame..."
                className="w-full px-3 py-1.5 text-xs bg-[#141821] border border-[#252c3b] focus:border-amber-500/60 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="px-5 py-3.5 bg-[#0d1016] border-t border-[#222834] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="px-3 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onDiscard}
                className="px-3 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 border border-[#262d3d] hover:border-rose-800/70 transition-colors cursor-pointer"
              >
                Don&apos;t Save
              </button>
            </div>

            <div className="flex items-center gap-2">
              {activeSavedFlame && (
                <button
                  type="button"
                  onClick={handleUpdateClick}
                  title={`Overwrite "${activeSavedFlame.name}" with current edits`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#1a202d] hover:bg-[#232a3a] text-amber-300 border border-amber-500/40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Update Existing
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Save as New
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
