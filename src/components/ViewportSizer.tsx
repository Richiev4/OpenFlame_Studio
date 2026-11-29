import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, ChevronDown, Maximize2, Ratio } from 'lucide-react';

export interface AspectRatioPreset {
  id: string;
  label: string;
  hint: string;
  width: number;
  height: number;
}

export const ASPECT_RATIO_PRESETS: readonly AspectRatioPreset[] = [
  { id: 'fit', label: 'Fit Viewport', hint: 'Fill available area', width: 0, height: 0 },
  { id: '16:9', label: '16:9', hint: 'Widescreen / 1080p / 4K', width: 16, height: 9 },
  { id: '9:16', label: '9:16', hint: 'Vertical / Portrait', width: 9, height: 16 },
  { id: '1:1', label: '1:1', hint: 'Square', width: 1, height: 1 },
  { id: '4:3', label: '4:3', hint: 'Classic Monitor', width: 4, height: 3 },
  { id: '3:2', label: '3:2', hint: '35mm Photo', width: 3, height: 2 },
  { id: '4:5', label: '4:5', hint: 'Social Portrait', width: 4, height: 5 },
  { id: '21:9', label: '21:9', hint: 'Cinema Ultrawide', width: 21, height: 9 },
];

export interface ViewportSizerValue {
  presetId: string;
  customWidth: number;
  customHeight: number;
}

interface ViewportSizerProps {
  value: ViewportSizerValue;
  viewportSize: { width: number; height: number };
  onChange: (next: ViewportSizerValue) => void;
}

export function formatAspectRatioLabel(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '—';
  const ratio = width / height;

  const known: ReadonlyArray<{ label: string; r: number }> = [
    { label: '1:1', r: 1 },
    { label: '16:9', r: 16 / 9 },
    { label: '9:16', r: 9 / 16 },
    { label: '4:3', r: 4 / 3 },
    { label: '3:4', r: 3 / 4 },
    { label: '3:2', r: 3 / 2 },
    { label: '2:3', r: 2 / 3 },
    { label: '4:5', r: 4 / 5 },
    { label: '5:4', r: 5 / 4 },
    { label: '16:10', r: 16 / 10 },
    { label: '21:9', r: 21 / 9 },
  ];

  for (const item of known) {
    if (Math.abs(ratio - item.r) / item.r < 0.015) {
      return item.label;
    }
  }

  if (ratio >= 1) {
    return `${ratio.toFixed(2)}:1`;
  }
  return `1:${(1 / ratio).toFixed(2)}`;
}

export function resolveTargetAspectRatio(value: ViewportSizerValue): number | null {
  if (value.presetId === 'fit') {
    return null;
  }
  if (value.presetId === 'custom') {
    if (value.customWidth > 0 && value.customHeight > 0) {
      return value.customWidth / value.customHeight;
    }
    return 1;
  }
  const preset = ASPECT_RATIO_PRESETS.find((p) => p.id === value.presetId);
  if (!preset || preset.width <= 0 || preset.height <= 0) {
    return null;
  }
  return preset.width / preset.height;
}

export function computeFittedFrameSize(
  stageWidth: number,
  stageHeight: number,
  targetRatio: number | null,
  padding = 28
): { width: number; height: number } {
  const safeW = Math.max(1, Math.floor(stageWidth));
  const safeH = Math.max(1, Math.floor(stageHeight));
  if (targetRatio === null || !Number.isFinite(targetRatio) || targetRatio <= 0) {
    return { width: safeW, height: safeH };
  }

  const availW = Math.max(64, safeW - padding * 2);
  const availH = Math.max(64, safeH - padding * 2);
  const availRatio = availW / availH;

  if (availRatio > targetRatio) {
    const height = availH;
    const width = Math.max(1, Math.round(height * targetRatio));
    return { width, height };
  }

  const width = availW;
  const height = Math.max(1, Math.round(width / targetRatio));
  return { width, height };
}

