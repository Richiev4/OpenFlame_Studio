import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Grid3X3, RotateCw } from 'lucide-react';

export type CompositionGuideMode =
  | 'none'
  | 'thirds'
  | 'golden-grid'
  | 'golden-spiral'
  | 'golden-triangles'
  | 'diagonals'
  | 'crosshair';

export interface CompositionGuideOption {
  id: CompositionGuideMode;
  label: string;
  shortLabel: string;
  hint: string;
  supportsOrientation?: boolean;
}

export const COMPOSITION_GUIDE_OPTIONS: readonly CompositionGuideOption[] = [
  {
    id: 'none',
    label: 'None',
    shortLabel: 'Off',
    hint: 'Hide composition guides',
  },
  {
    id: 'thirds',
    label: 'Rule of Thirds',
    shortLabel: 'Thirds',
    hint: '3×3 grid with power points',
  },
  {
    id: 'golden-grid',
    label: 'Golden Ratio (Phi Grid)',
    shortLabel: 'Phi Grid',
    hint: '0.382 / 0.618 harmonic divisions',
  },
  {
    id: 'golden-spiral',
    label: 'Golden Spiral',
    shortLabel: 'Spiral',
    hint: 'Fibonacci spiral & subdivisions',
    supportsOrientation: true,
  },
  {
    id: 'golden-triangles',
    label: 'Golden Triangles',
    shortLabel: 'Triangles',
    hint: 'Diagonal & perpendicular guides',
    supportsOrientation: true,
  },
  {
    id: 'diagonals',
    label: 'Diagonals & Diamond',
    shortLabel: 'Diagonals',
    hint: 'Corner diagonals & mid-diamond',
  },
  {
    id: 'crosshair',
    label: 'Center Crosshair',
    shortLabel: 'Crosshair',
    hint: 'Center axes & 10% safe margin',
  },
];

const PHI = (1 + Math.sqrt(5)) / 2;
const INV_PHI = 1 / PHI; // ~0.618034
const INV_PHI_SQ = 1 - INV_PHI; // ~0.381966

interface CompositionOverlayProps {
  mode: CompositionGuideMode;
  orientation: number;
  width: number;
  height: number;
}

interface SpiralGeometry {
  rects: Array<{ x: number; y: number; w: number; h: number }>;
  arcPath: string;
  eye: { x: number; y: number };
}

function buildGoldenSpiralGeometry(
  width: number,
  height: number,
  orientation: number
): SpiralGeometry {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const orient = ((orientation % 4) + 4) % 4;
  const flipX = orient === 1 || orient === 2;
  const flipY = orient === 2 || orient === 3;

  const mapX = (nx: number) => (flipX ? (1 - nx) * safeW : nx * safeW);
  const mapY = (ny: number) => (flipY ? (1 - ny) * safeH : ny * safeH);

  // Canonical phi x 1 rectangle normalized to [0, 1] x [0, 1]
  let bx = 0;
  let by = 0;
  let bw = PHI;
  let bh = 1;

  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const pathParts: string[] = [];

  for (let i = 0; i < 10; i++) {
    const dir = i % 4;
    let sx = bx;
    let sy = by;
    let side = 0;
    let p0: [number, number];
    let p1: [number, number];

    if (dir === 0) {
      // Split left square
      side = bh;
      sx = bx;
      sy = by;
      p0 = [sx, sy + side];
      p1 = [sx + side, sy];
      bx += side;
      bw -= side;
    } else if (dir === 1) {
      // Split top square
      side = bw;
      sx = bx;
      sy = by;
      p0 = [sx, sy];
      p1 = [sx + side, sy + side];
      by += side;
      bh -= side;
    } else if (dir === 2) {
      // Split right square
      side = bh;
      sx = bx + bw - side;
      sy = by;
      p0 = [sx + side, sy];
      p1 = [sx, sy + side];
      bw -= side;
    } else {
      // Split bottom square
      side = bw;
      sx = bx;
      sy = by + bh - side;
      p0 = [sx + side, sy + side];
      p1 = [sx, sy];
      bh -= side;
    }

    const x0 = mapX(sx / PHI);
    const y0 = mapY(sy);
    const x1 = mapX((sx + side) / PHI);
    const y1 = mapY(sy + side);
    rects.push({
      x: Math.min(x0, x1),
      y: Math.min(y0, y1),
      w: Math.abs(x1 - x0),
      h: Math.abs(y1 - y0),
    });

    const ax0 = mapX(p0[0] / PHI);
    const ay0 = mapY(p0[1]);
    const ax1 = mapX(p1[0] / PHI);
    const ay1 = mapY(p1[1]);
    const rx = (side / PHI) * safeW;
    const ry = side * safeH;
    // Flipping one axis reverses arc chirality; flipping both restores it
    const sweep = flipX !== flipY ? 0 : 1;

    if (i === 0) {
      pathParts.push(`M ${ax0.toFixed(2)} ${ay0.toFixed(2)}`);
    }
    pathParts.push(
      `A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 0 ${sweep} ${ax1.toFixed(2)} ${ay1.toFixed(2)}`
    );
  }

  return {
    rects,
    arcPath: pathParts.join(' '),
    eye: {
      x: mapX((bx + bw * 0.5) / PHI),
      y: mapY(by + bh * 0.5),
    },
  };
}

