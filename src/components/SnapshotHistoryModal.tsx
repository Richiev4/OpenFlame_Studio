import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  History,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { buildGradientCSS } from '../engine/gradient';
import type { FlameSnapshot } from '../types/flame';

interface SnapshotHistoryModalProps {
  open: boolean;
  snapshots: readonly FlameSnapshot[];
  activeSnapshotId: string | null;
  hasUnsavedSnapshotEdits: boolean;
  onClose: () => void;
  onCaptureSnapshot: () => void;
  onRestoreSnapshot: (snapshot: FlameSnapshot) => void;
  onRenameSnapshot: (id: string, nextLabel: string) => void;
  onDeleteSnapshot: (id: string) => void;
  onClearSnapshots: () => void;
}

const PANEL_WIDTH = 312;
const MIN_TOP = 56;
const EDGE_PADDING = 12;

interface DragSession {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

function clampPosition(
  x: number,
  y: number,
  panelWidth: number,
  panelHeight: number
): { x: number; y: number } {
  if (typeof window === 'undefined') {
    return { x, y };
  }
  const maxX = Math.max(EDGE_PADDING, window.innerWidth - panelWidth - EDGE_PADDING);
  const maxY = Math.max(
    MIN_TOP,
    window.innerHeight - Math.min(panelHeight, 120) - EDGE_PADDING
  );
  return {
    x: Math.min(maxX, Math.max(EDGE_PADDING, x)),
    y: Math.min(maxY, Math.max(MIN_TOP, y)),
  };
}

function getDefaultPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') {
    return { x: 24, y: 100 };
  }
  const idealX = window.innerWidth - PANEL_WIDTH - 404;
  return clampPosition(idealX, 100, PANEL_WIDTH, 420);
}

function formatSnapshotTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

