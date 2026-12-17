import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  Dices,
  Dna,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Grid3X3,
  HelpCircle,
  History,
  Info,
  LayoutGrid,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ScrollText,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  COMPOSITION_GUIDE_OPTIONS,
  type CompositionGuideMode,
} from './CompositionOverlay';
import { GENERATOR_OPTIONS, type GeneratorType } from '../engine/generators';
import type { FlameScript } from '../engine/flameScripts';
import type { FlamePreset, SavedScript } from '../types/flame';
import { QuickScriptMenu } from './QuickScriptMenu';

type MenuId = 'file' | 'presets' | 'view' | 'extra';

interface TopBarProps {
  presets: readonly FlamePreset[];
  activePresetId: string;
  flameName: string;
  baselineFlameName: string;
  onChangeFlameName: (name: string) => void;
  onSaveToCurrentLibrary: () => boolean;
  isActiveFlameSaved: boolean;
  savedCount: number;
  generatorType: GeneratorType;
  showTriangles: boolean;
  showRandomStrip: boolean;
  compositionGuide: CompositionGuideMode;
  onChangeGeneratorType: (type: GeneratorType) => void;
  onGenerateFlame: () => void;
  onOpenBatchModal: () => void;
  onOpenMutateModal: () => void;
  onOpenScriptsModal: () => void;
  onOpenScriptsEditor: () => void;
  quickScriptsOpen: boolean;
  onQuickScriptsOpenChange: (open: boolean) => void;
  savedScripts: readonly SavedScript[];
  favoriteScriptKeys: readonly string[];
  gpuScriptKeys: readonly string[];
  recentScriptKeys: readonly string[];
  onRunBuiltInScript: (script: FlameScript) => void;
  onPreviewBuiltInScript: (script: FlameScript) => void;
  onRunSavedScript: (saved: SavedScript) => { ok: boolean; error?: string };
  onPreviewSavedScript: (saved: SavedScript) => void;
  onToggleFavoriteScript: (scriptKey: string) => void;
  onToggleGpuScript: (scriptKey: string) => void;
  canRevertScript: boolean;
  lastAppliedScriptName: string | null;
  onRevertScript: () => void;
  onSelectPreset: (presetId: string) => void;
  onToggleTriangles: () => void;
  onToggleRandomStrip: () => void;
  onChangeCompositionGuide: (mode: CompositionGuideMode) => void;
  onCycleCompositionOrientation: () => void;
  onResetCamera: () => void;
  onOpenSavedModal: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  snapshotCount: number;
  onCaptureSnapshot: () => void;
  onOpenSnapshotHistoryModal: () => void;
  onOpenImportFlameModal: () => void;
  onExportFlameXml: () => void;
  onOpenExportPngModal: () => void;
  onOpenAboutModal: () => void;
  onOpenHelpModal: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  presets,
  activePresetId,
  flameName,
  baselineFlameName,
  onChangeFlameName,
  onSaveToCurrentLibrary,
  isActiveFlameSaved,
  savedCount,
  generatorType,
  showTriangles,
  showRandomStrip,
  compositionGuide,
  onChangeGeneratorType,
  onGenerateFlame,
  onOpenBatchModal,
  onOpenMutateModal,
  onOpenScriptsModal,
  onOpenScriptsEditor,
  quickScriptsOpen,
  onQuickScriptsOpenChange,
  savedScripts,
  favoriteScriptKeys,
  gpuScriptKeys,
  recentScriptKeys,
  onRunBuiltInScript,
  onPreviewBuiltInScript,
  onRunSavedScript,
  onPreviewSavedScript,
  onToggleFavoriteScript,
  onToggleGpuScript,
  canRevertScript,
  lastAppliedScriptName,
  onRevertScript,
  onSelectPreset,
  onToggleTriangles,
  onToggleRandomStrip,
  onChangeCompositionGuide,
  onCycleCompositionOrientation,
  onResetCamera,
  onOpenSavedModal,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  snapshotCount,
  onCaptureSnapshot,
  onOpenSnapshotHistoryModal,
  onOpenImportFlameModal,
  onExportFlameXml,
  onOpenExportPngModal,
  onOpenAboutModal,
  onOpenHelpModal,
}) => {
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [justSavedToLibrary, setJustSavedToLibrary] = useState<boolean>(false);
  const menuBarRef = useRef<HTMLDivElement | null>(null);
  const flameNameBeforeEditRef = useRef<string>(flameName);
  const savedFeedbackTimerRef = useRef<number | null>(null);
  const prevActivePresetIdRef = useRef<string>(activePresetId);
  const justSavedTriggerRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      if (savedFeedbackTimerRef.current !== null) {
        window.clearTimeout(savedFeedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (prevActivePresetIdRef.current === activePresetId) return;
    prevActivePresetIdRef.current = activePresetId;
    if (justSavedTriggerRef.current) {
      justSavedTriggerRef.current = false;
      return;
    }
    setJustSavedToLibrary(false);
    if (savedFeedbackTimerRef.current !== null) {
      window.clearTimeout(savedFeedbackTimerRef.current);
      savedFeedbackTimerRef.current = null;
    }
  }, [activePresetId]);

  useEffect(() => {
    if (quickScriptsOpen) {
      setOpenMenu(null);
    }
  }, [quickScriptsOpen]);

  useEffect(() => {
    if (!openMenu && !quickScriptsOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        onQuickScriptsOpenChange(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        onQuickScriptsOpenChange(false);
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onQuickScriptsOpenChange, openMenu, quickScriptsOpen]);

  const toggleMenu = (menu: MenuId) => {
    onQuickScriptsOpenChange(false);
    setOpenMenu((curr) => (curr === menu ? null : menu));
  };

  const handleMenuHover = (menu: MenuId) => {
    if (quickScriptsOpen) {
      onQuickScriptsOpenChange(false);
      setOpenMenu(menu);
      return;
    }
    if (openMenu !== null && openMenu !== menu) {
      setOpenMenu(menu);
    }
  };

  const runAndClose = (fn: () => void) => {
    fn();
    setOpenMenu(null);
    onQuickScriptsOpenChange(false);
  };

  const menuTriggerClass = (menu: MenuId) =>
    `inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
      openMenu === menu
        ? 'bg-[#1d2331] text-slate-100'
        : 'text-slate-300 hover:bg-[#161b26] hover:text-slate-100'
    }`;

  const quickScriptsTriggerClass = `inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
    quickScriptsOpen
      ? 'bg-[#1d2331] text-slate-100'
      : 'text-slate-300 hover:bg-[#161b26] hover:text-slate-100'
  }`;

  const menuPanelClass =
    'absolute left-0 top-full mt-1.5 z-50 min-w-[216px] py-1.5 bg-[#12161f] border border-[#262d3d] rounded-md shadow-2xl';

  const menuItemClass =
    'w-full px-3 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1d2433] hover:text-slate-100 flex items-center justify-between gap-3 transition-colors cursor-pointer';

  return (
    <header className="h-12 shrink-0 px-4 bg-[#0e1117] border-b border-[#222834] flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          OpenFlame Studio
        </span>

        <div className="h-4 w-px bg-[#222834] shrink-0" aria-hidden="true" />

        <nav
          ref={menuBarRef}
          aria-label="Main menu"
          className="flex items-center gap-1 shrink-0"
        >
          {/* File Menu */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'file'}
              onClick={() => toggleMenu('file')}
              onMouseEnter={() => handleMenuHover('file')}
              className={menuTriggerClass('file')}
            >
              File
              <ChevronDown className="w-3 h-3 text-slate-500" />
            </button>

            {openMenu === 'file' && (
              <div role="menu" className={menuPanelClass}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenSavedModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Bookmark
                      className={`w-3.5 h-3.5 ${
                        isActiveFlameSaved ? 'text-amber-400' : 'text-slate-400'
                      }`}
                    />
                    Save / Library
                  </span>
                  {savedCount > 0 && (
                    <span className="font-mono text-[10px] text-slate-400">
                      {savedCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onCaptureSnapshot)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Camera className="w-3.5 h-3.5 text-amber-400" />
                    Take Snapshot
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenSnapshotHistoryModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <History className="w-3.5 h-3.5 text-slate-400" />
                    State History…
                  </span>
                  {snapshotCount > 0 && (
                    <span className="font-mono text-[10px] text-slate-400">
                      {snapshotCount}
                    </span>
                  )}
                </button>

                <div className="my-1.5 border-t border-[#222834]" role="separator" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenImportFlameModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Upload className="w-3.5 h-3.5 text-slate-400" />
                    Import .flame XML…
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onExportFlameXml)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                    Export .flame XML
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenExportPngModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Download className="w-3.5 h-3.5 text-amber-400" />
                    Export High-Res PNG…
                  </span>
                </button>

                <div className="my-1.5 border-t border-[#222834]" role="separator" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenAboutModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Info className="w-3.5 h-3.5 text-slate-400" />
                    About & Credits
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Presets Menu */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'presets'}
              onClick={() => toggleMenu('presets')}
              onMouseEnter={() => handleMenuHover('presets')}
              className={menuTriggerClass('presets')}
            >
              Presets
              <ChevronDown className="w-3 h-3 text-slate-500" />
            </button>

            {openMenu === 'presets' && (
              <div role="menu" className={`${menuPanelClass} min-w-[200px]`}>
                {presets.map((preset) => {
                  const isActive = preset.id === activePresetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      onClick={() => runAndClose(() => onSelectPreset(preset.id))}
                      className={`${menuItemClass} ${
                        isActive ? 'text-amber-300 bg-[#1a202d]' : ''
                      }`}
                    >
                      <span>{preset.name}</span>
                      {isActive && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick Scripts Menu */}
          <QuickScriptMenu
            open={quickScriptsOpen}
            savedScripts={savedScripts}
            favoriteScriptKeys={favoriteScriptKeys}
            gpuScriptKeys={gpuScriptKeys}
            recentScriptKeys={recentScriptKeys}
            triggerClassName={quickScriptsTriggerClass}
            onToggleOpen={() => {
              setOpenMenu(null);
              onQuickScriptsOpenChange(!quickScriptsOpen);
            }}
            onHoverOpen={() => {
              if (openMenu !== null) {
                setOpenMenu(null);
                onQuickScriptsOpenChange(true);
              }
            }}
            onClose={() => onQuickScriptsOpenChange(false)}
            onRunBuiltIn={onRunBuiltInScript}
            onPreviewBuiltIn={onPreviewBuiltInScript}
            onRunSaved={onRunSavedScript}
            onPreviewSaved={onPreviewSavedScript}
            onToggleFavorite={onToggleFavoriteScript}
            onToggleGpu={onToggleGpuScript}
            onOpenScriptBrowser={onOpenScriptsModal}
            onOpenCustomEditor={onOpenScriptsEditor}
          />

          {/* View Menu */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'view'}
              onClick={() => toggleMenu('view')}
              onMouseEnter={() => handleMenuHover('view')}
              className={menuTriggerClass('view')}
            >
              View
              <ChevronDown className="w-3 h-3 text-slate-500" />
            </button>

            {openMenu === 'view' && (
              <div role="menu" className={menuPanelClass}>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={showTriangles}
                  onClick={onToggleTriangles}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    {showTriangles ? (
                      <Eye className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    Triangles Overlay
                  </span>
                  {showTriangles && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </button>

                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={showRandomStrip}
                  onClick={onToggleRandomStrip}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Dices
                      className={`w-3.5 h-3.5 ${
                        showRandomStrip ? 'text-amber-400' : 'text-slate-500'
                      }`}
                    />
                    Random Flame Strip
                  </span>
                  {showRandomStrip && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </button>

                <div className="my-1.5 border-t border-[#222834]" role="separator" />

                <div className="px-3 py-1 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <Grid3X3 className="w-3 h-3" />
                    Composition Overlay
                  </span>
                  {COMPOSITION_GUIDE_OPTIONS.find((o) => o.id === compositionGuide)
                    ?.supportsOrientation && (
                    <button
                      type="button"
                      onClick={onCycleCompositionOrientation}
                      title="Flip / rotate composition guide"
                      className="inline-flex items-center gap-1 text-[10px] text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      <RotateCw className="w-2.5 h-2.5" />
                      Flip
                    </button>
                  )}
                </div>

                {COMPOSITION_GUIDE_OPTIONS.map((opt) => {
                  const active = compositionGuide === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => runAndClose(() => onChangeCompositionGuide(opt.id))}
                      className={`${menuItemClass} ${
                        active ? 'text-amber-300 bg-[#1a202d]' : ''
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    </button>
                  );
                })}

                <div className="my-1.5 border-t border-[#222834]" role="separator" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onResetCamera)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                    Reset Camera
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Extra Menu */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'extra'}
              onClick={() => toggleMenu('extra')}
              onMouseEnter={() => handleMenuHover('extra')}
              className={menuTriggerClass('extra')}
            >
              Extra
              <ChevronDown className="w-3 h-3 text-slate-500" />
            </button>

            {openMenu === 'extra' && (
              <div role="menu" className={menuPanelClass}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenScriptsModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <ScrollText className="w-3.5 h-3.5 text-amber-400" />
                    Scripts
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenMutateModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Dna className="w-3.5 h-3.5 text-amber-400" />
                    Mutate
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onOpenBatchModal)}
                  className={menuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <LayoutGrid className="w-3.5 h-3.5 text-amber-400" />
                    Random Batch
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Help Button */}
          <button
            type="button"
            onClick={() => runAndClose(onOpenHelpModal)}
            title="Open Help Center (? or F1)"
            className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded text-slate-300 hover:bg-[#161b26] hover:text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <HelpCircle className="w-3.5 h-3.5 text-amber-400/90" />
            Help
          </button>
        </nav>

        <div className="hidden md:flex items-center gap-2 min-w-0 pl-1">
          <div className="h-4 w-px bg-[#222834] shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={flameName}
            aria-label="Current flame name"
            title="Rename current flame"
            placeholder="Untitled Flame"
            onFocus={(e) => {
              flameNameBeforeEditRef.current = flameName;
              e.currentTarget.select();
            }}
            onChange={(e) => {
              setJustSavedToLibrary(false);
              onChangeFlameName(e.target.value);
            }}
            onBlur={() => {
              const trimmed = flameName.trim();
              if (!trimmed) {
                onChangeFlameName('Custom Flame');
              } else if (trimmed !== flameName) {
                onChangeFlameName(trimmed);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                onChangeFlameName(flameNameBeforeEditRef.current);
                e.currentTarget.blur();
              }
            }}
            className="h-7 w-36 lg:w-44 px-2 text-xs text-slate-200 bg-[#141821] hover:bg-[#181d28] focus:bg-[#181d28] border border-[#262d3d] focus:border-amber-500/60 rounded placeholder:text-slate-500 focus:outline-none transition-colors truncate"
          />
          {((flameName.trim().length > 0 && flameName.trim() !== baselineFlameName.trim()) ||
            justSavedToLibrary) && (
            <button
              type="button"
              onClick={() => {
                if (justSavedToLibrary) return;
                justSavedTriggerRef.current = true;
                const ok = onSaveToCurrentLibrary();
                if (!ok) {
                  justSavedTriggerRef.current = false;
                  return;
                }
                setJustSavedToLibrary(true);
                if (savedFeedbackTimerRef.current !== null) {
                  window.clearTimeout(savedFeedbackTimerRef.current);
                }
                savedFeedbackTimerRef.current = window.setTimeout(() => {
                  setJustSavedToLibrary(false);
                  savedFeedbackTimerRef.current = null;
                }, 1800);
              }}
              title={
                justSavedToLibrary
                  ? 'Saved to current library'
                  : `Save "${flameName.trim()}" to current library`
              }
              className={`h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                justSavedToLibrary
                  ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300 cursor-default'
                  : 'bg-[#1d2331] hover:bg-[#262f42] border-amber-500/45 text-amber-300 cursor-pointer'
              }`}
            >
              {justSavedToLibrary ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  Saved
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  Save to Current Library
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="flex items-center bg-[#141821] border border-[#262d3d] rounded overflow-hidden shrink-0"
          role="group"
          aria-label="New Random Flame Generator"
        >
          <select
            value={generatorType}
            onChange={(e) => onChangeGeneratorType(e.target.value as GeneratorType)}
            aria-label="Procedural flame generator style"
            className="h-7 pl-2.5 pr-2 bg-[#141821] text-xs text-slate-200 focus:outline-none cursor-pointer border-r border-[#262d3d]"
          >
            {GENERATOR_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-[#101319] text-slate-200">
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onGenerateFlame}
            title="Generate a new procedural flame"
            className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold bg-[#1d2331] hover:bg-[#262f42] text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Generate
          </button>
        </div>

        {canRevertScript && (
          <button
            type="button"
            onClick={onRevertScript}
            title={
              lastAppliedScriptName
                ? `Undo "${lastAppliedScriptName}" and revert to previous flame`
                : 'Undo last Flame Script'
            }
            className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/45 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5 text-amber-300" />
            Undo Script
          </button>
        )}

        <div
          className="flex items-center bg-[#141821] border border-[#262d3d] rounded overflow-hidden shrink-0"
          role="group"
          aria-label="Undo and Redo"
        >
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={canUndo ? `Undo (Ctrl+Z) · ${undoCount} available` : 'Nothing to undo (Ctrl+Z)'}
            aria-label={`Undo (${undoCount} available)`}
            className={`h-7 px-2 inline-flex items-center justify-center transition-colors border-r border-[#262d3d] ${
              canUndo
                ? 'text-slate-200 hover:bg-[#1d2331] hover:text-amber-300 cursor-pointer'
                : 'text-slate-600 cursor-not-allowed'
            }`}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={
              canRedo
                ? `Redo (Ctrl+Y / Ctrl+Shift+Z) · ${redoCount} available`
                : 'Nothing to redo (Ctrl+Y)'
            }
            aria-label={`Redo (${redoCount} available)`}
            className={`h-7 px-2 inline-flex items-center justify-center transition-colors ${
              canRedo
                ? 'text-slate-200 hover:bg-[#1d2331] hover:text-amber-300 cursor-pointer'
                : 'text-slate-600 cursor-not-allowed'
            }`}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSnapshotHistoryModal}
          title="Open snapshot state history"
          aria-label={`Open snapshot state history (${snapshotCount})`}
          className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1d2331] text-slate-300 hover:text-amber-300 border border-[#262d3d] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <History className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-mono text-[11px] tabular-nums">{snapshotCount}</span>
        </button>

        <button
          type="button"
          onClick={onOpenExportPngModal}
          className="h-7 inline-flex items-center gap-1.5 px-3 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export PNG
        </button>
      </div>
    </header>
  );
};