export const CompositionOverlay: React.FC<CompositionOverlayProps> = ({
  mode,
  orientation,
  width,
  height,
}) => {
  const spiral = useMemo(() => {
    if (mode !== 'golden-spiral') return null;
    return buildGoldenSpiralGeometry(width, height, orientation);
  }, [height, mode, orientation, width]);

  if (mode === 'none' || width <= 1 || height <= 1) {
    return null;
  }

  const w = width;
  const h = height;

  const primaryStroke = 'rgba(248, 250, 252, 0.34)';
  const secondaryStroke = 'rgba(248, 250, 252, 0.16)';
  const accentStroke = 'rgba(251, 191, 36, 0.58)';

  const renderThirdsOrPhi = (ratios: [number, number]) => {
    const [r1, r2] = ratios;
    const xs = [w * r1, w * r2];
    const ys = [h * r1, h * r2];

    return (
      <>
        {xs.map((x, idx) => (
          <line
            key={`v-${idx}`}
            x1={x}
            y1={0}
            x2={x}
            y2={h}
            stroke={primaryStroke}
            strokeWidth={1}
          />
        ))}
        {ys.map((y, idx) => (
          <line
            key={`h-${idx}`}
            x1={0}
            y1={y}
            x2={w}
            y2={y}
            stroke={primaryStroke}
            strokeWidth={1}
          />
        ))}
        {xs.map((x, xi) =>
          ys.map((y, yi) => (
            <circle
              key={`pt-${xi}-${yi}`}
              cx={x}
              cy={y}
              r={3.5}
              fill="none"
              stroke={accentStroke}
              strokeWidth={1.2}
            />
          ))
        )}
      </>
    );
  };

  const renderGoldenTriangles = () => {
    const flipped = orientation % 2 === 1;
    // Main diagonal (x1,y1)->(x2,y2) and perpendicular projections from the remaining two corners
    const x1 = 0;
    const y1 = flipped ? 0 : h;
    const x2 = w;
    const y2 = flipped ? h : 0;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy || 1;

    const corners: Array<[number, number]> = flipped
      ? [
          [0, h],
          [w, 0],
        ]
      : [
          [0, 0],
          [w, h],
        ];

    const projections = corners.map(([cx, cy]) => {
      const t = ((cx - x1) * dx + (cy - y1) * dy) / lenSq;
      return {
        cx,
        cy,
        px: x1 + t * dx,
        py: y1 + t * dy,
      };
    });

    return (
      <>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={primaryStroke} strokeWidth={1} />
        {projections.map((p, idx) => (
          <React.Fragment key={idx}>
            <line
              x1={p.cx}
              y1={p.cy}
              x2={p.px}
              y2={p.py}
              stroke={primaryStroke}
              strokeWidth={1}
            />
            <circle
              cx={p.px}
              cy={p.py}
              r={3.5}
              fill="none"
              stroke={accentStroke}
              strokeWidth={1.2}
            />
          </React.Fragment>
        ))}
      </>
    );
  };

  return (
    <svg
      aria-hidden="true"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="pointer-events-none absolute inset-0 w-full h-full"
    >
      {mode === 'thirds' && renderThirdsOrPhi([1 / 3, 2 / 3])}

      {mode === 'golden-grid' && renderThirdsOrPhi([INV_PHI_SQ, INV_PHI])}

      {mode === 'golden-spiral' && spiral && (
        <>
          {spiral.rects.map((r, idx) => (
            <rect
              key={idx}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill="none"
              stroke={secondaryStroke}
              strokeWidth={1}
            />
          ))}
          <path
            d={spiral.arcPath}
            fill="none"
            stroke={accentStroke}
            strokeWidth={1.35}
          />
          <circle
            cx={spiral.eye.x}
            cy={spiral.eye.y}
            r={3.5}
            fill="none"
            stroke={accentStroke}
            strokeWidth={1.2}
          />
        </>
      )}

      {mode === 'golden-triangles' && renderGoldenTriangles()}

      {mode === 'diagonals' && (
        <>
          <line x1={0} y1={0} x2={w} y2={h} stroke={primaryStroke} strokeWidth={1} />
          <line x1={w} y1={0} x2={0} y2={h} stroke={primaryStroke} strokeWidth={1} />
          <polygon
            points={`${w * 0.5},0 ${w},${h * 0.5} ${w * 0.5},${h} 0,${h * 0.5}`}
            fill="none"
            stroke={secondaryStroke}
            strokeWidth={1}
          />
          <circle
            cx={w * 0.5}
            cy={h * 0.5}
            r={4}
            fill="none"
            stroke={accentStroke}
            strokeWidth={1.2}
          />
        </>
      )}

      {mode === 'crosshair' && (
        <>
          <rect
            x={w * 0.05}
            y={h * 0.05}
            width={w * 0.9}
            height={h * 0.9}
            fill="none"
            stroke={secondaryStroke}
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          <line
            x1={w * 0.5}
            y1={0}
            x2={w * 0.5}
            y2={h}
            stroke={primaryStroke}
            strokeWidth={1}
          />
          <line
            x1={0}
            y1={h * 0.5}
            x2={w}
            y2={h * 0.5}
            stroke={primaryStroke}
            strokeWidth={1}
          />
          <circle
            cx={w * 0.5}
            cy={h * 0.5}
            r={10}
            fill="none"
            stroke={accentStroke}
            strokeWidth={1.1}
          />
          <circle
            cx={w * 0.5}
            cy={h * 0.5}
            r={2}
            fill={accentStroke}
          />
        </>
      )}
    </svg>
  );
};

