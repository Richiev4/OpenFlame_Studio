import React, { useState } from 'react';
import { ChevronDown, Move, RotateCcw } from 'lucide-react';
import type { Camera } from '../types/flame';

interface BottomCameraBarProps {
  camera: Camera;
  baseCamera: Camera;
  onUpdateCamera: (patch: Partial<Camera>) => void;
  onResetCamera: () => void;
  onResetCamera3D: () => void;
}

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 40;
const LOG_ZOOM_RATIO = Math.log(MAX_ZOOM / MIN_ZOOM);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function zoomToSlider(zoom: number): number {
  const clamped = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  return Math.log(clamped / MIN_ZOOM) / LOG_ZOOM_RATIO;
}

function sliderToZoom(t: number): number {
  const clamped = clamp(t, 0, 1);
  return Number((MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, clamped)).toFixed(3));
}

function normalizeDegrees(deg: number): number {
  let wrapped = ((deg % 360) + 360) % 360;
  if (wrapped > 180) wrapped -= 360;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

interface CompactSliderProps {
  label: string;
  displayValue: string;
  value: number;
  min: number;
  max: number;
  step: number;
  ariaLabel: string;
  onChange: (value: number) => void;
  onDoubleClickReset?: () => void;
}

const CompactSlider: React.FC<CompactSliderProps> = ({
  label,
  displayValue,
  value,
  min,
  max,
  step,
  ariaLabel,
  onChange,
  onDoubleClickReset,
}) => (
  <div className="min-w-0 flex flex-col gap-1">
    <div className="flex items-center justify-between gap-1.5 text-[11px] leading-none">
      <span className="text-slate-400 font-medium truncate">{label}</span>
      <span className="font-mono tabular-nums text-slate-200 shrink-0">
        {displayValue}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel}
      title="Double-click to reset"
      onChange={(e) => {
        const next = parseFloat(e.target.value);
        if (Number.isFinite(next)) {
          onChange(next);
        }
      }}
      onDoubleClick={onDoubleClickReset}
      className="studio-slider w-full"
    />
  </div>
);

