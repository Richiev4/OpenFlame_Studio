import React, { useMemo, useRef, useState } from 'react';
import { screenToWorld, worldToScreen } from '../engine/FlameRenderer';
import { getTransformOverlayColor } from '../engine/presets';
import { createIdentityAffine } from '../engine/variations';
import type {
  AffineMatrix,
  Camera,
  Point2D,
  Transform,
  TriangleEditMode,
  TriangleViewMode,
} from '../types/flame';

type DragHandleType = 'O' | 'X' | 'Y' | 'body' | 'rotate';

interface FitProjection {
  centerX: number;
  centerY: number;
  scale: number;
}

interface DragSession {
  transformId: string;
  mode: TriangleEditMode;
  handle: DragHandleType;
  startWorld: Point2D;
  startAngle: number;
  initialAffine: AffineMatrix;
  viewMode: TriangleViewMode;
  fitProjection: FitProjection;
}

interface OffscreenIndicator {
  key: string;
  transformId: string;
  label: string;
  arrow: string;
  x: number;
  y: number;
  color: string;
  isSelected: boolean;
}

interface TriangleEditorProps {
  transforms: readonly Transform[];
  finalTransforms: readonly Transform[];
  selectedTransformId: string | null;
  camera: Camera;
  width: number;
  height: number;
  scaleWidth?: number;
  scaleHeight?: number;
  visible: boolean;
  disabled: boolean;
  editMode: TriangleEditMode;
  viewMode: TriangleViewMode;
  onSelectTransform: (id: string) => void;
  onUpdateTransform: (id: string, patch: Partial<Transform>) => void;
  onUpdatePostTransform: (id: string, patch: Partial<AffineMatrix>) => void;
}

const DARK_CONTRAST_STROKE = 'rgba(0, 0, 0, 0.75)';
const MIN_HANDLE_RADIUS = 5;
const MIN_GRAB_RADIUS = 12;
const DIRECTION_ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'] as const;