interface CompositionGuideControlProps {
  mode: CompositionGuideMode;
  orientation: number;
  onChangeMode: (mode: CompositionGuideMode) => void;
  onCycleOrientation: () => void;
}

export const CompositionGuideControl: React.FC<CompositionGuideControlProps> = ({
  mode,
  orientation,
  onChangeMode,
  onCycleOrientation,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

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

  const activeOption =
    COMPOSITION_GUIDE_OPTIONS.find((opt) => opt.id === mode) ??
    COMPOSITION_GUIDE_OPTIONS[0];
  const isActive = mode !== 'none';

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
        title="Composition overlay guides (Rule of Thirds, Golden Ratio, Spiral...)"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors cursor-pointer ${
          isActive
            ? 'bg-[#171d29]/95 hover:bg-[#1f2737] border-amber-500/60 text-amber-200'
            : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-slate-200'
        }`}
      >
        <Grid3X3 className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-slate-400'}`} />
        <span>{isActive ? activeOption.shortLabel : 'Guides'}</span>
        <ChevronDown className="w-3 h-3 text-slate-500" />
      </button>

      {activeOption.supportsOrientation && (
        <button
          type="button"
          onClick={onCycleOrientation}
          title={`Rotate / flip ${activeOption.label} orientation (${(orientation % 4) + 1}/4)`}
          aria-label={`Flip ${activeOption.label} orientation`}
          className="inline-flex items-center justify-center p-1.5 rounded-md bg-[#0e1117]/90 hover:bg-[#1a202d] backdrop-blur-sm border border-[#252c3b] hover:border-amber-500/50 text-slate-300 hover:text-amber-300 shadow-sm transition-colors cursor-pointer"
        >
          <RotateCw className="w-3 h-3" />
        </button>
      )}

      {open && (
        <div
          role="menu"
          className="absolute right-0 bottom-full mb-1.5 z-40 w-64 p-2 bg-[#12161f] border border-[#262d3d] rounded-md shadow-2xl space-y-1.5"
        >
          <div className="px-1.5 pt-0.5 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Composition Guides
            </span>
            {activeOption.supportsOrientation && (
              <button
                type="button"
                onClick={onCycleOrientation}
                className="inline-flex items-center gap-1 text-[10px] text-amber-300 hover:text-amber-200 cursor-pointer"
              >
                <RotateCw className="w-2.5 h-2.5" />
                Flip
              </button>
            )}
          </div>

          <div className="space-y-0.5">
            {COMPOSITION_GUIDE_OPTIONS.map((opt) => {
              const selected = opt.id === mode;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    onChangeMode(opt.id);
                    setOpen(false);
                  }}
                  className={`w-full px-2 py-1.5 rounded text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#1a202d] text-amber-300'
                      : 'text-slate-200 hover:bg-[#1d2433]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{opt.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{opt.hint}</div>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
