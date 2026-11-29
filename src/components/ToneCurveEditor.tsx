import React, { useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  createMonotoneCubicSpline,
  isCurveIdentity,
  normalizeCurvePoints,
} from '../engine/postProcess';
import type { CurvePoint } from '../types/flame';

interface ToneCurveEditorProps {
  points: readonly CurvePoint[];
  onChange: (points: CurvePoint[]) => void;
  disabled?: boolean;
}

const SIZE = 200;
const PAD = 10;
const INNER = SIZE - PAD * 2;
const MIN_X_GAP = 0.02;
const MAX_POINTS = 10;

function toSvgX(normX: number): number {
  return PAD + normX * INNER;
}

function toSvgY(normY: number): number {
  return PAD + (1 - normY) * INNER;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export const ToneCurveEditor: React.FC<ToneCurveEditorProps> = ({
  points,
  onChange,
  disabled = false,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const normalized = useMemo(() => normalizeCurvePoints(points), [points]);
  const spline = useMemo(() => createMonotoneCubicSpline(normalized), [normalized]);
  const identity = useMemo(() => isCurveIdentity(normalized), [normalized]);

  const { strokePath, areaPath } = useMemo(() => {
    const steps = 96;
    const coords: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const x = i / steps;
      const y = spline.evaluate(x);
      const sx = toSvgX(x).toFixed(2);
      const sy = toSvgY(y).toFixed(2);
      coords.push(`${i === 0 ? 'M' : 'L'}${sx},${sy}`);
    }
    const line = coords.join(' ');
    const bottomY = toSvgY(0).toFixed(2);
    const leftX = toSvgX(0).toFixed(2);
    const rightX = toSvgX(1).toFixed(2);
    const area = `${line} L${rightX},${bottomY} L${leftX},${bottomY} Z`;
    return { strokePath: line, areaPath: area };
  }, [spline]);

  const getNormalizedPointer = (clientX: number, clientY: number): CurvePoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const scaleX = SIZE / Math.max(1, rect.width);
    const scaleY = SIZE / Math.max(1, rect.height);
    const svgX = (clientX - rect.left) * scaleX;
    const svgY = (clientY - rect.top) * scaleY;
    return {
      x: clamp01((svgX - PAD) / INNER),
      y: clamp01(1 - (svgY - PAD) / INNER),
    };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (disabled || e.button !== 0) return;

    const pt = getNormalizedPointer(e.clientX, e.clientY);

    let hitIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < normalized.length; i++) {
      const dx = toSvgX(normalized[i].x) - toSvgX(pt.x);
      const dy = toSvgY(normalized[i].y) - toSvgY(pt.y);
      const dist = Math.hypot(dx, dy);
      if (dist <= 11 && dist < bestDist) {
        bestDist = dist;
        hitIdx = i;
      }
    }

    if (hitIdx !== -1) {
      setDraggingIndex(hitIdx);
      setActiveIndex(hitIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (normalized.length >= MAX_POINTS) return;

    const clampedX = Math.max(MIN_X_GAP, Math.min(1 - MIN_X_GAP, pt.x));
    const tooClose = normalized.some((existing) => Math.abs(existing.x - clampedX) < MIN_X_GAP);
    if (tooClose) return;

    const nextPoint: CurvePoint = {
      x: Math.round(clampedX * 1000) / 1000,
      y: Math.round(pt.y * 1000) / 1000,
    };

    const inserted = [...normalized, nextPoint].sort((a, b) => a.x - b.x);
    const newIndex = inserted.findIndex(
      (item) => item.x === nextPoint.x && item.y === nextPoint.y
    );

    onChange(inserted);
    setDraggingIndex(newIndex);
    setActiveIndex(newIndex);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (disabled || draggingIndex === null) return;
    if (draggingIndex < 0 || draggingIndex >= normalized.length) return;

    const pt = getNormalizedPointer(e.clientX, e.clientY);
    const isStart = draggingIndex === 0;
    const isEnd = draggingIndex === normalized.length - 1;

    let nextX = normalized[draggingIndex].x;
    if (isStart) {
      nextX = 0;
    } else if (isEnd) {
      nextX = 1;
    } else {
      const minX = normalized[draggingIndex - 1].x + MIN_X_GAP;
      const maxX = normalized[draggingIndex + 1].x - MIN_X_GAP;
      nextX = Math.max(minX, Math.min(maxX, pt.x));
    }

    const next = normalized.map((item, idx) =>
      idx === draggingIndex
        ? {
            x: Math.round(nextX * 1000) / 1000,
            y: Math.round(pt.y * 1000) / 1000,
          }
        : item
    );

    onChange(next);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIndex === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingIndex(null);
  };

  const handleRemovePoint = (index: number) => {
    if (disabled) return;
    if (index <= 0 || index >= normalized.length - 1) return;
    const next = normalized.filter((_, i) => i !== index);
    onChange(next);
    setDraggingIndex(null);
    setActiveIndex(null);
  };

  const handleResetCurve = () => {
    if (disabled) return;
    onChange([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]);
    setDraggingIndex(null);
    setActiveIndex(null);
  };

  const inspectedPoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < normalized.length
      ? normalized[activeIndex]
      : null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-slate-300">Tone Curve</span>
        <div className="flex items-center gap-2">
          {inspectedPoint && (
            <span className="font-mono tabular-nums text-[10px] text-amber-300/90">
              In {Math.round(inspectedPoint.x * 255)} · Out {Math.round(inspectedPoint.y * 255)}
            </span>
          )}
          <button
            type="button"
            onClick={handleResetCurve}
            disabled={disabled || identity}
            title="Reset tone curve to linear"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-[#161b26] hover:bg-[#1f2635] disabled:opacity-40 disabled:pointer-events-none text-slate-300 border border-[#262e3f] rounded transition-colors cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Reset
          </button>
        </div>
      </div>

      <div className="flex justify-center">
        <svg
          ref={svgRef}
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          onContextMenu={(e) => e.preventDefault()}
          role="application"
          aria-label="Interactive tone curve editor"
          className={`w-[200px] h-[200px] rounded border border-[#252c3b] bg-[#0b0e14] select-none touch-none ${
            disabled
              ? 'opacity-50 pointer-events-none'
              : draggingIndex !== null
                ? 'cursor-grabbing'
                : 'cursor-crosshair'
          }`}
        >
          <defs>
            <linearGradient id="tone-curve-backdrop" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1e293b" stopOpacity="0.12" />
              <stop offset="50%" stopColor="#64748b" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#f8fafc" stopOpacity="0.16" />
            </linearGradient>
            <linearGradient id="tone-curve-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          <rect
            x={PAD}
            y={PAD}
            width={INNER}
            height={INNER}
            fill="url(#tone-curve-backdrop)"
            rx={2}
          />

          {[0.25, 0.5, 0.75].map((step) => {
            const gx = toSvgX(step);
            const gy = toSvgY(step);
            const isCenter = step === 0.5;
            return (
              <g key={step}>
                <line
                  x1={gx}
                  y1={PAD}
                  x2={gx}
                  y2={PAD + INNER}
                  stroke={isCenter ? '#2c3547' : '#1d2432'}
                  strokeWidth={1}
                />
                <line
                  x1={PAD}
                  y1={gy}
                  x2={PAD + INNER}
                  y2={gy}
                  stroke={isCenter ? '#2c3547' : '#1d2432'}
                  strokeWidth={1}
                />
              </g>
            );
          })}

          <rect
            x={PAD}
            y={PAD}
            width={INNER}
            height={INNER}
            fill="none"
            stroke="#242c3c"
            strokeWidth={1}
          />

          <line
            x1={toSvgX(0)}
            y1={toSvgY(0)}
            x2={toSvgX(1)}
            y2={toSvgY(1)}
            stroke="#475569"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.65}
          />

          <path d={areaPath} fill="url(#tone-curve-fill)" />

          <path
            d={strokePath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={3.5}
            strokeLinecap="round"
            opacity={0.2}
          />

          <path
            d={strokePath}
            fill="none"
            stroke="#fbbf24"
            strokeWidth={1.75}
            strokeLinecap="round"
          />

          {normalized.map((pt, idx) => {
            const cx = toSvgX(pt.x);
            const cy = toSvgY(pt.y);
            const isEndpoint = idx === 0 || idx === normalized.length - 1;
            const isDragging = draggingIndex === idx;
            const isActive = activeIndex === idx;

            return (
              <g
                key={`${idx}-${isEndpoint ? 'end' : 'mid'}`}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  handleRemovePoint(idx);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleRemovePoint(idx);
                }}
                onPointerEnter={() => setActiveIndex(idx)}
                onPointerLeave={() => {
                  if (draggingIndex === null) setActiveIndex(null);
                }}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={10}
                  fill="transparent"
                  className="cursor-grab"
                />
                {isEndpoint ? (
                  <rect
                    x={cx - 4}
                    y={cy - 4}
                    width={8}
                    height={8}
                    rx={1.5}
                    fill={isDragging || isActive ? '#fbbf24' : '#0f131c'}
                    stroke="#f59e0b"
                    strokeWidth={1.75}
                  />
                ) : (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isDragging ? 5 : 4.25}
                    fill={isDragging || isActive ? '#fbbf24' : '#0f131c'}
                    stroke="#fbbf24"
                    strokeWidth={1.75}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="text-[10px] text-slate-500 text-center">
        Click curve to add · Drag to adjust · Double/Right-click to remove
      </p>
    </div>
  );
};