function roundCoeff(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function getAffineForMode(transform: Transform, mode: TriangleEditMode): AffineMatrix {
  if (mode === 'post') {
    const post = transform.postTransform ?? createIdentityAffine();
    return { a: post.a, b: post.b, c: post.c, d: post.d, e: post.e, f: post.f };
  }
  return {
    a: transform.a,
    b: transform.b,
    c: transform.c,
    d: transform.d,
    e: transform.e,
    f: transform.f,
  };
}

function fitWorldToScreen(
  wx: number,
  wy: number,
  fit: FitProjection,
  width: number,
  height: number
): Point2D {
  return {
    x: width * 0.5 + (wx - fit.centerX) * fit.scale,
    y: height * 0.5 - (wy - fit.centerY) * fit.scale,
  };
}

function fitScreenToWorld(
  sx: number,
  sy: number,
  fit: FitProjection,
  width: number,
  height: number
): Point2D {
  return {
    x: fit.centerX + (sx - width * 0.5) / fit.scale,
    y: fit.centerY - (sy - height * 0.5) / fit.scale,
  };
}

function computeFitProjection(
  transforms: readonly Transform[],
  finalTransforms: readonly Transform[],
  selectedTransformId: string | null,
  width: number,
  height: number
): FitProjection {
  let minX = 0;
  let maxX = 1;
  let minY = 0;
  let maxY = 1;

  const includePoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  const includeAffine = (affine: AffineMatrix) => {
    includePoint(affine.c, affine.f);
    includePoint(affine.a + affine.c, affine.d + affine.f);
    includePoint(affine.b + affine.c, affine.e + affine.f);
  };

  const activeTransforms = [
    ...transforms.filter((t) => t.enabled !== false || t.id === selectedTransformId),
    ...finalTransforms.filter((t) => t.enabled !== false || t.id === selectedTransformId),
  ];

  for (const transform of activeTransforms) {
    includeAffine(transform);
    if (transform.postTransformEnabled) {
      includeAffine(transform.postTransform ?? createIdentityAffine());
    }
  }

  const spanX = Math.max(0.25, maxX - minX);
  const spanY = Math.max(0.25, maxY - minY);
  const fitWidth = Math.max(1, width * 0.65);
  const fitHeight = Math.max(1, height * 0.65);
  const scale = Math.max(1e-3, Math.min(fitWidth / spanX, fitHeight / spanY, 5000));

  return {
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
    scale,
  };
}

function getDirectionArrow(dx: number, dy: number): string {
  const octant = ((Math.round((Math.atan2(dy, dx) * 4) / Math.PI) % 8) + 8) % 8;
  return DIRECTION_ARROWS[octant];
}

export const TriangleEditor: React.FC<TriangleEditorProps> = ({
  transforms,
  finalTransforms,
  selectedTransformId,
  camera,
  width,
  height,
  scaleWidth,
  scaleHeight,
  visible,
  disabled,
  editMode,
  viewMode,
  onSelectTransform,
  onUpdateTransform,
  onUpdatePostTransform,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const [activeHandleKey, setActiveHandleKey] = useState<string | null>(null);
  const [rotatingDeltaDeg, setRotatingDeltaDeg] = useState<number | null>(null);
  const [lockedFitProjection, setLockedFitProjection] = useState<FitProjection | null>(null);

  const computedFitProjection = useMemo(
    () => computeFitProjection(transforms, finalTransforms, selectedTransformId, width, height),
    [transforms, finalTransforms, selectedTransformId, width, height]
  );

  if (!visible || width <= 1 || height <= 1) {
    return null;
  }

  const scaleW = scaleWidth ?? width;
  const scaleH = scaleHeight ?? height;
  const activeFitProjection = lockedFitProjection ?? computedFitProjection;

  const projectWorld = (wx: number, wy: number): Point2D =>
    viewMode === 'fit'
      ? fitWorldToScreen(wx, wy, activeFitProjection, width, height)
      : worldToScreen(wx, wy, camera, width, height, scaleW, scaleH);

  const getLocalCoords = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const handlePointerDown = (
    e: React.PointerEvent<SVGElement>,
    transform: Transform,
    mode: TriangleEditMode,
    handle: DragHandleType
  ) => {
    if (disabled || e.button !== 0) {
      return;
    }
    e.stopPropagation();
    onSelectTransform(transform.id);

    const local = getLocalCoords(e.clientX, e.clientY);
    const fitSnapshot = activeFitProjection;
    const startWorld =
      viewMode === 'fit'
        ? fitScreenToWorld(local.x, local.y, fitSnapshot, width, height)
        : screenToWorld(local.x, local.y, camera, width, height, scaleW, scaleH);
    const initialAffine = getAffineForMode(transform, mode);
    const startAngle = Math.atan2(
      startWorld.y - initialAffine.f,
      startWorld.x - initialAffine.c
    );

    if (viewMode === 'fit') {
      setLockedFitProjection(fitSnapshot);
    }

    dragRef.current = {
      transformId: transform.id,
      mode,
      handle,
      startWorld,
      startAngle,
      initialAffine,
      viewMode,
      fitProjection: fitSnapshot,
    };
    setActiveHandleKey(`${transform.id}:${mode}:${handle}`);
    if (handle === 'rotate') {
      setRotatingDeltaDeg(0);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGElement>) => {
    const session = dragRef.current;
    if (!session) return;

    e.stopPropagation();
    const local = getLocalCoords(e.clientX, e.clientY);
    const currentWorld =
      session.viewMode === 'fit'
        ? fitScreenToWorld(local.x, local.y, session.fitProjection, width, height)
        : screenToWorld(local.x, local.y, camera, width, height, scaleW, scaleH);
    const m0 = session.initialAffine;
    const applyPatch = (patch: Partial<AffineMatrix>) => {
      if (session.mode === 'post') {
        onUpdatePostTransform(session.transformId, patch);
      } else {
        onUpdateTransform(session.transformId, patch);
      }
    };

    if (session.handle === 'rotate') {
      const currentAngle = Math.atan2(currentWorld.y - m0.f, currentWorld.x - m0.c);
      let deltaRad = currentAngle - session.startAngle;
      while (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
      while (deltaRad < -Math.PI) deltaRad += Math.PI * 2;

      if (e.shiftKey) {
        const snapRad = (15 * Math.PI) / 180;
        deltaRad = Math.round(deltaRad / snapRad) * snapRad;
      }

      const cosA = Math.cos(deltaRad);
      const sinA = Math.sin(deltaRad);
      const deg = Math.round((deltaRad * 180) / Math.PI);
      setRotatingDeltaDeg(Object.is(deg, -0) ? 0 : deg);

      applyPatch({
        a: roundCoeff(m0.a * cosA - m0.d * sinA),
        d: roundCoeff(m0.a * sinA + m0.d * cosA),
        b: roundCoeff(m0.b * cosA - m0.e * sinA),
        e: roundCoeff(m0.b * sinA + m0.e * cosA),
      });
      return;
    }

    if (session.handle === 'body') {
      const dwx = currentWorld.x - session.startWorld.x;
      const dwy = currentWorld.y - session.startWorld.y;
      applyPatch({
        c: roundCoeff(m0.c + dwx),
        f: roundCoeff(m0.f + dwy),
      });
      return;
    }

    if (session.handle === 'O') {
      const xFixedX = m0.a + m0.c;
      const xFixedY = m0.d + m0.f;
      const yFixedX = m0.b + m0.c;
      const yFixedY = m0.e + m0.f;

      applyPatch({
        c: roundCoeff(currentWorld.x),
        f: roundCoeff(currentWorld.y),
        a: roundCoeff(xFixedX - currentWorld.x),
        d: roundCoeff(xFixedY - currentWorld.y),
        b: roundCoeff(yFixedX - currentWorld.x),
        e: roundCoeff(yFixedY - currentWorld.y),
      });
      return;
    }

    if (session.handle === 'X') {
      applyPatch({
        a: roundCoeff(currentWorld.x - m0.c),
        d: roundCoeff(currentWorld.y - m0.f),
      });
      return;
    }

    if (session.handle === 'Y') {
      applyPatch({
        b: roundCoeff(currentWorld.x - m0.c),
        e: roundCoeff(currentWorld.y - m0.f),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGElement>) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setActiveHandleKey(null);
    setRotatingDeltaDeg(null);
    setLockedFitProjection(null);
  };

  const originScreen = projectWorld(0, 0);
  const refX = projectWorld(1, 0);
  const refY = projectWorld(0, 1);

  const visibleFinalEntries = finalTransforms
    .map((transform, index) => ({ transform, index, isFinal: true }))
    .filter(
      ({ transform }) =>
        transform.enabled !== false || transform.id === selectedTransformId
    );

  const orderedEntries = [
    ...transforms.map((transform, index) => ({ transform, index, isFinal: false })),
    ...visibleFinalEntries,
  ].sort((a, b) => {
    const aSelected = a.transform.id === selectedTransformId ? 1 : 0;
    const bSelected = b.transform.id === selectedTransformId ? 1 : 0;
    return aSelected - bSelected;
  });

  const offscreenIndicators: OffscreenIndicator[] = [];
  if (viewMode === 'camera') {
    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const padX = Math.min(44, Math.max(24, width * 0.12));
    const padTop = Math.min(58, Math.max(28, height * 0.14));
    const padBottom = Math.min(54, Math.max(28, height * 0.14));
    const boundMinX = padX;
    const boundMaxX = Math.max(padX, width - padX);
    const boundMinY = padTop;
    const boundMaxY = Math.max(padTop, height - padBottom);

    for (const { transform, index, isFinal } of orderedEntries) {
      if (editMode === 'post' && !transform.postTransformEnabled) {
        continue;
      }
      const affine = getAffineForMode(transform, editMode);
      const ptO = projectWorld(affine.c, affine.f);
      const isOutside =
        ptO.x < 6 || ptO.x > width - 6 || ptO.y < 6 || ptO.y > height - 6;
      if (!isOutside) {
        continue;
      }

      const dx = ptO.x - centerX;
      const dy = ptO.y - centerY;
      const tx =
        dx > 1e-6
          ? (boundMaxX - centerX) / dx
          : dx < -1e-6
            ? (boundMinX - centerX) / dx
            : Infinity;
      const ty =
        dy > 1e-6
          ? (boundMaxY - centerY) / dy
          : dy < -1e-6
            ? (boundMinY - centerY) / dy
            : Infinity;
      const t = Math.min(1, Math.max(0, Math.min(tx, ty)));
      let pillX = centerX + dx * t;
      let pillY = centerY + dy * t;

      for (const existing of offscreenIndicators) {
        if (Math.abs(pillX - existing.x) < 58 && Math.abs(pillY - existing.y) < 24) {
          if (Math.abs(dx) >= Math.abs(dy)) {
            pillY = Math.min(boundMaxY, existing.y + 24);
          } else {
            pillX = Math.min(boundMaxX, existing.x + 60);
          }
        }
      }

      const isSelected = transform.id === selectedTransformId;
      const color = isFinal
        ? isSelected
          ? '#fbbf24'
          : '#f59e0b'
        : getTransformOverlayColor(index);
      const isPost = editMode === 'post';
      const label = isFinal
        ? isPost
          ? `FX${index + 1}·P`
          : `FX${index + 1}`
        : isPost
          ? `P${index + 1}`
          : `T${index + 1}`;

      offscreenIndicators.push({
        key: `${transform.id}:${editMode}:offscreen`,
        transformId: transform.id,
        label,
        arrow: getDirectionArrow(dx, dy),
        x: pillX,
        y: pillY,
        color,
        isSelected,
      });
    }
  }

  const renderTriangle = (
    transform: Transform,
    index: number,
    mode: TriangleEditMode,
    interactive: boolean,
    isFinal: boolean
  ) => {
    const isSelected = transform.id === selectedTransformId;
    const color = isFinal
      ? isSelected
        ? '#fbbf24'
        : '#f59e0b'
      : getTransformOverlayColor(index);
    const isPost = mode === 'post';
    const isMutedFx = isFinal && transform.enabled === false;
    const affine = getAffineForMode(transform, mode);

    const ptO = projectWorld(affine.c, affine.f);
    const ptX = projectWorld(affine.a + affine.c, affine.d + affine.f);
    const ptY = projectWorld(affine.b + affine.c, affine.e + affine.f);

    const centerX = (ptO.x + ptX.x + ptY.x) / 3;
    const centerY = (ptO.y + ptX.y + ptY.y) / 3;

    const midXYX = (ptX.x + ptY.x) * 0.5;
    const midXYY = (ptX.y + ptY.y) * 0.5;
    const dirX = midXYX - ptO.x;
    const dirY = midXYY - ptO.y;
    const dirLen = Math.hypot(dirX, dirY);
    const ux = dirLen > 4 ? dirX / dirLen : 0;
    const uy = dirLen > 4 ? dirY / dirLen : -1;
    const stemBaseX = dirLen > 4 ? midXYX : ptO.x;
    const stemBaseY = dirLen > 4 ? midXYY : ptO.y;
    const ptRot = {
      x: stemBaseX + ux * 28,
      y: stemBaseY + uy * 28,
    };
    const isRotatingThis = activeHandleKey === `${transform.id}:${mode}:rotate`;

    const vertices: Array<{ key: 'O' | 'X' | 'Y'; pt: Point2D }> = [
      { key: 'O', pt: ptO },
      { key: 'X', pt: ptX },
      { key: 'Y', pt: ptY },
    ];

    const groupOpacity = isMutedFx
      ? interactive
        ? 0.48
        : 0.2
      : interactive
        ? isSelected
          ? 1
          : 0.72
        : isSelected
          ? 0.42
          : 0.2;

    const dashArray = isFinal
      ? isPost
        ? '3 3'
        : '7 4'
      : isPost
        ? '6 4'
        : undefined;
    const canInteract = interactive && !disabled;
    const labelText = isFinal
      ? isPost
        ? `FX${index + 1}·P`
        : `FX${index + 1}`
      : isPost
        ? `P${index + 1}`
        : `T${index + 1}`;
    const edgeStrokeWidth = isSelected ? 1.9 : 1.25;
    const xAxisStrokeWidth = isSelected ? 2.4 : 1.4;
    const centerRadius = Math.max(MIN_HANDLE_RADIUS, isSelected ? 5.5 : 5);

    return (
      <g key={`${transform.id}:${mode}`} opacity={groupOpacity}>
        <polygon
          points={`${ptO.x},${ptO.y} ${ptX.x},${ptX.y} ${ptY.x},${ptY.y}`}
          fill="none"
          stroke={DARK_CONTRAST_STROKE}
          strokeWidth={edgeStrokeWidth + 3}
          strokeDasharray={dashArray}
          strokeLinejoin="round"
          className="pointer-events-none"
        />

        <polygon
          points={`${ptO.x},${ptO.y} ${ptX.x},${ptX.y} ${ptY.x},${ptY.y}`}
          fill={color}
          fillOpacity={
            isFinal
              ? isSelected
                ? 0.13
                : 0.05
              : isPost
                ? isSelected
                  ? 0.1
                  : 0.04
                : isSelected
                  ? 0.14
                  : 0.06
          }
          stroke={color}
          strokeWidth={edgeStrokeWidth}
          strokeDasharray={dashArray}
          strokeLinejoin="round"
          className={canInteract ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
          onPointerDown={
            canInteract ? (e) => handlePointerDown(e, transform, mode, 'body') : undefined
          }
          onPointerMove={canInteract ? handlePointerMove : undefined}
          onPointerUp={canInteract ? handlePointerUp : undefined}
          onPointerCancel={canInteract ? handlePointerUp : undefined}
        />

        <line
          x1={ptO.x}
          y1={ptO.y}
          x2={ptX.x}
          y2={ptX.y}
          stroke={DARK_CONTRAST_STROKE}
          strokeWidth={xAxisStrokeWidth + 3}
          strokeDasharray={dashArray}
          strokeLinecap="round"
          className="pointer-events-none"
        />

        <line
          x1={ptO.x}
          y1={ptO.y}
          x2={ptX.x}
          y2={ptX.y}
          stroke={color}
          strokeWidth={xAxisStrokeWidth}
          strokeDasharray={dashArray}
          strokeOpacity={0.95}
          className="pointer-events-none"
        />

        <g
          className={canInteract ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
          onPointerDown={
            canInteract ? (e) => handlePointerDown(e, transform, mode, 'body') : undefined
          }
          onPointerMove={canInteract ? handlePointerMove : undefined}
          onPointerUp={canInteract ? handlePointerUp : undefined}
          onPointerCancel={canInteract ? handlePointerUp : undefined}
        >
          <circle cx={centerX} cy={centerY} r={MIN_GRAB_RADIUS} fill="transparent" />
          <circle
            cx={centerX}
            cy={centerY}
            r={centerRadius}
            fill="none"
            stroke={DARK_CONTRAST_STROKE}
            strokeWidth={3}
          />
          <circle
            cx={centerX}
            cy={centerY}
            r={centerRadius}
            fill="#090b0f"
            stroke={color}
            strokeWidth={1.5}
            strokeDasharray={isFinal || isPost ? '2.5 2' : undefined}
          />
          <text
            x={centerX + 9}
            y={centerY + 4}
            fill={color}
            stroke={DARK_CONTRAST_STROKE}
            strokeWidth={3}
            strokeLinejoin="round"
            paintOrder="stroke"
            fontSize={11}
            fontWeight={600}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            className="pointer-events-none"
          >
            {labelText}
          </text>
        </g>

        {interactive &&
          vertices.map(({ key, pt }) => {
            const isDraggingThis = activeHandleKey === `${transform.id}:${mode}:${key}`;
            const radius = Math.max(
              MIN_HANDLE_RADIUS,
              isDraggingThis ? 7 : isSelected ? 6 : 5
            );
            const grabRadius = Math.max(MIN_GRAB_RADIUS, 14);
            return (
              <g
                key={key}
                className={canInteract ? 'pointer-events-auto cursor-grab' : 'pointer-events-none'}
                onPointerDown={
                  canInteract ? (e) => handlePointerDown(e, transform, mode, key) : undefined
                }
                onPointerMove={canInteract ? handlePointerMove : undefined}
                onPointerUp={canInteract ? handlePointerUp : undefined}
                onPointerCancel={canInteract ? handlePointerUp : undefined}
              >
                <circle cx={pt.x} cy={pt.y} r={grabRadius} fill="transparent" />
                {isSelected && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={radius + 3.5}
                    fill="none"
                    stroke={color}
                    strokeOpacity={0.45}
                    strokeWidth={1.25}
                    strokeDasharray={isPost ? '3 2.5' : undefined}
                  />
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={radius}
                  fill="none"
                  stroke={DARK_CONTRAST_STROKE}
                  strokeWidth={3}
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={radius}
                  fill={key === 'O' ? '#090b0f' : color}
                  stroke={key === 'O' ? color : '#090b0f'}
                  strokeWidth={1.75}
                />
                <text
                  x={pt.x + 8}
                  y={pt.y - 7}
                  fill={isSelected ? '#f8fafc' : color}
                  stroke={DARK_CONTRAST_STROKE}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize={10}
                  fontWeight={700}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  className="pointer-events-none"
                >
                  {key}
                </text>
              </g>
            );
          })}

        {interactive && isSelected && (
          <g
            className={
              canInteract
                ? isRotatingThis
                  ? 'pointer-events-auto cursor-grabbing'
                  : 'pointer-events-auto cursor-grab'
                : 'pointer-events-none'
            }
            onPointerDown={
              canInteract
                ? (e) => handlePointerDown(e, transform, mode, 'rotate')
                : undefined
            }
            onPointerMove={canInteract ? handlePointerMove : undefined}
            onPointerUp={canInteract ? handlePointerUp : undefined}
            onPointerCancel={canInteract ? handlePointerUp : undefined}
          >
            <line
              x1={isRotatingThis ? ptO.x : stemBaseX}
              y1={isRotatingThis ? ptO.y : stemBaseY}
              x2={ptRot.x}
              y2={ptRot.y}
              stroke={DARK_CONTRAST_STROKE}
              strokeWidth={3.5}
              strokeDasharray="3 2.5"
              className="pointer-events-none"
            />
            <line
              x1={isRotatingThis ? ptO.x : stemBaseX}
              y1={isRotatingThis ? ptO.y : stemBaseY}
              x2={ptRot.x}
              y2={ptRot.y}
              stroke={color}
              strokeWidth={1.25}
              strokeOpacity={isRotatingThis ? 0.85 : 0.65}
              strokeDasharray="3 2.5"
              className="pointer-events-none"
            />
            <circle
              cx={ptRot.x}
              cy={ptRot.y}
              r={Math.max(MIN_GRAB_RADIUS, 15)}
              fill="transparent"
            />
            <circle
              cx={ptRot.x}
              cy={ptRot.y}
              r={isRotatingThis ? 7.5 : 6.5}
              fill="none"
              stroke={DARK_CONTRAST_STROKE}
              strokeWidth={3}
            />
            <circle
              cx={ptRot.x}
              cy={ptRot.y}
              r={isRotatingThis ? 7.5 : 6.5}
              fill="#090b0f"
              stroke={color}
              strokeWidth={1.75}
            />
            <path
              d={`M ${ptRot.x - 2.6} ${ptRot.y - 1} A 2.8 2.8 0 1 1 ${ptRot.x + 1} ${ptRot.y + 2.6}`}
              fill="none"
              stroke={color}
              strokeWidth={1.35}
              strokeLinecap="round"
              className="pointer-events-none"
            />
            <title>Drag to rotate triangle around O (hold Shift to snap 15°)</title>
            {isRotatingThis && rotatingDeltaDeg !== null && (
              <text
                x={ptRot.x + 11}
                y={ptRot.y + 4}
                fill="#f8fafc"
                stroke={DARK_CONTRAST_STROKE}
                strokeWidth={3}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize={11}
                fontWeight={600}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                className="pointer-events-none"
              >
                {rotatingDeltaDeg > 0 ? `+${rotatingDeltaDeg}°` : `${rotatingDeltaDeg}°`}
              </text>
            )}
          </g>
        )}
      </g>
    );
  };

  return (
    <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        className="absolute inset-0 pointer-events-none select-none overflow-hidden"
        aria-label="Affine transform triangle editor"
      >
        <g opacity={0.42}>
          <line
            x1={0}
            y1={originScreen.y}
            x2={width}
            y2={originScreen.y}
            stroke={DARK_CONTRAST_STROKE}
            strokeWidth={3}
            strokeDasharray="4 4"
          />
          <line
            x1={0}
            y1={originScreen.y}
            x2={width}
            y2={originScreen.y}
            stroke="#475569"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          <line
            x1={originScreen.x}
            y1={0}
            x2={originScreen.x}
            y2={height}
            stroke={DARK_CONTRAST_STROKE}
            strokeWidth={3}
            strokeDasharray="4 4"
          />
          <line
            x1={originScreen.x}
            y1={0}
            x2={originScreen.x}
            y2={height}
            stroke="#475569"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          <polygon
            points={`${originScreen.x},${originScreen.y} ${refX.x},${refX.y} ${refY.x},${refY.y}`}
            fill="none"
            stroke={DARK_CONTRAST_STROKE}
            strokeWidth={3}
            strokeDasharray="3 3"
          />
          <polygon
            points={`${originScreen.x},${originScreen.y} ${refX.x},${refX.y} ${refY.x},${refY.y}`}
            fill="none"
            stroke="#64748b"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        </g>

        {orderedEntries.map(({ transform, index, isFinal }) => {
          if (!transform.postTransformEnabled || transform.id !== selectedTransformId) {
            return null;
          }
          const color = isFinal ? '#fbbf24' : getTransformOverlayColor(index);
          const preO = projectWorld(transform.c, transform.f);
          const post = transform.postTransform ?? createIdentityAffine();
          const postO = projectWorld(post.c, post.f);
          return (
            <line
              key={`${transform.id}:link`}
              x1={preO.x}
              y1={preO.y}
              x2={postO.x}
              y2={postO.y}
              stroke={color}
              strokeWidth={1}
              strokeOpacity={0.4}
              strokeDasharray="2 3"
              className="pointer-events-none"
            />
          );
        })}

        {editMode === 'pre' ? (
          <>
            {orderedEntries.map(({ transform, index, isFinal }) =>
              transform.postTransformEnabled
                ? renderTriangle(transform, index, 'post', false, isFinal)
                : null
            )}
            {orderedEntries.map(({ transform, index, isFinal }) =>
              renderTriangle(transform, index, 'pre', true, isFinal)
            )}
          </>
        ) : (
          <>
            {orderedEntries.map(({ transform, index, isFinal }) =>
              renderTriangle(transform, index, 'pre', false, isFinal)
            )}
            {orderedEntries.map(({ transform, index, isFinal }) =>
              transform.postTransformEnabled
                ? renderTriangle(transform, index, 'post', true, isFinal)
                : null
            )}
          </>
        )}

        {offscreenIndicators.map((indicator) => {
          const textLabel = `${indicator.arrow} ${indicator.label}`;
          const pillWidth = Math.max(46, textLabel.length * 7.2 + 14);
          const pillHeight = 20;
          return (
            <g
              key={indicator.key}
              transform={`translate(${indicator.x}, ${indicator.y})`}
              className={disabled ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'}
              onPointerDown={(e) => {
                if (disabled) return;
                e.stopPropagation();
                onSelectTransform(indicator.transformId);
              }}
            >
              <title>{`Select ${indicator.label} (off-screen)`}</title>
              <rect
                x={-pillWidth * 0.5}
                y={-pillHeight * 0.5}
                width={pillWidth}
                height={pillHeight}
                rx={5}
                fill="rgba(9, 11, 15, 0.9)"
                stroke={indicator.color}
                strokeOpacity={indicator.isSelected ? 0.95 : 0.7}
                strokeWidth={indicator.isSelected ? 1.5 : 1.1}
              />
              <text
                x={0}
                y={3.5}
                textAnchor="middle"
                fill={indicator.color}
                fontSize={10.5}
                fontWeight={600}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                className="pointer-events-none"
              >
                {textLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