function formatSamples(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}k`;
  }
  return `${count}`;
}

export const SnapshotHistoryModal: React.FC<SnapshotHistoryModalProps> = ({
  open,
  snapshots,
  activeSnapshotId,
  hasUnsavedSnapshotEdits,
  onClose,
  onCaptureSnapshot,
  onRestoreSnapshot,
  onRenameSnapshot,
  onDeleteSnapshot,
  onClearSnapshots,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() =>
    getDefaultPosition()
  );
  const [isDragging, setIsDragging] = useState(false);

  const panelRef = useRef<HTMLElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const hasInitializedPositionRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setEditingId(null);
    setEditingLabel('');
    setConfirmClear(false);

    if (!hasInitializedPositionRef.current) {
      hasInitializedPositionRef.current = true;
      setPosition(getDefaultPosition());
    } else {
      const rect = panelRef.current?.getBoundingClientRect();
      setPosition((prev) =>
        clampPosition(prev.x, prev.y, rect?.width ?? PANEL_WIDTH, rect?.height ?? 400)
      );
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleResize = () => {
      const rect = panelRef.current?.getBoundingClientRect();
      setPosition((prev) =>
        clampPosition(prev.x, prev.y, rect?.width ?? PANEL_WIDTH, rect?.height ?? 400)
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [open]);

  useEffect(() => {
    if (snapshots.length === 0) {
      setConfirmClear(false);
    }
    if (editingId && !snapshots.some((s) => s.id === editingId)) {
      setEditingId(null);
      setEditingLabel('');
    }
  }, [editingId, snapshots]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editingId) {
        e.stopPropagation();
        setEditingId(null);
        setEditingLabel('');
        return;
      }
      if (confirmClear) {
        e.stopPropagation();
        setConfirmClear(false);
        return;
      }
      if (panelRef.current?.contains(document.activeElement)) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmClear, editingId, open, onClose]);

  const handleHeaderPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: position.x,
        originY: position.y,
      };
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [position.x, position.y]
  );

  const handleHeaderPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const rect = panelRef.current?.getBoundingClientRect();
      setPosition(
        clampPosition(
          drag.originX + dx,
          drag.originY + dy,
          rect?.width ?? PANEL_WIDTH,
          rect?.height ?? 400
        )
      );
    },
    []
  );

  const handleHeaderPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
  }, []);

  if (!open) return null;

  const startRename = (snapshot: FlameSnapshot) => {
    setEditingId(snapshot.id);
    setEditingLabel(snapshot.label);
    window.setTimeout(() => editInputRef.current?.select(), 0);
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingLabel('');
  };

  const submitRename = (snapshot: FlameSnapshot) => {
    const cleaned = editingLabel.trim().slice(0, 64);
    if (cleaned && cleaned !== snapshot.label) {
      onRenameSnapshot(snapshot.id, cleaned);
    }
    setEditingId(null);
    setEditingLabel('');
  };

  return (
    <aside
      ref={panelRef}
      role="region"
      aria-labelledby="snapshot-history-title"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${PANEL_WIDTH}px`,
      }}
      className="fixed z-40 max-w-[calc(100vw-24px)] bg-[#101319]/95 backdrop-blur-md border border-[#2a3244] rounded-lg overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.65)] flex flex-col select-none"
    >
      {/* Draggable Panel Titlebar */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className={`px-3 py-2 bg-[#141821] border-b border-[#222834] flex items-center justify-between gap-2 shrink-0 ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <History className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <h2
            id="snapshot-history-title"
            className="text-xs font-semibold text-slate-100 truncate"
          >
            Snapshots
          </h2>
          <span className="px-1.5 py-0.5 rounded bg-[#0c0f15] border border-[#222834] text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
            {snapshots.length}
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={onCaptureSnapshot}
            title="Take snapshot"
            aria-label="Take snapshot"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
          >
            <Camera className="w-3 h-3" />
            Snap
          </button>

          {snapshots.length > 0 &&
            (confirmClear ? (
              <div className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearSnapshots();
                    setConfirmClear(false);
                  }}
                  title="Confirm clear all snapshots"
                  className="px-1.5 py-1 text-[10px] font-semibold rounded bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  title="Cancel clear"
                  aria-label="Cancel clear"
                  className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1d2331] transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                title="Clear all snapshots"
                aria-label="Clear all snapshots"
                className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-950/50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ))}

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
            aria-label={collapsed ? 'Expand snapshots panel' : 'Collapse snapshots panel'}
            aria-expanded={!collapsed}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1d2331] transition-colors cursor-pointer"
          >
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close snapshots panel"
            aria-label="Close snapshots panel"
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1d2331] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {activeSnapshotId && hasUnsavedSnapshotEdits && (
            <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/25 flex items-center justify-between gap-2 text-[10px] font-mono text-amber-300 shrink-0">
              <span>Canvas modified since active snapshot</span>
            </div>
          )}

          <div className="max-h-[min(60vh,460px)] overflow-y-auto studio-scroll p-2 space-y-1.5">
            {snapshots.length === 0 ? (
              <div className="py-7 px-3 text-center space-y-2">
                <div className="mx-auto w-8 h-8 rounded-full bg-[#141821] border border-[#252c3b] flex items-center justify-center">
                  <Camera className="w-4 h-4 text-slate-500" />
                </div>
                <p className="text-xs font-medium text-slate-300">No snapshots yet</p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Click <span className="text-slate-300 font-medium">Snap</span> above or on the canvas to capture layers of your progress.
                </p>
              </div>
            ) : (
              snapshots.map((snapshot, index) => {
                const isActive = snapshot.id === activeSnapshotId;
                const isExactMatch = isActive && !hasUnsavedSnapshotEdits;
                const stepNumber = snapshots.length - index;
                const finalCount = snapshot.flame.finalTransforms.length;

                return (
                  <div
                    key={snapshot.id}
                    className={`group flex items-center gap-2.5 p-1.5 rounded-md border transition-colors ${
                      isExactMatch
                        ? 'bg-[#171e2c] border-amber-500/65 ring-1 ring-amber-500/25'
                        : isActive
                          ? 'bg-[#151b26] border-amber-500/40'
                          : 'bg-[#141821]/85 border-[#222836] hover:border-[#374156] hover:bg-[#171c27]'
                    }`}
                  >
                    {/* Thumbnail Restore Trigger */}
                    <button
                      type="button"
                      onClick={() => onRestoreSnapshot(snapshot)}
                      title={`Restore "${snapshot.label}"`}
                      className="relative w-14 h-10 rounded overflow-hidden bg-[#07080b] border border-[#252c3b] shrink-0 cursor-pointer focus:outline-none"
                    >
                      {snapshot.thumbnail ? (
                        <img
                          src={snapshot.thumbnail}
                          alt={snapshot.label}
                          draggable={false}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div
                          className="w-full h-full opacity-75"
                          style={{
                            background: buildGradientCSS(snapshot.flame.gradientStops),
                          }}
                        />
                      )}
                      <span className="absolute top-0.5 left-0.5 px-1 rounded bg-[#090b0f]/85 text-[9px] font-mono tabular-nums text-slate-300 leading-tight">
                        #{String(stepNumber).padStart(2, '0')}
                      </span>
                      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                        <RotateCcw className="w-3.5 h-3.5 text-amber-300 opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                      </span>
                    </button>

                    {/* Layer Info & Rename */}
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      {editingId === snapshot.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitRename(snapshot);
                          }}
                          className="flex items-center gap-1"
                        >
                          <input
                            ref={editInputRef}
                            type="text"
                            maxLength={64}
                            value={editingLabel}
                            onChange={(e) => setEditingLabel(e.target.value)}
                            aria-label={`Rename snapshot ${snapshot.label}`}
                            className="flex-1 min-w-0 px-1.5 py-0.5 text-[11px] bg-[#0d1016] border border-amber-500/60 rounded text-slate-100 focus:outline-none"
                          />
                          <button
                            type="submit"
                            title="Save label"
                            aria-label="Save label"
                            className="p-1 rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer shrink-0"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={cancelRename}
                            title="Cancel rename"
                            aria-label="Cancel rename"
                            className="p-1 rounded bg-[#181d29] hover:bg-[#22293a] text-slate-300 border border-[#262e3f] transition-colors cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => onRestoreSnapshot(snapshot)}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                startRename(snapshot);
                              }}
                              title={`Click to restore "${snapshot.label}" · Double-click to rename`}
                              className="text-left text-[11px] font-semibold text-slate-100 hover:text-amber-200 truncate cursor-pointer focus:outline-none"
                            >
                              {snapshot.label}
                            </button>
                            {isExactMatch ? (
                              <span className="px-1 py-0.2 rounded bg-amber-500 text-[9px] font-semibold text-[#090b0f] shrink-0">
                                Current
                              </span>
                            ) : isActive ? (
                              <span className="px-1 py-0.2 rounded bg-amber-500/15 border border-amber-400/40 text-[9px] font-medium text-amber-300 shrink-0">
                                Base
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 font-mono tabular-nums">
                            <span className="truncate">
                              {snapshot.flame.transforms.length} tx
                              {finalCount > 0 ? ` · ${finalCount} fx` : ''} ·{' '}
                              {formatSamples(snapshot.sampleCount)}
                            </span>
                            <span className="text-slate-500 shrink-0">
                              {formatSnapshotTime(snapshot.capturedAt)}
                            </span>
                          </div>

                          <div
                            className="h-1 w-full rounded-sm border border-black/40"
                            style={{
                              background: buildGradientCSS(snapshot.flame.gradientStops),
                            }}
                          />
                        </>
                      )}
                    </div>

                    {/* Row Actions */}
                    {editingId !== snapshot.id && (
                      <div className="flex flex-col gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => startRename(snapshot)}
                          title="Rename snapshot"
                          aria-label={`Rename ${snapshot.label}`}
                          className="p-1 rounded text-slate-400 hover:text-amber-300 hover:bg-[#1e2534] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snapshot.id)}
                          title="Delete snapshot"
                          aria-label={`Delete ${snapshot.label}`}
                          className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </aside>
  );
};