export const ViewportSizer: React.FC<ViewportSizerProps> = ({
  value,
  viewportSize,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [draftW, setDraftW] = useState(String(value.customWidth));
  const [draftH, setDraftH] = useState(String(value.customHeight));
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftW(String(value.customWidth));
    setDraftH(String(value.customHeight));
  }, [value.customWidth, value.customHeight]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const isFit = value.presetId === 'fit';
  const activeRatioText =
    value.presetId === 'custom'
      ? `${value.customWidth}:${value.customHeight}`
      : isFit
        ? `Fit (${formatAspectRatioLabel(viewportSize.width, viewportSize.height)})`
        : value.presetId;

  const currentTargetRatio = resolveTargetAspectRatio(value);
  const canSwapOrientation =
    !isFit && currentTargetRatio !== null && Math.abs(currentTargetRatio - 1) > 1e-4;

  const handleSwapOrientation = () => {
    if (!canSwapOrientation) return;

    if (value.presetId === 'custom') {
      onChange({
        ...value,
        customWidth: value.customHeight,
        customHeight: value.customWidth,
      });
      return;
    }

    const preset = ASPECT_RATIO_PRESETS.find((p) => p.id === value.presetId);
    if (!preset) return;

    const swappedMatch = ASPECT_RATIO_PRESETS.find(
      (p) => p.width === preset.height && p.height === preset.width
    );
    if (swappedMatch) {
      onChange({ ...value, presetId: swappedMatch.id });
      return;
    }

    onChange({
      presetId: 'custom',
      customWidth: preset.height,
      customHeight: preset.width,
    });
  };

  const commitCustomRatio = (rawW: string, rawH: string) => {
    const parsedW = parseFloat(rawW);
    const parsedH = parseFloat(rawH);
    const nextW =
      Number.isFinite(parsedW) && parsedW > 0
        ? Math.min(10000, Math.max(1, Math.round(parsedW * 100) / 100))
        : value.customWidth;
    const nextH =
      Number.isFinite(parsedH) && parsedH > 0
        ? Math.min(10000, Math.max(1, Math.round(parsedH * 100) / 100))
        : value.customHeight;

    setDraftW(String(nextW));
    setDraftH(String(nextH));
    onChange({
      presetId: 'custom',
      customWidth: nextW,
      customHeight: nextH,
    });
  };

  return (
    <div
      ref={rootRef}
      onPointerDown={(e) => e.stopPropagation()}
      className="relative inline-flex items-center gap-1 pointer-events-auto"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Canvas / Viewport aspect ratio sizer"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors cursor-pointer ${
          !isFit
            ? 'bg-[#171d29]/95 hover:bg-[#1f2737] border-amber-500/60 text-amber-200'
            : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-slate-200'
        }`}
      >
        <Ratio className={`w-3.5 h-3.5 ${!isFit ? 'text-amber-400' : 'text-slate-400'}`} />
        <span className="font-mono tabular-nums">{activeRatioText}</span>
        <span className="text-slate-500" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-slate-400">
          {viewportSize.width}×{viewportSize.height}
        </span>
        <ChevronDown className="w-3 h-3 text-slate-500" />
      </button>

      {canSwapOrientation && (
        <button
          type="button"
          onClick={handleSwapOrientation}
          title="Swap landscape / portrait orientation"
          aria-label="Swap landscape / portrait orientation"
          className="inline-flex items-center justify-center p-1.5 rounded-md bg-[#0e1117]/90 hover:bg-[#1a202d] backdrop-blur-sm border border-[#252c3b] hover:border-amber-500/50 text-slate-300 hover:text-amber-300 shadow-sm transition-colors cursor-pointer"
        >
          <ArrowLeftRight className="w-3 h-3" />
        </button>
      )}

      {!isFit && (
        <button
          type="button"
          onClick={() => onChange({ ...value, presetId: 'fit' })}
          title="Reset to full viewport"
          aria-label="Reset to full viewport"
          className="inline-flex items-center justify-center p-1.5 rounded-md bg-[#0e1117]/90 hover:bg-[#1a202d] backdrop-blur-sm border border-[#252c3b] hover:border-amber-500/50 text-slate-300 hover:text-amber-300 shadow-sm transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      )}

      {open && (
        <div
          role="menu"
          className="absolute right-0 bottom-full mb-1.5 z-40 w-64 p-2 bg-[#12161f] border border-[#262d3d] rounded-md shadow-2xl space-y-2"
        >
          <div className="px-1.5 pt-0.5 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Viewport Aspect Ratio
            </span>
            <span className="text-[10px] font-mono tabular-nums text-slate-500">
              {viewportSize.width}×{viewportSize.height}
            </span>
          </div>

          <div className="space-y-0.5">
            {ASPECT_RATIO_PRESETS.map((preset) => {
              const active = value.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onChange({ ...value, presetId: preset.id });
                    setOpen(false);
                  }}
                  className={`w-full px-2 py-1.5 rounded text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1a202d] text-amber-300'
                      : 'text-slate-200 hover:bg-[#1d2433]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-medium shrink-0">{preset.label}</span>
                    <span className="text-[11px] text-slate-500 truncate">{preset.hint}</span>
                  </div>
                  {active && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[#222834] space-y-1.5 px-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-300">Custom Ratio</span>
              {value.presetId === 'custom' && (
                <span className="text-[10px] text-amber-400 font-mono">Active</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={10000}
                step="any"
                aria-label="Custom aspect ratio width"
                value={draftW}
                onChange={(e) => setDraftW(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitCustomRatio(draftW, draftH);
                    setOpen(false);
                  }
                }}
                className="w-full px-2 py-1 rounded bg-[#0c0f15] border border-[#252c3b] focus:border-amber-500/60 text-xs font-mono tabular-nums text-slate-200 focus:outline-none"
              />
              <span className="text-xs text-slate-500 font-mono">:</span>
              <input
                type="number"
                min={1}
                max={10000}
                step="any"
                aria-label="Custom aspect ratio height"
                value={draftH}
                onChange={(e) => setDraftH(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitCustomRatio(draftW, draftH);
                    setOpen(false);
                  }
                }}
                className="w-full px-2 py-1 rounded bg-[#0c0f15] border border-[#252c3b] focus:border-amber-500/60 text-xs font-mono tabular-nums text-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  commitCustomRatio(draftW, draftH);
                  setOpen(false);
                }}
                className="px-2.5 py-1 rounded text-xs font-medium bg-[#1d2331] hover:bg-[#262f42] text-amber-300 border border-[#2b3447] transition-colors cursor-pointer shrink-0"
              >
                Set
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