export const BottomCameraBar: React.FC<BottomCameraBarProps> = ({
  camera,
  baseCamera,
  onUpdateCamera,
  onResetCamera,
  onResetCamera3D,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const camPitch = camera.camPitch ?? 0;
  const camYaw = camera.camYaw ?? 0;
  const camBank = camera.camBank ?? 0;
  const camZ = camera.camZ ?? 0;
  const camPerspective = camera.camPerspective ?? 0;
  const camDOF = camera.camDOF ?? 0;
  const camZFocus = camera.camZFocus ?? 0;
  const camDOFShape = camera.camDOFShape ?? 'circle';
  const camDOFSides = camera.camDOFSides ?? 6;
  const camDOFExponent = camera.camDOFExponent ?? 2;

  const rotationDeg = Math.round(normalizeDegrees((camera.rotation * 180) / Math.PI));
  const zoomSliderVal = zoomToSlider(camera.zoom);

  const invertedPanX = Object.is(-camera.x, -0) ? 0 : -camera.x;
  const panXMin = Math.min(-5, Math.floor(invertedPanX) - 1);
  const panXMax = Math.max(5, Math.ceil(invertedPanX) + 1);
  const panYMin = Math.min(-5, Math.floor(camera.y) - 1);
  const panYMax = Math.max(5, Math.ceil(camera.y) + 1);

  const has3DActive =
    camPitch !== 0 ||
    camYaw !== 0 ||
    camBank !== 0 ||
    camZ !== 0 ||
    camPerspective !== 0 ||
    camDOF !== 0 ||
    camZFocus !== 0 ||
    camDOFShape !== 'circle';

  const hasCameraChanged =
    Math.abs(camera.x - baseCamera.x) > 1e-4 ||
    Math.abs(camera.y - baseCamera.y) > 1e-4 ||
    Math.abs(camera.zoom - baseCamera.zoom) > 1e-4 ||
    Math.abs(camera.rotation - baseCamera.rotation) > 1e-4 ||
    camPitch !== (baseCamera.camPitch ?? 0) ||
    camYaw !== (baseCamera.camYaw ?? 0) ||
    camBank !== (baseCamera.camBank ?? 0) ||
    camZ !== (baseCamera.camZ ?? 0) ||
    camPerspective !== (baseCamera.camPerspective ?? 0) ||
    camDOF !== (baseCamera.camDOF ?? 0) ||
    camZFocus !== (baseCamera.camZFocus ?? 0) ||
    camDOFShape !== (baseCamera.camDOFShape ?? 'circle') ||
    camDOFSides !== (baseCamera.camDOFSides ?? 6) ||
    camDOFExponent !== (baseCamera.camDOFExponent ?? 2);

  return (
    <section
      aria-label="Camera and 3D controls"
      onPointerDown={(e) => e.stopPropagation()}
      className="shrink-0 bg-[#0e1117] border-t border-[#222834] select-none"
    >
      <div className="px-3.5 py-1.5 flex items-center justify-between gap-3 border-b border-[#1b202b]">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          className="flex items-center gap-1.5 text-left min-w-0 cursor-pointer group"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 group-hover:text-slate-200 transition-transform shrink-0 ${
              collapsed ? '-rotate-90' : ''
            }`}
          />
          <Move className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide text-slate-200 group-hover:text-white whitespace-nowrap">
            Camera &amp; 3D Controls
          </span>
          {has3DActive && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
              title="3D Camera Active"
            />
          )}
          {collapsed && (
            <span className="hidden md:inline-block ml-2 text-[11px] font-mono tabular-nums text-slate-500 truncate">
              {camera.zoom.toFixed(2)}x · ({camera.x.toFixed(2)}, {camera.y.toFixed(2)}) ·{' '}
              {rotationDeg}°
              {has3DActive
                ? ` · Pitch ${Math.round(camPitch)}° · Yaw ${Math.round(camYaw)}°`
                : ''}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onResetCamera3D}
            disabled={!has3DActive}
            title="Reset Pitch, Yaw, Perspective, DOF & Focus Z to flat 2D view"
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-[#141821] hover:bg-[#1a1f2b] disabled:opacity-40 disabled:pointer-events-none text-slate-300 hover:text-slate-100 border border-[#252c3b] rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Reset 3D
          </button>
          <button
            type="button"
            onClick={onResetCamera}
            disabled={!hasCameraChanged}
            title="Reset camera zoom, pan, rotation, and 3D to preset default"
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-[#141821] hover:bg-[#1a1f2b] disabled:opacity-40 disabled:pointer-events-none text-slate-300 hover:text-amber-300 border border-[#252c3b] rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Reset View
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="px-3.5 py-2.5 space-y-2.5 bg-[#0c0f15]">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
            <CompactSlider
              label="Zoom"
              displayValue={`${camera.zoom.toFixed(2)}x`}
              value={zoomSliderVal}
              min={0}
              max={1}
              step={0.002}
              ariaLabel="Camera Zoom"
              onChange={(t) => onUpdateCamera({ zoom: sliderToZoom(t) })}
              onDoubleClickReset={() => onUpdateCamera({ zoom: baseCamera.zoom })}
            />
            <CompactSlider
              label="Pan X"
              displayValue={camera.x.toFixed(2)}
              value={invertedPanX}
              min={panXMin}
              max={panXMax}
              step={0.01}
              ariaLabel="Camera Pan X"
              onChange={(val) =>
                onUpdateCamera({ x: Object.is(-val, -0) ? 0 : -val })
              }
              onDoubleClickReset={() => onUpdateCamera({ x: baseCamera.x })}
            />
            <CompactSlider
              label="Pan Y"
              displayValue={camera.y.toFixed(2)}
              value={camera.y}
              min={panYMin}
              max={panYMax}
              step={0.01}
              ariaLabel="Camera Pan Y"
              onChange={(y) => onUpdateCamera({ y })}
              onDoubleClickReset={() => onUpdateCamera({ y: baseCamera.y })}
            />
            <CompactSlider
              label="Rotate"
              displayValue={`${rotationDeg}°`}
              value={rotationDeg}
              min={-180}
              max={180}
              step={1}
              ariaLabel="Camera Rotation"
              onChange={(deg) =>
                onUpdateCamera({ rotation: (deg * Math.PI) / 180 })
              }
              onDoubleClickReset={() =>
                onUpdateCamera({ rotation: baseCamera.rotation })
              }
            />
          </div>

          <div className="pt-2 border-t border-[#1b202b] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-x-4 gap-y-2">
            <CompactSlider
              label="Pitch"
              displayValue={`${Math.round(camPitch)}°`}
              value={camPitch}
              min={-180}
              max={180}
              step={1}
              ariaLabel="3D Camera Pitch"
              onChange={(next) => onUpdateCamera({ camPitch: next })}
              onDoubleClickReset={() => onUpdateCamera({ camPitch: 0 })}
            />
            <CompactSlider
              label="Yaw"
              displayValue={`${Math.round(camYaw)}°`}
              value={camYaw}
              min={-180}
              max={180}
              step={1}
              ariaLabel="3D Camera Yaw"
              onChange={(next) => onUpdateCamera({ camYaw: next })}
              onDoubleClickReset={() => onUpdateCamera({ camYaw: 0 })}
            />
            <CompactSlider
              label="Bank"
              displayValue={`${Math.round(camBank)}°`}
              value={camBank}
              min={-180}
              max={180}
              step={1}
              ariaLabel="3D Camera Bank"
              onChange={(next) => onUpdateCamera({ camBank: next })}
              onDoubleClickReset={() => onUpdateCamera({ camBank: 0 })}
            />
            <CompactSlider
              label="Cam Z"
              displayValue={camZ.toFixed(2)}
              value={camZ}
              min={-3}
              max={3}
              step={0.05}
              ariaLabel="3D Camera Z Position"
              onChange={(next) => onUpdateCamera({ camZ: next })}
              onDoubleClickReset={() => onUpdateCamera({ camZ: 0 })}
            />
            <CompactSlider
              label="Perspective"
              displayValue={camPerspective.toFixed(2)}
              value={camPerspective}
              min={0}
              max={1}
              step={0.01}
              ariaLabel="3D Camera Perspective"
              onChange={(next) => onUpdateCamera({ camPerspective: next })}
              onDoubleClickReset={() => onUpdateCamera({ camPerspective: 0 })}
            />
            <CompactSlider
              label="Depth of Field"
              displayValue={camDOF.toFixed(2)}
              value={camDOF}
              min={0}
              max={1}
              step={0.01}
              ariaLabel="3D Camera Depth of Field"
              onChange={(next) => onUpdateCamera({ camDOF: next })}
              onDoubleClickReset={() => onUpdateCamera({ camDOF: 0 })}
            />
            <CompactSlider
              label="Focus Z"
              displayValue={camZFocus.toFixed(2)}
              value={camZFocus}
              min={-3}
              max={3}
              step={0.05}
              ariaLabel="3D Camera Focus Z"
              onChange={(next) => onUpdateCamera({ camZFocus: next })}
              onDoubleClickReset={() => onUpdateCamera({ camZFocus: 0 })}
            />
          </div>
        </div>
      )}
    </section>
  );
};
