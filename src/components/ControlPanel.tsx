import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Dices,
  Eye,
  EyeOff,
  FileCode2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { EngineStatus } from '../engine/FlameEngineController';
import { parseFlameXml } from '../engine/flameXml';
import { generateFlame } from '../engine/generators';
import { buildGradientCSS, sampleGradientColor } from '../engine/gradient';
import {
  createDefaultSubFlameConfig,
  FLAME_PRESETS,
  getTransformOverlayColor,
  sanitizeSubFlamePreset,
} from '../engine/presets';
import {
  createDefaultVariationParams,
  createIdentityAffine,
  DEFAULT_VARIATION_PARAMS,
  isParameterizedVariation,
  VARIATION_CATEGORIES,
  VARIATION_DEFINITIONS,
  VARIATION_PARAM_SPECS,
  type VariationParamSpec,
} from '../engine/variations';
import { DEFAULT_SOLID_SHADING_SETTINGS } from '../engine/FlameRenderer';
import { isPostProcessIdentity } from '../engine/postProcess';
import type {
  AffineMatrix,
  BokehShape,
  Camera,
  ColoringMode,
  GradientStop,
  ParameterizedVariationId,
  PostProcessSettings,
  RenderBackend,
  RenderStats,
  ShadingMode3D,
  SolidShadingSettings,
  SubFlameColorMode,
  SubFlameConfig,
  ToneMapping,
  Transform,
  VariationId,
  VariationParams,
} from '../types/flame';
import { GradientEditor } from './GradientEditor';
import { ToneCurveEditor } from './ToneCurveEditor';

interface ControlPanelProps {
  transforms: readonly Transform[];
  finalTransforms: readonly Transform[];
  selectedTransformId: string | null;
  camera: Camera;
  toneMapping: ToneMapping;
  postProcess: PostProcessSettings;
  gradientStops: readonly GradientStop[];
  gradientLUT: Uint8ClampedArray;
  transparentBackground: boolean;
  renderStats: RenderStats;
  engineStatus?: EngineStatus;
  onChangeRenderBackend?: (backend: RenderBackend) => void;
  denoiseEnabled: boolean;
  denoiseStrength: number;
  onTogglePause: () => void;
  onChangeTargetSamples: (targetSamples: number) => void;
  onToggleDenoise: (enabled: boolean) => void;
  onChangeDenoiseStrength: (strength: number) => void;
  onDenoiseNow: () => void;
  onSelectTransform: (id: string) => void;
  onAddFinalTransform: () => void;
  onDeleteFinalTransform: (id: string) => void;
  onToggleFinalTransformEnabled: (id: string) => void;
  onMoveFinalTransform: (id: string, direction: 'up' | 'down') => void;
  onAddTransform: () => void;
  onApplySymmetry: (order: number, bilateral: boolean) => void;
  onDeleteTransform: (id: string) => void;
  onUpdateTransform: (id: string, patch: Partial<Transform>) => void;
  onRotateTransform: (id: string, deltaDegrees: number) => void;
  onUpdateVariation: (id: string, variationId: VariationId, value: number) => void;
  onQuickSwapVariation: (id: string, variationId: VariationId) => void;
  onUpdateSubFlameConfig: (id: string, patch: Partial<SubFlameConfig>) => void;
  onUpdateVariationParam: <K extends ParameterizedVariationId>(
    id: string,
    variationId: K,
    paramKey: keyof VariationParams[K],
    value: number
  ) => void;
  onResetVariationParams: (
    id: string,
    variationId: ParameterizedVariationId
  ) => void;
  onZeroVariations: (id: string) => void;
  onUpdatePostTransform: (id: string, patch: Partial<AffineMatrix>) => void;
  onRotatePostTransform: (id: string, deltaDegrees: number) => void;
  onResetPostTransform: (id: string) => void;
  onUpdateCamera: (patch: Partial<Camera>) => void;
  onResetCamera3D: () => void;
  shading3D: SolidShadingSettings;
  onUpdateShading3D: (patch: Partial<SolidShadingSettings>) => void;
  onResetShading3D: () => void;
  onUpdateToneMapping: (patch: Partial<ToneMapping>) => void;
  onUpdatePostProcess: (patch: Partial<PostProcessSettings>) => void;
  onResetPostProcess: () => void;
  onChangeGradientStops: (stops: GradientStop[]) => void;
  coloringMode: ColoringMode;
  colorScale: number;
  onChangeColoringMode: (mode: ColoringMode) => void;
  onChangeColorScale: (scale: number) => void;
  onSpreadTransformColors: () => void;
  onToggleTransparentBackground: (value: boolean) => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onDoubleClickReset?: () => void;
  onRemove?: () => void;
  decimals?: number;
  unit?: string;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onDoubleClickReset,
  onRemove,
  decimals = 2,
  unit = '',
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-300 font-medium truncate">{label}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="font-mono tabular-nums text-slate-400">
          {value.toFixed(decimals)}
          {unit}
        </span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            title={`Remove ${label}`}
            aria-label={`Remove ${label}`}
            className="p-0.5 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-950/60 transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      onDoubleClick={onDoubleClickReset}
      className="studio-slider w-full"
    />
  </div>
);

interface VariationParamSubPanelProps {
  transformId: string;
  variationId: ParameterizedVariationId;
  allParams: VariationParams;
  onUpdateVariationParam: ControlPanelProps['onUpdateVariationParam'];
  onReset: () => void;
}

function renderParamFields<K extends ParameterizedVariationId>(
  transformId: string,
  variationId: K,
  params: VariationParams[K],
  onUpdateVariationParam: ControlPanelProps['onUpdateVariationParam']
) {
  const specs = VARIATION_PARAM_SPECS[variationId] as readonly VariationParamSpec<K>[];
  const defaults = DEFAULT_VARIATION_PARAMS[variationId];

  return specs.map((spec) => {
    const val = Number(params[spec.key]);
    const defVal = Number(defaults[spec.key]);
    return (
      <div key={spec.key} className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-400">{spec.label}</span>
          <span className="font-mono tabular-nums text-slate-300">
            {val.toFixed(spec.decimals)}
          </span>
        </div>
        <input
          type="range"
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={val}
          onChange={(e) => {
            const next = parseFloat(e.target.value);
            if (Number.isFinite(next)) {
              onUpdateVariationParam(transformId, variationId, spec.key, next);
            }
          }}
          onDoubleClick={() =>
            onUpdateVariationParam(transformId, variationId, spec.key, defVal)
          }
          className="studio-slider w-full"
        />
      </div>
    );
  });
}

const VariationParamSubPanel: React.FC<VariationParamSubPanelProps> = ({
  transformId,
  variationId,
  allParams,
  onUpdateVariationParam,
  onReset,
}) => {
  const isTwoCol =
    variationId === 'mobius' ||
    variationId === 'crop' ||
    variationId === 'lazysusan' ||
    variationId === 'wedge_julia' ||
    variationId === 'waves2_3d' ||
    variationId === 'supershape3d';

  let fields: React.ReactNode;
  switch (variationId) {
    case 'julian':
      fields = renderParamFields(transformId, 'julian', allParams.julian, onUpdateVariationParam);
      break;
    case 'juliascope':
      fields = renderParamFields(
        transformId,
        'juliascope',
        allParams.juliascope,
        onUpdateVariationParam
      );
      break;
    case 'curl':
      fields = renderParamFields(transformId, 'curl', allParams.curl, onUpdateVariationParam);
      break;
    case 'curl3d':
      fields = renderParamFields(transformId, 'curl3d', allParams.curl3d, onUpdateVariationParam);
      break;
    case 'waves2':
      fields = renderParamFields(transformId, 'waves2', allParams.waves2, onUpdateVariationParam);
      break;
    case 'ngon':
      fields = renderParamFields(transformId, 'ngon', allParams.ngon, onUpdateVariationParam);
      break;
    case 'mobius':
      fields = renderParamFields(transformId, 'mobius', allParams.mobius, onUpdateVariationParam);
      break;
    case 'splits':
      fields = renderParamFields(transformId, 'splits', allParams.splits, onUpdateVariationParam);
      break;
    case 'pie':
      fields = renderParamFields(transformId, 'pie', allParams.pie, onUpdateVariationParam);
      break;
    case 'rectangles':
      fields = renderParamFields(
        transformId,
        'rectangles',
        allParams.rectangles,
        onUpdateVariationParam
      );
      break;
    case 'fan2':
      fields = renderParamFields(transformId, 'fan2', allParams.fan2, onUpdateVariationParam);
      break;
    case 'rings2':
      fields = renderParamFields(transformId, 'rings2', allParams.rings2, onUpdateVariationParam);
      break;
    case 'perspective':
      fields = renderParamFields(
        transformId,
        'perspective',
        allParams.perspective,
        onUpdateVariationParam
      );
      break;
    case 'bwraps':
      fields = renderParamFields(transformId, 'bwraps', allParams.bwraps, onUpdateVariationParam);
      break;
    case 'hypertile1':
      fields = renderParamFields(
        transformId,
        'hypertile1',
        allParams.hypertile1,
        onUpdateVariationParam
      );
      break;
    case 'hypertile2':
      fields = renderParamFields(
        transformId,
        'hypertile2',
        allParams.hypertile2,
        onUpdateVariationParam
      );
      break;
    case 'crop':
      fields = renderParamFields(transformId, 'crop', allParams.crop, onUpdateVariationParam);
      break;
    case 'lazysusan':
      fields = renderParamFields(
        transformId,
        'lazysusan',
        allParams.lazysusan,
        onUpdateVariationParam
      );
      break;
    case 'wedge':
      fields = renderParamFields(transformId, 'wedge', allParams.wedge, onUpdateVariationParam);
      break;
    case 'wedge_julia':
      fields = renderParamFields(
        transformId,
        'wedge_julia',
        allParams.wedge_julia,
        onUpdateVariationParam
      );
      break;
    case 'whorl':
      fields = renderParamFields(transformId, 'whorl', allParams.whorl, onUpdateVariationParam);
      break;
    case 'auger':
      fields = renderParamFields(transformId, 'auger', allParams.auger, onUpdateVariationParam);
      break;
    case 'flower':
      fields = renderParamFields(transformId, 'flower', allParams.flower, onUpdateVariationParam);
      break;
    case 'escher':
      fields = renderParamFields(transformId, 'escher', allParams.escher, onUpdateVariationParam);
      break;
    case 'flux':
      fields = renderParamFields(transformId, 'flux', allParams.flux, onUpdateVariationParam);
      break;
    case 'torus3d':
      fields = renderParamFields(transformId, 'torus3d', allParams.torus3d, onUpdateVariationParam);
      break;
    case 'julian3d':
      fields = renderParamFields(
        transformId,
        'julian3d',
        allParams.julian3d,
        onUpdateVariationParam
      );
      break;
    case 'juliascope3d':
      fields = renderParamFields(
        transformId,
        'juliascope3d',
        allParams.juliascope3d,
        onUpdateVariationParam
      );
      break;
    case 'julia3dz':
      fields = renderParamFields(
        transformId,
        'julia3dz',
        allParams.julia3dz,
        onUpdateVariationParam
      );
      break;
    case 'mandelbulb':
      fields = renderParamFields(
        transformId,
        'mandelbulb',
        allParams.mandelbulb,
        onUpdateVariationParam
      );
      break;
    case 'menger_sponge':
      fields = renderParamFields(
        transformId,
        'menger_sponge',
        allParams.menger_sponge,
        onUpdateVariationParam
      );
      break;
    case 'sierpinski3d':
      fields = renderParamFields(
        transformId,
        'sierpinski3d',
        allParams.sierpinski3d,
        onUpdateVariationParam
      );
      break;
    case 'supershape3d':
      fields = renderParamFields(
        transformId,
        'supershape3d',
        allParams.supershape3d,
        onUpdateVariationParam
      );
      break;
    case 'helix3d':
      fields = renderParamFields(
        transformId,
        'helix3d',
        allParams.helix3d,
        onUpdateVariationParam
      );
      break;
    case 'mobius_strip':
      fields = renderParamFields(
        transformId,
        'mobius_strip',
        allParams.mobius_strip,
        onUpdateVariationParam
      );
      break;
    case 'primitives3d':
      fields = renderParamFields(
        transformId,
        'primitives3d',
        allParams.primitives3d,
        onUpdateVariationParam
      );
      break;
    case 'waves2_3d':
      fields = renderParamFields(
        transformId,
        'waves2_3d',
        allParams.waves2_3d,
        onUpdateVariationParam
      );
      break;
    case 'splits3d':
      fields = renderParamFields(
        transformId,
        'splits3d',
        allParams.splits3d,
        onUpdateVariationParam
      );
      break;
  }

  return (
    <div className="mt-1.5 ml-2.5 pl-2.5 pr-2 py-2 bg-[#0c0f15] border-l-2 border-amber-500/40 rounded-r space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
          Parameters
        </span>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-[#161b26] hover:bg-[#1f2635] text-slate-300 hover:text-slate-100 border border-[#262e3f] rounded transition-colors cursor-pointer"
        >
          <RotateCcw className="w-2.5 h-2.5" />
          Reset Params
        </button>
      </div>

      <div className={isTwoCol ? 'grid grid-cols-2 gap-x-2.5 gap-y-2' : 'space-y-2'}>
        {fields}
      </div>
    </div>
  );
};

const SUBFLAME_COLOR_MODES: ReadonlyArray<{
  id: SubFlameColorMode;
  label: string;
}> = [
  { id: 'parent', label: 'Parent' },
  { id: 'blend', label: 'Blend' },
  { id: 'subflame', label: 'SubFlame Palette' },
];

const CUSTOM_SUBFLAME_PRESET_VALUE = '__custom_subflame__';

interface SubFlameSettingsSubPanelProps {
  transformId: string;
  config: SubFlameConfig;
  onUpdateSubFlameConfig: ControlPanelProps['onUpdateSubFlameConfig'];
}

const SubFlameSettingsSubPanel: React.FC<SubFlameSettingsSubPanelProps> = ({
  transformId,
  config,
  onUpdateSubFlameConfig,
}) => {
  const [xmlEditorOpen, setXmlEditorOpen] = useState(false);
  const [xmlDraft, setXmlDraft] = useState('');
  const [xmlError, setXmlError] = useState<string | null>(null);

  const matchingBuiltIn = FLAME_PRESETS.find((p) => p.id === config.preset.id);
  const selectValue = matchingBuiltIn ? matchingBuiltIn.id : CUSTOM_SUBFLAME_PRESET_VALUE;
  const childGradientCSS = useMemo(
    () => buildGradientCSS(config.preset.gradientStops),
    [config.preset.gradientStops]
  );

  const handleSelectBuiltIn = (presetId: string) => {
    const found = FLAME_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    onUpdateSubFlameConfig(transformId, {
      preset: sanitizeSubFlamePreset(found),
    });
  };

  const handleRollRandom = () => {
    const generated = generateFlame('random-all');
    onUpdateSubFlameConfig(transformId, {
      preset: sanitizeSubFlamePreset(generated),
    });
  };

  const handleLoadXml = () => {
    try {
      const parsed = parseFlameXml(xmlDraft);
      const first = parsed[0];
      if (!first) {
        setXmlError('No valid <flame> found in XML.');
        return;
      }
      onUpdateSubFlameConfig(transformId, {
        preset: sanitizeSubFlamePreset(first),
      });
      setXmlError(null);
      setXmlDraft('');
      setXmlEditorOpen(false);
    } catch (err) {
      setXmlError(err instanceof Error ? err.message : 'Failed to parse .flame XML.');
    }
  };

  return (
    <div className="mt-2 ml-2 pl-2.5 pr-2 py-2.5 bg-[#0c0f15] border-l-2 border-sky-500/50 rounded-r space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/90">
          SubFlame Settings
        </span>
        <span
          className="h-2 w-12 rounded-sm border border-black/50 shrink-0"
          style={{ background: childGradientCSS }}
          title={`SubFlame palette: ${config.preset.name}`}
        />
      </div>

      <div className="space-y-1.5">
        <label className="block text-[11px] text-slate-400">
          Source Flame
          <select
            aria-label="SubFlame source preset"
            value={selectValue}
            onChange={(e) => handleSelectBuiltIn(e.target.value)}
            className="mt-1 w-full bg-[#121620] hover:bg-[#161b26] border border-[#252c3b] focus:border-sky-500/60 rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none cursor-pointer"
          >
            {!matchingBuiltIn && (
              <option value={CUSTOM_SUBFLAME_PRESET_VALUE} disabled>
                {config.preset.name}
              </option>
            )}
            {FLAME_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleRollRandom}
            className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-medium bg-[#161b26] hover:bg-[#1f2635] text-slate-200 border border-[#262e3f] rounded transition-colors cursor-pointer"
          >
            <Dices className="w-3 h-3 text-sky-400 shrink-0" />
            <span className="truncate">Roll Random SubFlame</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setXmlEditorOpen((open) => !open);
              setXmlError(null);
            }}
            className={`inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-medium border rounded transition-colors cursor-pointer ${
              xmlEditorOpen
                ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                : 'bg-[#161b26] hover:bg-[#1f2635] text-slate-200 border-[#262e3f]'
            }`}
          >
            <FileCode2 className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="truncate">Paste .flame XML</span>
          </button>
        </div>

        {xmlEditorOpen && (
          <div className="p-2 bg-[#090c11] border border-[#252c3b] rounded space-y-1.5">
            <textarea
              rows={4}
              value={xmlDraft}
              onChange={(e) => {
                setXmlDraft(e.target.value);
                if (xmlError) setXmlError(null);
              }}
              placeholder="Paste <flame>...</flame> XML here..."
              aria-label="SubFlame XML input"
              className="w-full bg-[#0e121a] border border-[#252c3b] focus:border-sky-500/60 rounded p-1.5 font-mono text-[10px] text-slate-200 placeholder:text-slate-600 focus:outline-none resize-y"
            />
            {xmlError && (
              <p className="text-[10px] text-rose-300 leading-snug">{xmlError}</p>
            )}
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setXmlEditorOpen(false);
                  setXmlError(null);
                }}
                className="px-2 py-0.5 text-[10px] font-medium bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 border border-[#262e3f] rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={xmlDraft.trim().length === 0}
                onClick={handleLoadXml}
                className="px-2 py-0.5 text-[10px] font-semibold bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:pointer-events-none text-[#090b0f] rounded cursor-pointer"
              >
                Load XML
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="block text-[11px] text-slate-400">Color Mode</span>
        <div className="grid grid-cols-3 gap-1">
          {SUBFLAME_COLOR_MODES.map((mode) => {
            const active = config.colorMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() =>
                  onUpdateSubFlameConfig(transformId, { colorMode: mode.id })
                }
                className={`px-1.5 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer leading-tight ${
                  active
                    ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                    : 'bg-[#141821] hover:bg-[#1a1f2b] border-[#252c3b] text-slate-300'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 pt-0.5">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">SubFlame Scale</span>
            <span className="font-mono tabular-nums text-slate-300">
              {config.scale.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={3.0}
            step={0.01}
            value={config.scale}
            aria-label="SubFlame Scale"
            onChange={(e) => {
              const next = parseFloat(e.target.value);
              if (Number.isFinite(next)) {
                onUpdateSubFlameConfig(transformId, { scale: next });
              }
            }}
            onDoubleClick={() => onUpdateSubFlameConfig(transformId, { scale: 1.0 })}
            className="studio-slider w-full"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Offset X</span>
            <span className="font-mono tabular-nums text-slate-300">
              {config.offsetX.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={-2.0}
            max={2.0}
            step={0.01}
            value={config.offsetX}
            aria-label="SubFlame Offset X"
            onChange={(e) => {
              const next = parseFloat(e.target.value);
              if (Number.isFinite(next)) {
                onUpdateSubFlameConfig(transformId, { offsetX: next });
              }
            }}
            onDoubleClick={() => onUpdateSubFlameConfig(transformId, { offsetX: 0.0 })}
            className="studio-slider w-full"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Offset Y</span>
            <span className="font-mono tabular-nums text-slate-300">
              {config.offsetY.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={-2.0}
            max={2.0}
            step={0.01}
            value={config.offsetY}
            aria-label="SubFlame Offset Y"
            onChange={(e) => {
              const next = parseFloat(e.target.value);
              if (Number.isFinite(next)) {
                onUpdateSubFlameConfig(transformId, { offsetY: next });
              }
            }}
            onDoubleClick={() => onUpdateSubFlameConfig(transformId, { offsetY: 0.0 })}
            className="studio-slider w-full"
          />
        </div>
      </div>
    </div>
  );
};

const AFFINE_KEYS: ReadonlyArray<keyof AffineMatrix> = ['a', 'b', 'c', 'd', 'e', 'f'];

const TRIANGLE_ROTATION_STEPS: ReadonlyArray<{ label: string; delta: number }> = [
  { label: '-90°', delta: -90 },
  { label: '-15°', delta: -15 },
  { label: '+15°', delta: 15 },
  { label: '+90°', delta: 90 },
];

const HARD_STOP_PRESETS: ReadonlyArray<{ label: string; samples: number; title: string }> = [
  { label: '5M', samples: 5_000_000, title: 'Stop at 5,000,000 samples' },
  { label: '25M', samples: 25_000_000, title: 'Stop at 25,000,000 samples' },
  { label: '50M', samples: 50_000_000, title: 'Stop at 50,000,000 samples' },
  { label: '100M', samples: 100_000_000, title: 'Stop at 100,000,000 samples' },
  { label: '∞', samples: 0, title: 'Unlimited (no hard stop)' },
];

function formatSampleShort(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}k`;
  }
  return `${count}`;
}

function formatTargetMillions(samples: number): string {
  if (samples <= 0) return '';
  const millions = samples / 1_000_000;
  return Number.isInteger(millions) ? String(millions) : Number(millions.toFixed(2)).toString();
}

const GENERIC_TRANSFORM_NAME_RE = /^(?:Transform|FX)\s+\d+$/i;

const VARIATION_GROUPS_BY_CATEGORY = VARIATION_CATEGORIES.map((category) => ({
  category,
  items: VARIATION_DEFINITIONS.filter((v) => v.category === category),
}));

const CUSTOM_BLEND_VALUE = '__custom_blend__';
const EMPTY_VARIATION_VALUE = '__empty__';

function getTransformDisplayName(transform: Transform): string {
  const customName = transform.name?.trim();
  if (customName && !GENERIC_TRANSFORM_NAME_RE.test(customName)) {
    return customName;
  }

  const active = VARIATION_DEFINITIONS.map((def) => ({
    label: def.label,
    weight: transform.variationWeights[def.id] ?? 0,
  }))
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  if (active.length === 0) {
    return 'Empty Transform';
  }
  if (active.length === 1) {
    return active[0].label;
  }
  if (active.length === 2) {
    return `${active[0].label} + ${active[1].label}`;
  }
  return `${active[0].label} + ${active[1].label} (+${active.length - 2})`;
}

function getQuickSwapSelectValue(transform: Transform): string {
  const nonZero = VARIATION_DEFINITIONS.filter(
    (def) => (transform.variationWeights[def.id] ?? 0) !== 0
  );
  if (nonZero.length === 0) {
    return EMPTY_VARIATION_VALUE;
  }
  if (nonZero.length === 1) {
    return nonZero[0].id;
  }
  return CUSTOM_BLEND_VALUE;
}

interface TransformPropertiesBodyProps {
  transform: Transform;
  isFinal?: boolean;
  finalIndex?: number;
  finalCount?: number;
  gradientCSS: string;
  gradientLUT: Uint8ClampedArray;
  onUpdateTransform: (id: string, patch: Partial<Transform>) => void;
  onRotateTransform: (id: string, deltaDegrees: number) => void;
}

const TransformPropertiesBody: React.FC<TransformPropertiesBodyProps> = ({
  transform,
  isFinal = false,
  finalIndex = 0,
  finalCount = 0,
  gradientCSS,
  gradientLUT,
  onUpdateTransform,
  onRotateTransform,
}) => (
  <div className="pt-2.5 mt-1.5 border-t border-[#222938] space-y-3">
    {isFinal ? (
      <div className="px-2 py-1.5 rounded bg-[#0e1118] border border-amber-500/25 flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400 leading-snug">
          {transform.enabled !== false
            ? `Stage ${finalIndex + 1} of ${finalCount} — warps plotted points without mutating feedback state`
            : `Stage ${finalIndex + 1} muted — click the eye icon to re-enable`}
        </span>
      </div>
    ) : (
      <SliderRow
        label="Weight"
        value={transform.weight}
        min={0.05}
        max={2.5}
        step={0.01}
        onChange={(weight) => onUpdateTransform(transform.id, { weight })}
      />
    )}

    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300 font-medium">Color Index</span>
        <div className="flex items-center gap-2">
          <span
            className="w-3.5 h-3.5 rounded-[2px] border border-white/20"
            style={{
              backgroundColor: sampleGradientColor(gradientLUT, transform.colorIndex),
            }}
          />
          <span className="font-mono tabular-nums text-slate-400">
            {transform.colorIndex.toFixed(2)}
          </span>
        </div>
      </div>
      <div
        className="h-2 w-full rounded-sm border border-[#2a3242]"
        style={{ background: gradientCSS }}
      />
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={transform.colorIndex}
        onChange={(e) =>
          onUpdateTransform(transform.id, {
            colorIndex: parseFloat(e.target.value),
          })
        }
        className="studio-slider w-full"
      />
    </div>

    <SliderRow
      label="Color Speed"
      value={transform.colorSpeed ?? 0.5}
      min={-1}
      max={1}
      step={0.01}
      decimals={2}
      onChange={(colorSpeed) => onUpdateTransform(transform.id, { colorSpeed })}
      onDoubleClickReset={() => onUpdateTransform(transform.id, { colorSpeed: 0.5 })}
    />

    <div className="space-y-2 pt-0.5">
      <span className="block text-[11px] font-medium text-slate-400">
        Affine Coefficients
      </span>
      <div className="grid grid-cols-3 gap-1.5">
        {AFFINE_KEYS.map((key) => (
          <label
            key={key}
            className="flex items-center bg-[#0e1118] border border-[#252c3b] focus-within:border-amber-500/60 rounded px-2 py-1"
          >
            <span className="text-[11px] font-mono text-slate-500 uppercase mr-1.5">
              {key}
            </span>
            <input
              type="number"
              step={0.01}
              value={Number(transform[key].toFixed(3))}
              onChange={(e) => {
                const parsed = parseFloat(e.target.value);
                if (Number.isFinite(parsed)) {
                  onUpdateTransform(transform.id, { [key]: parsed });
                }
              }}
              className="w-full bg-transparent text-right font-mono tabular-nums text-xs text-slate-200 focus:outline-none"
            />
          </label>
        ))}
      </div>
    </div>

    <div className="space-y-1.5">
      <span className="block text-[11px] font-medium text-slate-400">
        Rotate Triangle
      </span>
      <div className="grid grid-cols-4 gap-1.5">
        {TRIANGLE_ROTATION_STEPS.map((step) => (
          <button
            key={step.label}
            type="button"
            onClick={() => onRotateTransform(transform.id, step.delta)}
            title={`Rotate triangle ${step.label} around origin O`}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-mono bg-[#0e1118] hover:bg-[#1a1f2b] text-slate-300 hover:text-amber-300 border border-[#252c3b] rounded transition-colors cursor-pointer"
          >
            {step.delta < 0 ? (
              <RotateCw className="w-2.5 h-2.5 text-slate-500" />
            ) : (
              <RotateCcw className="w-2.5 h-2.5 text-slate-500" />
            )}
            {step.label}
          </button>
        ))}
      </div>
    </div>
  </div>
);

type SectionId =
  | 'viewportRender'
  | 'camera3d'
  | 'shading3d'
  | 'transforms'
  | 'finalTransforms'
  | 'postTransform'
  | 'variations'
  | 'gradient'
  | 'toneMapping'
  | 'postProcess';

const ALL_SECTION_IDS: readonly SectionId[] = [
  'viewportRender',
  'camera3d',
  'shading3d',
  'transforms',
  'finalTransforms',
  'postTransform',
  'variations',
  'gradient',
  'toneMapping',
  'postProcess',
];

const DEFAULT_OPEN_SECTIONS: Record<SectionId, boolean> = {
  viewportRender: false,
  camera3d: false,
  shading3d: false,
  transforms: true,
  finalTransforms: false,
  postTransform: false,
  variations: true,
  gradient: false,
  toneMapping: false,
  postProcess: false,
};

interface CollapsibleSectionProps {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  bodyClassName?: string;
  sectionClassName?: string;
  children: React.ReactNode;
}

const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  isOpen,
  onToggle,
  badge,
  actions,
  bodyClassName = 'space-y-3',
  sectionClassName = '',
  children,
}) => (
  <section className={sectionClassName}>
    <div
      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
        isOpen ? 'bg-[#12161e]/55' : 'hover:bg-[#141822]/70'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex items-center gap-1.5 text-left min-w-0 flex-1 cursor-pointer group"
      >
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 group-hover:text-slate-200 transition-transform shrink-0 ${
            isOpen ? '' : '-rotate-90'
          }`}
        />
        <h2 className="text-xs font-semibold tracking-wide text-slate-200 group-hover:text-white truncate">
          {title}
        </h2>
        {badge && <div className="flex items-center gap-1.5 min-w-0 shrink-0">{badge}</div>}
      </button>
      {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
    {isOpen && <div className={`px-3.5 pb-3.5 pt-1 ${bodyClassName}`}>{children}</div>}
  </section>
);

export const ControlPanel: React.FC<ControlPanelProps> = ({
  transforms,
  finalTransforms,
  selectedTransformId,
  camera,
  toneMapping,
  postProcess,
  gradientStops,
  gradientLUT,
  transparentBackground,
  renderStats,
  denoiseEnabled,
  denoiseStrength,
  onTogglePause,
  onChangeTargetSamples,
  onToggleDenoise,
  onChangeDenoiseStrength,
  onDenoiseNow,
  onSelectTransform,
  onAddFinalTransform,
  onDeleteFinalTransform,
  onToggleFinalTransformEnabled,
  onMoveFinalTransform,
  onAddTransform,
  onApplySymmetry,
  onDeleteTransform,
  onUpdateTransform,
  onRotateTransform,
  onUpdateVariation,
  onQuickSwapVariation,
  onUpdateSubFlameConfig,
  onUpdateVariationParam,
  onResetVariationParams,
  onZeroVariations,
  onUpdatePostTransform,
  onRotatePostTransform,
  onResetPostTransform,
  onUpdateCamera,
  onResetCamera3D,
  shading3D,
  onUpdateShading3D,
  onResetShading3D,
  onUpdateToneMapping,
  onUpdatePostProcess,
  onResetPostProcess,
  onChangeGradientStops,
  coloringMode,
  colorScale,
  onChangeColoringMode,
  onChangeColorScale,
  onSpreadTransformColors,
  onToggleTransparentBackground,
  engineStatus,
  onChangeRenderBackend,
}) => {
  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>(
    () => ({ ...DEFAULT_OPEN_SECTIONS })
  );

  const toggleSection = (id: SectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setSectionOpen = (id: SectionId, open: boolean) => {
    setOpenSections((prev) => (prev[id] === open ? prev : { ...prev, [id]: open }));
  };

  const anySectionOpen = ALL_SECTION_IDS.some((id) => openSections[id]);

  const handleToggleAllSections = () => {
    const nextOpen = !anySectionOpen;
    setOpenSections(
      ALL_SECTION_IDS.reduce(
        (acc, id) => {
          acc[id] = nextOpen;
          return acc;
        },
        {} as Record<SectionId, boolean>
      )
    );
  };

  const [customTargetInput, setCustomTargetInput] = useState<string>(() =>
    formatTargetMillions(renderStats.targetSamples)
  );
  const [isEditingCustomTarget, setIsEditingCustomTarget] = useState(false);

  useEffect(() => {
    if (!isEditingCustomTarget) {
      setCustomTargetInput(formatTargetMillions(renderStats.targetSamples));
    }
  }, [renderStats.targetSamples, isEditingCustomTarget]);

  const commitCustomTarget = () => {
    const trimmed = customTargetInput.trim();
    if (trimmed === '' || trimmed === '0') {
      onChangeTargetSamples(0);
      setCustomTargetInput('');
      return;
    }
    const parsed = parseFloat(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      const clampedMillions = Math.min(10_000, Math.max(0.1, parsed));
      const nextSamples = Math.round(clampedMillions * 1_000_000);
      onChangeTargetSamples(nextSamples);
      setCustomTargetInput(formatTargetMillions(nextSamples));
    } else {
      setCustomTargetInput(formatTargetMillions(renderStats.targetSamples));
    }
  };

  const renderProgress =
    renderStats.targetSamples > 0
      ? Math.min(100, (renderStats.totalSamples / renderStats.targetSamples) * 100)
      : 0;
  const [pinnedVariationsByTx, setPinnedVariationsByTx] = useState<
    Record<string, VariationId[]>
  >({});
  const [variationsMenuOpen, setVariationsMenuOpen] = useState(false);
  const [variationSearch, setVariationSearch] = useState('');

  const [symmetryPopoverOpen, setSymmetryPopoverOpen] = useState(false);
  const [symmetryOrder, setSymmetryOrder] = useState(4);
  const [symmetryBilateral, setSymmetryBilateral] = useState(false);
  const symmetryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const symmetryPopoverRef = useRef<HTMLDivElement | null>(null);
  const [renamingTransformId, setRenamingTransformId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [expandedPropsByTx, setExpandedPropsByTx] = useState<Record<string, boolean>>({});

  const toggleTransformProps = (txId: string, currentlyOpen: boolean) => {
    setExpandedPropsByTx((prev) => ({
      ...prev,
      [txId]: !currentlyOpen,
    }));
  };

  useEffect(() => {
    if (!symmetryPopoverOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        symmetryPopoverRef.current?.contains(target) ||
        symmetryTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setSymmetryPopoverOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSymmetryPopoverOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [symmetryPopoverOpen]);

  useEffect(() => {
    if (!variationsMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVariationsMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [variationsMenuOpen]);

  const gradientCSS = useMemo(() => buildGradientCSS(gradientStops), [gradientStops]);

  const selectedFinalIndex = finalTransforms.findIndex(
    (t) => t.id === selectedTransformId
  );
  const isFinalSelected = selectedFinalIndex !== -1;

  const selectedTransform = isFinalSelected
    ? finalTransforms[selectedFinalIndex]
    : transforms.find((t) => t.id === selectedTransformId) ?? transforms[0] ?? null;

  const pinnedIds = selectedTransform
    ? pinnedVariationsByTx[selectedTransform.id] ?? []
    : [];

  const visibleVariations = selectedTransform
    ? VARIATION_DEFINITIONS.filter(
        (v) =>
          selectedTransform.variationWeights[v.id] !== 0 || pinnedIds.includes(v.id)
      )
    : [];

  const availableVariations = selectedTransform
    ? VARIATION_DEFINITIONS.filter(
        (v) => !visibleVariations.some((active) => active.id === v.id)
      )
    : [];

  const groupedAvailableVariations = useMemo(() => {
    const query = variationSearch.trim().toLowerCase();
    const filtered = query
      ? availableVariations.filter(
          (v) =>
            v.label.toLowerCase().includes(query) ||
            v.id.toLowerCase().includes(query) ||
            v.category.toLowerCase().includes(query)
        )
      : availableVariations;

    return VARIATION_CATEGORIES.map((category) => ({
      category,
      items: filtered.filter((v) => v.category === category),
    })).filter((group) => group.items.length > 0);
  }, [availableVariations, variationSearch]);

  const resolvedVariationParams: VariationParams = useMemo(
    () =>
      selectedTransform?.variationParams
        ? selectedTransform.variationParams
        : createDefaultVariationParams(),
    [selectedTransform?.variationParams]
  );

  const resolvedSubFlameConfig: SubFlameConfig = useMemo(
    () =>
      selectedTransform?.subflameConfig
        ? selectedTransform.subflameConfig
        : createDefaultSubFlameConfig(),
    [selectedTransform?.subflameConfig]
  );

  const postMatrix: AffineMatrix =
    selectedTransform?.postTransform ?? createIdentityAffine();

  const pinVariation = (txId: string, variationId: VariationId) => {
    setPinnedVariationsByTx((prev) => {
      const current = prev[txId] ?? [];
      if (current.includes(variationId)) return prev;
      return { ...prev, [txId]: [...current, variationId] };
    });
  };

  const handleAddVariation = (txId: string, variationId: VariationId) => {
    pinVariation(txId, variationId);
    onUpdateVariation(txId, variationId, 0.5);
    setVariationSearch('');
  };

  const handleRemoveVariation = (txId: string, variationId: VariationId) => {
    setPinnedVariationsByTx((prev) => {
      const current = prev[txId];
      if (!current || !current.includes(variationId)) return prev;
      const filtered = current.filter((id) => id !== variationId);
      if (filtered.length === 0) {
        const next = { ...prev };
        delete next[txId];
        return next;
      }
      return { ...prev, [txId]: filtered };
    });
    onUpdateVariation(txId, variationId, 0);
  };

  const handleZeroAll = (txId: string) => {
    setPinnedVariationsByTx((prev) => {
      if (!(txId in prev)) return prev;
      const next = { ...prev };
      delete next[txId];
      return next;
    });
    onZeroVariations(txId);
  };

  const handleQuickSwap = (txId: string, value: string) => {
    if (value === CUSTOM_BLEND_VALUE || value === EMPTY_VARIATION_VALUE) return;
    setPinnedVariationsByTx((prev) => {
      if (!(txId in prev)) return prev;
      const next = { ...prev };
      delete next[txId];
      return next;
    });
    onQuickSwapVariation(txId, value as VariationId);
  };

  const startRenamingTransform = (tx: Transform) => {
    const existingCustom = tx.name?.trim();
    setRenamingTransformId(tx.id);
    setRenameDraft(
      existingCustom && !GENERIC_TRANSFORM_NAME_RE.test(existingCustom)
        ? existingCustom
        : ''
    );
  };

  const commitRenameTransform = (txId: string) => {
    const trimmed = renameDraft.trim().slice(0, 60);
    onUpdateTransform(txId, { name: trimmed.length > 0 ? trimmed : undefined });
    setRenamingTransformId(null);
    setRenameDraft('');
  };

  const cancelRenameTransform = () => {
    setRenamingTransformId(null);
    setRenameDraft('');
  };

  const handleTogglePostTransform = (tx: Transform) => {
    const nextEnabled = !tx.postTransformEnabled;
    if (nextEnabled) {
      setSectionOpen('postTransform', true);
    }
    onUpdateTransform(tx.id, {
      postTransformEnabled: nextEnabled,
      postTransform: tx.postTransform ?? createIdentityAffine(),
    });
  };

  return (
    <div className="flex h-full shrink-0">
      {variationsMenuOpen && selectedTransform && (
        <section
          aria-label="Variations panel"
          className="w-[clamp(340px,30vw,460px)] shrink-0 h-full bg-[#101319] border-l border-[#222834] flex flex-col overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-[#0d1016] border-b border-[#222834] flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-xs font-semibold tracking-wide text-slate-100">
                  Variations
                </h3>
                <span className="text-[10px] font-mono tabular-nums text-slate-500">
                  {visibleVariations.length}/{VARIATION_DEFINITIONS.length}
                </span>
              </div>
              <p className="text-[10px] font-mono text-slate-500 truncate">
                {getTransformDisplayName(selectedTransform)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleZeroAll(selectedTransform.id)}
                disabled={visibleVariations.length === 0}
                className="px-2 py-1 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] disabled:opacity-40 disabled:pointer-events-none text-slate-300 border border-[#2a3242] rounded transition-colors cursor-pointer"
              >
                Zero All
              </button>
              <button
                type="button"
                onClick={() => setVariationsMenuOpen(false)}
                aria-label="Close variations panel"
                className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-row divide-x divide-[#222834]">
            <div className="w-[44%] min-w-[164px] max-w-[210px] shrink-0 min-h-0 flex flex-col bg-[#0c0f15]">
              <div className="px-2.5 py-2 border-b border-[#1e2432] bg-[#121620] flex items-center gap-1.5 shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <input
                  type="text"
                  value={variationSearch}
                  onChange={(e) => setVariationSearch(e.target.value)}
                  placeholder={`Search (${VARIATION_DEFINITIONS.length})...`}
                  className="w-full bg-transparent text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
                />
                {variationSearch && (
                  <button
                    type="button"
                    onClick={() => setVariationSearch('')}
                    aria-label="Clear variation search"
                    className="text-slate-500 hover:text-slate-300 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-2 space-y-2.5">
                {availableVariations.length === 0 ? (
                  <p className="px-2 py-3 text-[11px] text-slate-500 text-center">
                    All variations are added.
                  </p>
                ) : groupedAvailableVariations.length > 0 ? (
                  groupedAvailableVariations.map((group) => (
                    <div key={group.category} className="space-y-0.5">
                      <div className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        {group.category}
                      </div>
                      {group.items.map((variation) => (
                        <button
                          key={variation.id}
                          type="button"
                          onClick={() =>
                            handleAddVariation(selectedTransform.id, variation.id)
                          }
                          className="w-full flex items-center justify-between px-2 py-1 text-xs text-slate-300 hover:text-slate-100 hover:bg-[#1a202d] rounded transition-colors cursor-pointer text-left"
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                            <Plus className="w-3 h-3 text-amber-400/80 shrink-0" />
                            <span className="truncate">{variation.label}</span>
                          </span>
                          {variation.parameterized ? (
                            <span className="text-[10px] font-mono text-amber-400/80 shrink-0 ml-1">
                              Params
                            </span>
                          ) : variation.id === 'subflame' ? (
                            <span className="text-[10px] font-mono text-sky-400/80 shrink-0 ml-1">
                              Sub
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ))
                ) : (
                  <p className="px-2 py-3 text-[11px] text-slate-500 text-center">
                    No matching variations.
                  </p>
                )}
              </div>
            </div>

            <div className="flex-1 min-w-0 min-h-0 overflow-y-auto studio-scroll p-3 space-y-3">
              {visibleVariations.length > 0 ? (
                visibleVariations.map((variation) => {
                  const weight = selectedTransform.variationWeights[variation.id] ?? 0;
                  const paramVarId =
                    weight !== 0 && isParameterizedVariation(variation.id)
                      ? variation.id
                      : null;
                  const showSubFlameSettings =
                    variation.id === 'subflame' && weight !== 0;
                  return (
                    <div key={variation.id}>
                      <SliderRow
                        label={variation.label}
                        value={weight}
                        min={-2}
                        max={2}
                        step={0.01}
                        onChange={(value) => {
                          pinVariation(selectedTransform.id, variation.id);
                          onUpdateVariation(selectedTransform.id, variation.id, value);
                        }}
                        onDoubleClickReset={() =>
                          onUpdateVariation(selectedTransform.id, variation.id, 0)
                        }
                        onRemove={() =>
                          handleRemoveVariation(selectedTransform.id, variation.id)
                        }
                      />
                      {paramVarId !== null && (
                        <VariationParamSubPanel
                          transformId={selectedTransform.id}
                          variationId={paramVarId}
                          allParams={resolvedVariationParams}
                          onUpdateVariationParam={onUpdateVariationParam}
                          onReset={() =>
                            onResetVariationParams(selectedTransform.id, paramVarId)
                          }
                        />
                      )}
                      {showSubFlameSettings && (
                        <SubFlameSettingsSubPanel
                          transformId={selectedTransform.id}
                          config={resolvedSubFlameConfig}
                          onUpdateSubFlameConfig={onUpdateSubFlameConfig}
                        />
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="text-[11px] text-slate-500 py-1">
                  All variation weights are zero. Pick a variation from the list to add it.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <aside className="w-[336px] shrink-0 h-full bg-[#101319] border-l border-[#222834] flex flex-col overflow-hidden">
        <div className="px-3.5 py-2 bg-[#0d1016] border-b border-[#222834] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Inspector
          </span>
          <button
            type="button"
            onClick={handleToggleAllSections}
            className="px-2 py-0.5 text-[10px] font-medium bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-slate-100 border border-[#252c3b] rounded transition-colors cursor-pointer"
          >
            {anySectionOpen ? 'Collapse All' : 'Expand All'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-[#222834]">
          <CollapsibleSection
            title="Viewport Render"
            isOpen={openSections.viewportRender}
            onToggle={() => toggleSection('viewportRender')}
            badge={
              <>
                {renderStats.targetReached ? (
                  <span
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-300"
                    title="Target Reached"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {!openSections.viewportRender &&
                      formatSampleShort(renderStats.totalSamples)}
                  </span>
                ) : (
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      renderStats.isPaused ? 'text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    {formatSampleShort(renderStats.totalSamples)}
                    {renderStats.targetSamples > 0
                      ? `/${formatSampleShort(renderStats.targetSamples)}`
                      : ''}
                  </span>
                )}
                {renderStats.isDenoised && (
                  <span
                    className="inline-flex items-center px-1 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[10px] font-semibold leading-none"
                    title="Denoised"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                  </span>
                )}
              </>
            }
            actions={
              <button
                type="button"
                onClick={onTogglePause}
                title={
                  renderStats.targetReached
                    ? 'Resume rendering (switches Hard Stop to Unlimited)'
                    : renderStats.isPaused
                      ? 'Resume progressive rendering'
                      : 'Pause progressive rendering'
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border rounded transition-colors cursor-pointer whitespace-nowrap ${
                  renderStats.isPaused
                    ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/60 text-amber-200'
                    : 'bg-[#1a1f2b] hover:bg-[#232a3a] border-[#2a3242] text-slate-200'
                }`}
              >
                {renderStats.isPaused ? (
                  <>
                    <Play className="w-2.5 h-2.5 fill-current" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="w-2.5 h-2.5 fill-current" />
                    Pause
                  </>
                )}
              </button>
            }
            bodyClassName="space-y-3"
          >
            {engineStatus && onChangeRenderBackend && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-medium text-slate-400"
                    title={engineStatus.adapterLabel ?? undefined}
                  >
                    Render Engine
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Render engine"
                    className="inline-flex items-center p-0.5 rounded bg-[#0b0e14] border border-[#252c3b]"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={engineStatus.requestedBackend === 'gpu'}
                      disabled={engineStatus.webgpuProbed && !engineStatus.webgpuAvailable}
                      onClick={() => onChangeRenderBackend('gpu')}
                      title={
                        engineStatus.webgpuProbed && !engineStatus.webgpuAvailable
                          ? engineStatus.fallbackReason ?? 'WebGPU is not available on this device'
                          : engineStatus.adapterLabel
                            ? `WebGPU Compute (${engineStatus.adapterLabel})`
                            : 'WebGPU Compute Shader Engine'
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap ${
                        engineStatus.webgpuProbed && !engineStatus.webgpuAvailable
                          ? 'text-slate-600 cursor-not-allowed'
                          : engineStatus.requestedBackend === 'gpu'
                            ? 'bg-[#222a3a] text-amber-300 cursor-pointer'
                            : 'text-slate-400 hover:text-slate-200 cursor-pointer'
                      }`}
                    >
                      <Zap className="w-3 h-3 shrink-0" />
                      GPU
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={engineStatus.requestedBackend === 'cpu'}
                      onClick={() => onChangeRenderBackend('cpu')}
                      title="CPU Software Renderer (supports all variations including SubFlame)"
                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                        engineStatus.requestedBackend === 'cpu'
                          ? 'bg-[#222a3a] text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Cpu className="w-3 h-3 shrink-0" />
                      CPU
                    </button>
                  </div>
                </div>
                {engineStatus.fallbackReason && (
                  <p className="text-[10px] text-amber-300/85 leading-snug">
                    CPU fallback · {engineStatus.fallbackReason}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className={renderStats.targetReached ? 'text-emerald-300' : 'text-slate-300'}>
                  {formatSampleShort(renderStats.totalSamples)}
                  {renderStats.targetSamples > 0
                    ? ` / ${formatSampleShort(renderStats.targetSamples)} samples`
                    : ' / ∞ samples'}
                </span>
                <span className="text-slate-500">
                  {renderStats.targetReached
                    ? 'Done'
                    : renderStats.isPaused
                      ? 'Paused'
                      : renderStats.targetSamples > 0
                        ? `${Math.round(renderProgress)}%`
                        : 'Unlimited'}
                </span>
              </div>
              {renderStats.targetSamples > 0 && (
                <div className="h-1.5 w-full bg-[#0b0e14] rounded-full overflow-hidden border border-[#222834]">
                  <div
                    className={`h-full transition-[width] duration-150 ${
                      renderStats.targetReached
                        ? 'bg-emerald-400'
                        : renderStats.isPaused
                          ? 'bg-amber-400/75'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${renderProgress}%` }}
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 pt-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-400">Hard Stop</span>
                <span className="text-[10px] text-slate-500">0 or ∞ = Unlimited</span>
              </div>

              <div className="grid grid-cols-5 gap-1">
                {HARD_STOP_PRESETS.map((preset) => {
                  const isActive = renderStats.targetSamples === preset.samples;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      title={preset.title}
                      onClick={() => onChangeTargetSamples(preset.samples)}
                      className={`px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1a202d] border-amber-500/60 text-amber-300 font-semibold'
                          : 'bg-[#141821] hover:bg-[#1a1f2b] border-[#252c3b] text-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <label className="flex-1 flex items-center bg-[#141821] border border-[#252c3b] focus-within:border-amber-500/60 rounded px-2 py-1">
                  <span className="text-[11px] text-slate-500 mr-2 shrink-0">Custom</span>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step="any"
                    inputMode="decimal"
                    aria-label="Custom hard stop sample limit in millions"
                    placeholder="∞"
                    value={customTargetInput}
                    onFocus={() => setIsEditingCustomTarget(true)}
                    onChange={(e) => setCustomTargetInput(e.target.value)}
                    onBlur={() => {
                      setIsEditingCustomTarget(false);
                      commitCustomTarget();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        setCustomTargetInput(formatTargetMillions(renderStats.targetSamples));
                        setIsEditingCustomTarget(false);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full bg-transparent text-right font-mono tabular-nums text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
                  />
                  <span className="text-[11px] font-mono text-slate-400 ml-1 shrink-0">M</span>
                </label>
                <button
                  type="button"
                  onClick={commitCustomTarget}
                  className="px-2.5 py-1 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer shrink-0"
                >
                  Set
                </button>
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#1e2430] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-slate-300">Auto-Denoise</span>
                  <span className="block text-[10px] text-slate-500">
                    Run on Hard Stop &amp; PNG export
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={denoiseEnabled}
                  aria-label="Auto-Denoise"
                  onClick={() => onToggleDenoise(!denoiseEnabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    denoiseEnabled
                      ? 'bg-sky-500/25 border-sky-500/60'
                      : 'bg-[#141821] border-[#2a3242]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                      denoiseEnabled
                        ? 'translate-x-4 bg-sky-400'
                        : 'translate-x-0.5 bg-slate-500'
                    }`}
                  />
                </button>
              </div>

              <div
                className={`space-y-1.5 transition-opacity ${
                  denoiseEnabled || renderStats.isDenoised ? 'opacity-100' : 'opacity-55'
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 font-medium">Denoise Strength</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {Math.round(denoiseStrength * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={denoiseStrength}
                  aria-label="Denoise Strength"
                  onChange={(e) => onChangeDenoiseStrength(parseFloat(e.target.value))}
                  onDoubleClick={() => onChangeDenoiseStrength(0.5)}
                  className="studio-slider w-full"
                />
              </div>

              {renderStats.isPaused &&
                !renderStats.targetReached &&
                renderStats.totalSamples > 0 && (
                  <button
                    type="button"
                    onClick={onDenoiseNow}
                    disabled={renderStats.isDenoised}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer bg-[#1a1f2b] hover:bg-[#232a3a] border-sky-500/40 text-sky-300 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {renderStats.isDenoised ? 'Denoised' : 'Denoise Now'}
                  </button>
                )}
            </div>
          </CollapsibleSection>

          {(() => {
            const camPitch = camera.camPitch ?? 0;
            const camYaw = camera.camYaw ?? 0;
            const camBank = camera.camBank ?? 0;
            const camZ = camera.camZ ?? 0;
            const camPerspective = camera.camPerspective ?? 0;
            const camDOF = camera.camDOF ?? 0;
            const camZFocus = camera.camZFocus ?? 0;
            const camDOFShape: BokehShape = camera.camDOFShape ?? 'circle';
            const camDOFSides = camera.camDOFSides ?? 6;
            const camDOFExponent = camera.camDOFExponent ?? 2;
            const has3DActive =
              camPitch !== 0 ||
              camYaw !== 0 ||
              camBank !== 0 ||
              camZ !== 0 ||
              camPerspective !== 0 ||
              camDOF !== 0 ||
              camZFocus !== 0 ||
              camDOFShape !== 'circle';

            return (
              <CollapsibleSection
                title="3D Camera & Depth"
                isOpen={openSections.camera3d}
                onToggle={() => toggleSection('camera3d')}
                badge={
                  has3DActive ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                      title="3D Camera Active"
                    />
                  ) : null
                }
                actions={
                  <button
                    type="button"
                    onClick={onResetCamera3D}
                    disabled={!has3DActive}
                    title="Reset Pitch, Yaw, Bank, Cam Z, Perspective, DOF & Bokeh to flat 2D view"
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] disabled:opacity-45 disabled:pointer-events-none text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Reset 2D View
                  </button>
                }
                bodyClassName="space-y-3"
              >
                <SliderRow
                  label="Pitch"
                  value={camPitch}
                  min={-180}
                  max={180}
                  step={1}
                  decimals={0}
                  unit="°"
                  onChange={(next) => onUpdateCamera({ camPitch: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camPitch: 0 })}
                />
                <SliderRow
                  label="Yaw"
                  value={camYaw}
                  min={-180}
                  max={180}
                  step={1}
                  decimals={0}
                  unit="°"
                  onChange={(next) => onUpdateCamera({ camYaw: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camYaw: 0 })}
                />
                <SliderRow
                  label="Bank"
                  value={camBank}
                  min={-180}
                  max={180}
                  step={1}
                  decimals={0}
                  unit="°"
                  onChange={(next) => onUpdateCamera({ camBank: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camBank: 0 })}
                />
                <SliderRow
                  label="Camera Z"
                  value={camZ}
                  min={-3}
                  max={3}
                  step={0.05}
                  decimals={2}
                  onChange={(next) => onUpdateCamera({ camZ: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camZ: 0 })}
                />
                <SliderRow
                  label="Perspective"
                  value={camPerspective}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(next) => onUpdateCamera({ camPerspective: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camPerspective: 0 })}
                />
                <SliderRow
                  label="Depth of Field"
                  value={camDOF}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(next) => onUpdateCamera({ camDOF: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camDOF: 0 })}
                />
                <SliderRow
                  label="Focus Z"
                  value={camZFocus}
                  min={-3}
                  max={3}
                  step={0.05}
                  decimals={2}
                  onChange={(next) => onUpdateCamera({ camZFocus: next })}
                  onDoubleClickReset={() => onUpdateCamera({ camZFocus: 0 })}
                />

                <div className="pt-2.5 border-t border-[#1e2430] space-y-2.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-300">
                      Bokeh Aperture Shape
                      <select
                        aria-label="Bokeh Aperture Shape"
                        value={camDOFShape}
                        onChange={(e) =>
                          onUpdateCamera({ camDOFShape: e.target.value as BokehShape })
                        }
                        className="mt-1.5 w-full bg-[#141821] hover:bg-[#1a1f2b] border border-[#252c3b] focus:border-amber-500/60 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none cursor-pointer"
                      >
                        <option value="circle">Circle (Gaussian Disk)</option>
                        <option value="polygon">Polygon (N-Gon Aperture)</option>
                        <option value="ring">Ring (Donut Bokeh)</option>
                        <option value="star">Star (N-Pointed)</option>
                        <option value="heart">Heart</option>
                      </select>
                    </label>
                  </div>

                  {(camDOFShape === 'polygon' || camDOFShape === 'star') && (
                    <SliderRow
                      label="Aperture Sides"
                      value={camDOFSides}
                      min={3}
                      max={12}
                      step={1}
                      decimals={0}
                      onChange={(next) => onUpdateCamera({ camDOFSides: Math.round(next) })}
                      onDoubleClickReset={() => onUpdateCamera({ camDOFSides: 6 })}
                    />
                  )}

                  {camDOF > 0 && (
                    <SliderRow
                      label="Bokeh Exponent"
                      value={camDOFExponent}
                      min={0.5}
                      max={4}
                      step={0.05}
                      decimals={2}
                      onChange={(next) => onUpdateCamera({ camDOFExponent: next })}
                      onDoubleClickReset={() => onUpdateCamera({ camDOFExponent: 2 })}
                    />
                  )}
                </div>
              </CollapsibleSection>
            );
          })()}

          {(() => {
            const isNonDefaultShading =
              shading3D.mode !== 'flame' ||
              Math.abs(shading3D.ambient - DEFAULT_SOLID_SHADING_SETTINGS.ambient) > 1e-3 ||
              Math.abs(shading3D.diffuse - DEFAULT_SOLID_SHADING_SETTINGS.diffuse) > 1e-3 ||
              Math.abs(shading3D.specular - DEFAULT_SOLID_SHADING_SETTINGS.specular) > 1e-3 ||
              Math.abs(shading3D.shininess - DEFAULT_SOLID_SHADING_SETTINGS.shininess) > 1e-3 ||
              Math.abs(shading3D.lightAzimuth - DEFAULT_SOLID_SHADING_SETTINGS.lightAzimuth) >
                1e-3 ||
              Math.abs(
                shading3D.lightElevation - DEFAULT_SOLID_SHADING_SETTINGS.lightElevation
              ) > 1e-3 ||
              Math.abs(shading3D.depthFog - DEFAULT_SOLID_SHADING_SETTINGS.depthFog) > 1e-3 ||
              Math.abs(shading3D.aoStrength - DEFAULT_SOLID_SHADING_SETTINGS.aoStrength) > 1e-3;

            const shadingModes: ReadonlyArray<{ id: ShadingMode3D; label: string }> = [
              { id: 'flame', label: 'Flame' },
              { id: 'solid', label: 'Solid' },
              { id: 'depth', label: 'Depth' },
            ];

            return (
              <CollapsibleSection
                title="3D Shading & Solid Mode"
                isOpen={openSections.shading3d}
                onToggle={() => toggleSection('shading3d')}
                badge={
                  shading3D.mode !== 'flame' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-amber-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                      {shading3D.mode}
                    </span>
                  ) : null
                }
                actions={
                  <button
                    type="button"
                    onClick={onResetShading3D}
                    disabled={!isNonDefaultShading}
                    title="Reset 3D shading mode and lighting to defaults"
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] disabled:opacity-45 disabled:pointer-events-none text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Reset
                  </button>
                }
                bodyClassName="space-y-3"
              >
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-slate-400">
                    Rendering Mode
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0e1118] border border-[#222834] rounded">
                    {shadingModes.map((item) => {
                      const active = shading3D.mode === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onUpdateShading3D({ mode: item.id })}
                          className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-500/20 border border-amber-500/60 text-amber-300'
                              : 'text-slate-400 hover:text-slate-200 border border-transparent'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    {shading3D.mode === 'solid'
                      ? 'Z-buffered front-surface occlusion with normal-estimated Blinn-Phong lighting, SSAO, and depth fog.'
                      : shading3D.mode === 'depth'
                        ? 'Visualizes the per-pixel Z-buffer depth map (brighter = closer to camera).'
                        : 'Classic log-density fractal flame accumulation.'}
                  </p>
                </div>

                {shading3D.mode === 'solid' && (
                  <div className="pt-2.5 border-t border-[#1e2430] space-y-3">
                    <SliderRow
                      label="Ambient"
                      value={shading3D.ambient}
                      min={0}
                      max={1}
                      step={0.01}
                      decimals={2}
                      onChange={(ambient) => onUpdateShading3D({ ambient })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          ambient: DEFAULT_SOLID_SHADING_SETTINGS.ambient,
                        })
                      }
                    />
                    <SliderRow
                      label="Diffuse"
                      value={shading3D.diffuse}
                      min={0}
                      max={2}
                      step={0.02}
                      decimals={2}
                      onChange={(diffuse) => onUpdateShading3D({ diffuse })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          diffuse: DEFAULT_SOLID_SHADING_SETTINGS.diffuse,
                        })
                      }
                    />
                    <SliderRow
                      label="Specular"
                      value={shading3D.specular}
                      min={0}
                      max={2}
                      step={0.02}
                      decimals={2}
                      onChange={(specular) => onUpdateShading3D({ specular })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          specular: DEFAULT_SOLID_SHADING_SETTINGS.specular,
                        })
                      }
                    />
                    <SliderRow
                      label="Shininess"
                      value={shading3D.shininess}
                      min={4}
                      max={64}
                      step={1}
                      decimals={0}
                      onChange={(shininess) => onUpdateShading3D({ shininess })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          shininess: DEFAULT_SOLID_SHADING_SETTINGS.shininess,
                        })
                      }
                    />
                    <SliderRow
                      label="Light Azimuth"
                      value={shading3D.lightAzimuth}
                      min={-180}
                      max={180}
                      step={1}
                      decimals={0}
                      unit="°"
                      onChange={(lightAzimuth) => onUpdateShading3D({ lightAzimuth })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          lightAzimuth: DEFAULT_SOLID_SHADING_SETTINGS.lightAzimuth,
                        })
                      }
                    />
                    <SliderRow
                      label="Light Elevation"
                      value={shading3D.lightElevation}
                      min={-90}
                      max={90}
                      step={1}
                      decimals={0}
                      unit="°"
                      onChange={(lightElevation) => onUpdateShading3D({ lightElevation })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          lightElevation: DEFAULT_SOLID_SHADING_SETTINGS.lightElevation,
                        })
                      }
                    />
                    <SliderRow
                      label="Ambient Occlusion"
                      value={shading3D.aoStrength}
                      min={0}
                      max={1}
                      step={0.01}
                      decimals={2}
                      onChange={(aoStrength) => onUpdateShading3D({ aoStrength })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          aoStrength: DEFAULT_SOLID_SHADING_SETTINGS.aoStrength,
                        })
                      }
                    />
                    <SliderRow
                      label="Depth Fog"
                      value={shading3D.depthFog}
                      min={0}
                      max={1}
                      step={0.01}
                      decimals={2}
                      onChange={(depthFog) => onUpdateShading3D({ depthFog })}
                      onDoubleClickReset={() =>
                        onUpdateShading3D({
                          depthFog: DEFAULT_SOLID_SHADING_SETTINGS.depthFog,
                        })
                      }
                    />
                  </div>
                )}
              </CollapsibleSection>
            );
          })()}

          <CollapsibleSection
            title="Transforms"
            isOpen={openSections.transforms}
            onToggle={() => toggleSection('transforms')}
            sectionClassName="relative"
            badge={
              <span className="text-[10px] font-mono tabular-nums text-slate-500">
                {transforms.length}
              </span>
            }
            actions={
              <>
                <button
                  ref={symmetryTriggerRef}
                  type="button"
                  aria-expanded={symmetryPopoverOpen}
                  aria-haspopup="dialog"
                  onClick={() => {
                    if (!openSections.transforms) {
                      setSectionOpen('transforms', true);
                      setSymmetryPopoverOpen(true);
                    } else {
                      setSymmetryPopoverOpen((open) => !open);
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium border rounded transition-colors cursor-pointer whitespace-nowrap ${
                    symmetryPopoverOpen
                      ? 'bg-[#1a202d] border-amber-500/60 text-amber-300'
                      : 'bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border-[#2a3242]'
                  }`}
                  title="Add rotational or bilateral symmetry transforms"
                >
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  Sym
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSectionOpen('transforms', true);
                    onAddTransform();
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3 text-amber-400" />
                  Add
                </button>
                <button
                  type="button"
                  disabled={isFinalSelected || !selectedTransform || transforms.length <= 1}
                  onClick={() =>
                    !isFinalSelected &&
                    selectedTransform &&
                    onDeleteTransform(selectedTransform.id)
                  }
                  className="inline-flex items-center p-1 text-xs font-medium bg-[#1a1f2b] hover:bg-rose-950/60 hover:border-rose-800/70 hover:text-rose-200 disabled:opacity-40 disabled:pointer-events-none text-slate-300 border border-[#2a3242] rounded transition-colors cursor-pointer"
                  title="Delete selected transform"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            }
            bodyClassName="space-y-2.5"
          >
            {symmetryPopoverOpen && (
              <div
                ref={symmetryPopoverRef}
                role="dialog"
                aria-label="Add Symmetry"
                className="p-3 bg-[#0d1016] border border-[#283042] rounded-md shadow-xl space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold tracking-wide text-slate-200">
                    Add Symmetry
                  </span>
                  <button
                    type="button"
                    onClick={() => setSymmetryPopoverOpen(false)}
                    aria-label="Close symmetry controls"
                    className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">Rotational Order</span>
                    <span className="font-mono tabular-nums text-amber-300">
                      {symmetryOrder}-fold
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={1}
                    value={symmetryOrder}
                    aria-label="Rotational symmetry order"
                    onChange={(e) => setSymmetryOrder(parseInt(e.target.value, 10))}
                    className="studio-slider w-full"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>2</span>
                    <span>6</span>
                    <span>12</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1e2430]">
                  <div>
                    <div className="text-xs font-medium text-slate-300">
                      Bilateral Mirror
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Append horizontal X-axis reflection
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={symmetryBilateral}
                    aria-label="Bilateral Mirror"
                    onClick={() => setSymmetryBilateral((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      symmetryBilateral
                        ? 'bg-amber-500/25 border-amber-500/60'
                        : 'bg-[#141821] border-[#2a3242]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                        symmetryBilateral
                          ? 'translate-x-4 bg-amber-400'
                          : 'translate-x-0.5 bg-slate-500'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onApplySymmetry(symmetryOrder, symmetryBilateral);
                    setSymmetryPopoverOpen(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Apply Symmetry (+{symmetryOrder - 1 + (symmetryBilateral ? 1 : 0)})
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              {transforms.map((t, index) => {
                const isSelected = selectedTransform?.id === t.id;
                const overlayColor = getTransformOverlayColor(index);
                const displayName = getTransformDisplayName(t);
                const isRenaming = renamingTransformId === t.id;
                const quickSwapValue = getQuickSwapSelectValue(t);
                const isCustomBlend = quickSwapValue === CUSTOM_BLEND_VALUE;
                const isEmpty = quickSwapValue === EMPTY_VARIATION_VALUE;
                const isPropsOpen = expandedPropsByTx[t.id] ?? false;
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTransform(t.id)}
                    onKeyDown={(e) => {
                      if (isRenaming) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTransform(t.id);
                      }
                    }}
                    className={`w-full px-2.5 py-2 rounded text-left transition-colors cursor-pointer border space-y-1.5 ${
                      isSelected
                        ? 'bg-[#1a202d] border-amber-500/50 text-slate-100'
                        : 'bg-[#141821] border-transparent hover:border-[#2a3242] text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: overlayColor }}
                        />
                        <span className="font-mono text-[10px] font-semibold px-1 py-0.5 rounded bg-[#0e1118] border border-[#252c3b] text-slate-400 shrink-0">
                          #{index + 1}
                        </span>
                        {isRenaming ? (
                          <input
                            type="text"
                            autoFocus
                            maxLength={60}
                            value={renameDraft}
                            placeholder="Auto-name from variation"
                            aria-label={`Rename transform ${index + 1}`}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => commitRenameTransform(t.id)}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                commitRenameTransform(t.id);
                              } else if (e.key === 'Escape') {
                                cancelRenameTransform();
                              }
                            }}
                            className="w-full min-w-0 bg-[#0c0f15] border border-amber-500/60 rounded px-1.5 py-0.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                          />
                        ) : (
                          <span
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startRenamingTransform(t);
                            }}
                            title={`${displayName} (double-click to rename)`}
                            className="text-xs font-medium truncate"
                          >
                            {displayName}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {t.postTransformEnabled && (
                          <span
                            className="font-mono text-[10px] font-semibold text-amber-400/90"
                            title="Post-transform enabled"
                          >
                            P
                          </span>
                        )}
                        <span
                          className="w-3 h-3 rounded-[2px] border border-black/50"
                          style={{ backgroundColor: sampleGradientColor(gradientLUT, t.colorIndex) }}
                          title={`Color index ${t.colorIndex.toFixed(2)}`}
                        />
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 w-8 text-right">
                          {t.weight.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <select
                        aria-label={`Quick-swap variation for transform ${index + 1}`}
                        value={quickSwapValue}
                        onChange={(e) => handleQuickSwap(t.id, e.target.value)}
                        className={`w-full bg-[#0e1118] hover:bg-[#121620] border border-[#252c3b] focus:border-amber-500/60 rounded px-2 py-1 text-[11px] focus:outline-none cursor-pointer transition-colors ${
                          isCustomBlend
                            ? 'text-amber-300/90'
                            : isEmpty
                              ? 'text-slate-500'
                              : 'text-slate-200'
                        }`}
                      >
                        {isCustomBlend && (
                          <option value={CUSTOM_BLEND_VALUE} disabled>
                            Custom Blend
                          </option>
                        )}
                        {isEmpty && (
                          <option value={EMPTY_VARIATION_VALUE} disabled>
                            Empty Transform
                          </option>
                        )}
                        {VARIATION_GROUPS_BY_CATEGORY.map((group) => (
                          <optgroup key={group.category} label={group.category}>
                            {group.items.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <button
                        type="button"
                        aria-expanded={isPropsOpen}
                        aria-label={`Toggle properties for transform ${index + 1}`}
                        title={isPropsOpen ? 'Hide Transform Properties' : 'Show Transform Properties'}
                        onClick={() => toggleTransformProps(t.id, isPropsOpen)}
                        className={`inline-flex items-center gap-1 px-1.5 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer shrink-0 ${
                          isPropsOpen
                            ? 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                            : 'bg-[#0e1118] hover:bg-[#161b26] border-[#252c3b] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span>Props</span>
                        <ChevronDown
                          className={`w-3 h-3 transition-transform ${
                            isPropsOpen ? '' : '-rotate-90'
                          }`}
                        />
                      </button>
                    </div>

                    {isPropsOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="cursor-default"
                      >
                        <TransformPropertiesBody
                          transform={t}
                          gradientCSS={gradientCSS}
                          gradientLUT={gradientLUT}
                          onUpdateTransform={onUpdateTransform}
                          onRotateTransform={onRotateTransform}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="Final Transforms (FX)"
            isOpen={openSections.finalTransforms}
            onToggle={() => toggleSection('finalTransforms')}
            badge={
              finalTransforms.length > 0 ? (
                <span className="text-[10px] font-mono tabular-nums text-amber-300/90">
                  {finalTransforms.filter((fx) => fx.enabled !== false).length}/
                  {finalTransforms.length}
                </span>
              ) : (
                <span className="text-[10px] font-mono text-slate-500">0</span>
              )
            }
            actions={
              <button
                type="button"
                onClick={() => {
                  setSectionOpen('finalTransforms', true);
                  onAddFinalTransform();
                }}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-amber-300 border border-amber-500/35 hover:border-amber-500/60 rounded transition-colors cursor-pointer whitespace-nowrap"
                title="Append a Final Transform (FX) stage to the chain"
              >
                <Plus className="w-3 h-3 text-amber-400" />
                Add FX
              </button>
            }
            bodyClassName="space-y-2"
          >
            {finalTransforms.length === 0 ? (
              <p className="text-[11px] text-slate-500 px-2.5 py-2 rounded bg-[#0d1016] border border-dashed border-[#242c3b]">
                No FX stages active. Click + Add FX to warp plotted points in sequence.
              </p>
            ) : (
              <div className="space-y-1.5">
                {finalTransforms.map((fx, index) => {
                  const isSelected = selectedTransform?.id === fx.id;
                  const isEnabled = fx.enabled !== false;
                  const displayName = getTransformDisplayName(fx);
                  const isRenaming = renamingTransformId === fx.id;
                  const quickSwapValue = getQuickSwapSelectValue(fx);
                  const isCustomBlend = quickSwapValue === CUSTOM_BLEND_VALUE;
                  const isEmpty = quickSwapValue === EMPTY_VARIATION_VALUE;
                  const isPropsOpen = expandedPropsByTx[fx.id] ?? false;
                  return (
                    <div
                      key={fx.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectTransform(fx.id)}
                      onKeyDown={(e) => {
                        if (isRenaming) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectTransform(fx.id);
                        }
                      }}
                      className={`w-full px-2.5 py-2 rounded text-left transition-colors cursor-pointer border space-y-1.5 ${
                        isSelected
                          ? 'bg-[#1a202d] border-amber-500/60 text-slate-100'
                          : 'bg-[#141821] border-[#1f2533] hover:border-[#2a3242] text-slate-300'
                      } ${!isEnabled ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: isEnabled ? '#fbbf24' : '#64748b' }}
                          />
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 border border-dashed ${
                              isEnabled
                                ? 'bg-amber-500/15 text-amber-300 border-amber-400/60'
                                : 'bg-[#1a1f2b] text-slate-500 border-[#2a3242]'
                            }`}
                          >
                            FX {index + 1}
                          </span>
                          {isRenaming ? (
                            <input
                              type="text"
                              autoFocus
                              maxLength={60}
                              value={renameDraft}
                              placeholder="Auto-name from variation"
                              aria-label={`Rename final transform FX ${index + 1}`}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => commitRenameTransform(fx.id)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  commitRenameTransform(fx.id);
                                } else if (e.key === 'Escape') {
                                  cancelRenameTransform();
                                }
                              }}
                              className="w-full min-w-0 bg-[#0c0f15] border border-amber-500/60 rounded px-1.5 py-0.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                          ) : (
                            <span
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                startRenamingTransform(fx);
                              }}
                              title={`${displayName} (double-click to rename)`}
                              className="text-xs font-medium truncate"
                            >
                              {displayName}
                            </span>
                          )}
                          {fx.postTransformEnabled && isEnabled && !isRenaming && (
                            <span
                              className="font-mono text-[10px] font-semibold text-amber-400/90 shrink-0"
                              title="Post-transform enabled"
                            >
                              P
                            </span>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onToggleFinalTransformEnabled(fx.id)}
                            aria-label={isEnabled ? `Mute FX ${index + 1}` : `Enable FX ${index + 1}`}
                            aria-pressed={isEnabled}
                            title={isEnabled ? 'Mute FX stage' : 'Enable FX stage'}
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              isEnabled
                                ? 'text-amber-300 hover:bg-amber-500/15'
                                : 'text-slate-500 hover:text-slate-300 hover:bg-[#1f2533]'
                            }`}
                          >
                            {isEnabled ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => onMoveFinalTransform(fx.id, 'up')}
                            aria-label={`Move FX ${index + 1} earlier in chain`}
                            title="Move up"
                            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1f2533] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={index === finalTransforms.length - 1}
                            onClick={() => onMoveFinalTransform(fx.id, 'down')}
                            aria-label={`Move FX ${index + 1} later in chain`}
                            title="Move down"
                            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1f2533] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFinalTransform(fx.id)}
                            aria-label={`Delete FX ${index + 1}`}
                            title="Delete FX stage"
                            className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <select
                          aria-label={`Quick-swap variation for final transform FX ${index + 1}`}
                          value={quickSwapValue}
                          onChange={(e) => handleQuickSwap(fx.id, e.target.value)}
                          className={`w-full bg-[#0e1118] hover:bg-[#121620] border border-[#252c3b] focus:border-amber-500/60 rounded px-2 py-1 text-[11px] focus:outline-none cursor-pointer transition-colors ${
                            isCustomBlend
                              ? 'text-amber-300/90'
                              : isEmpty
                                ? 'text-slate-500'
                                : 'text-slate-200'
                          }`}
                        >
                          {isCustomBlend && (
                            <option value={CUSTOM_BLEND_VALUE} disabled>
                              Custom Blend
                            </option>
                          )}
                          {isEmpty && (
                            <option value={EMPTY_VARIATION_VALUE} disabled>
                              Empty Transform
                            </option>
                          )}
                          {VARIATION_GROUPS_BY_CATEGORY.map((group) => (
                            <optgroup key={group.category} label={group.category}>
                              {group.items.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.label}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-expanded={isPropsOpen}
                          aria-label={`Toggle properties for final transform FX ${index + 1}`}
                          title={isPropsOpen ? 'Hide Transform Properties' : 'Show Transform Properties'}
                          onClick={() => toggleTransformProps(fx.id, isPropsOpen)}
                          className={`inline-flex items-center gap-1 px-1.5 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer shrink-0 ${
                            isPropsOpen
                              ? 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                              : 'bg-[#0e1118] hover:bg-[#161b26] border-[#252c3b] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span>Props</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform ${
                              isPropsOpen ? '' : '-rotate-90'
                            }`}
                          />
                        </button>
                      </div>

                      {isPropsOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          className="cursor-default"
                        >
                          <TransformPropertiesBody
                            transform={fx}
                            isFinal
                            finalIndex={index}
                            finalCount={finalTransforms.length}
                            gradientCSS={gradientCSS}
                            gradientLUT={gradientLUT}
                            onUpdateTransform={onUpdateTransform}
                            onRotateTransform={onRotateTransform}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CollapsibleSection>

          {selectedTransform && (
            <>

              <CollapsibleSection
                title="Post-Transform"
                isOpen={openSections.postTransform}
                onToggle={() => toggleSection('postTransform')}
                badge={
                  selectedTransform.postTransformEnabled ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Enabled" />
                  ) : null
                }
                actions={
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedTransform.postTransformEnabled}
                    aria-label="Enable Post-Transform"
                    onClick={() => handleTogglePostTransform(selectedTransform)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      selectedTransform.postTransformEnabled
                        ? 'bg-amber-500/25 border-amber-500/60'
                        : 'bg-[#141821] border-[#2a3242]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                        selectedTransform.postTransformEnabled
                          ? 'translate-x-4 bg-amber-400'
                          : 'translate-x-0.5 bg-slate-500'
                      }`}
                    />
                  </button>
                }
                bodyClassName="space-y-2.5"
              >
                {selectedTransform.postTransformEnabled ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      {AFFINE_KEYS.map((key) => (
                        <label
                          key={key}
                          className="flex items-center bg-[#141821] border border-[#252c3b] focus-within:border-amber-500/60 rounded px-2 py-1"
                        >
                          <span className="text-[11px] font-mono text-slate-500 uppercase mr-1.5">
                            {key}
                          </span>
                          <input
                            type="number"
                            step={0.01}
                            value={Number(postMatrix[key].toFixed(3))}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              if (Number.isFinite(parsed)) {
                                onUpdatePostTransform(selectedTransform.id, {
                                  [key]: parsed,
                                });
                              }
                            }}
                            className="w-full bg-transparent text-right font-mono tabular-nums text-xs text-slate-200 focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Rotate Post-Triangle
                      </span>
                      <div className="grid grid-cols-4 gap-1.5">
                        {TRIANGLE_ROTATION_STEPS.map((step) => (
                          <button
                            key={step.label}
                            type="button"
                            onClick={() =>
                              onRotatePostTransform(selectedTransform.id, step.delta)
                            }
                            title={`Rotate post-triangle ${step.label} around origin O`}
                            className="inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-mono bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 hover:text-amber-300 border border-[#252c3b] rounded transition-colors cursor-pointer"
                          >
                            {step.delta < 0 ? (
                              <RotateCw className="w-2.5 h-2.5 text-slate-500" />
                            ) : (
                              <RotateCcw className="w-2.5 h-2.5 text-slate-500" />
                            )}
                            {step.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onResetPostTransform(selectedTransform.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Post-Transform
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Off — enable to apply a post-variation affine matrix
                  </p>
                )}
              </CollapsibleSection>

              <CollapsibleSection
                title="Variations"
                isOpen={openSections.variations}
                onToggle={() => toggleSection('variations')}
                badge={
                  <span className="text-[10px] font-mono tabular-nums text-slate-500">
                    {visibleVariations.length}/{VARIATION_DEFINITIONS.length}
                  </span>
                }
                actions={
                  <button
                    type="button"
                    onClick={() => handleZeroAll(selectedTransform.id)}
                    disabled={visibleVariations.length === 0}
                    className="px-2 py-0.5 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] disabled:opacity-40 disabled:pointer-events-none text-slate-300 border border-[#2a3242] rounded transition-colors cursor-pointer"
                  >
                    Zero All
                  </button>
                }
                bodyClassName="space-y-2.5"
              >
                <button
                  type="button"
                  aria-expanded={variationsMenuOpen}
                  onClick={() => {
                    setVariationsMenuOpen((open) => !open);
                    setVariationSearch('');
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium border rounded transition-colors cursor-pointer ${
                    variationsMenuOpen
                      ? 'bg-[#1a202d] border-amber-500/60 text-amber-300'
                      : 'bg-[#141821] hover:bg-[#1a1f2b] border-[#2a3242] text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                    Variations Menu
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      variationsMenuOpen ? 'rotate-180 text-amber-300' : ''
                    }`}
                  />
                </button>

                <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                  {visibleVariations.length > 0
                    ? visibleVariations
                        .map(
                          (v) =>
                            `${v.label} ${(selectedTransform.variationWeights[v.id] ?? 0).toFixed(2)}`
                        )
                        .join(' · ')
                    : 'All variation weights are zero'}
                </p>

                {!variationsMenuOpen &&
                  (selectedTransform.variationWeights.subflame ?? 0) !== 0 && (
                    <SubFlameSettingsSubPanel
                      transformId={selectedTransform.id}
                      config={resolvedSubFlameConfig}
                      onUpdateSubFlameConfig={onUpdateSubFlameConfig}
                    />
                  )}
              </CollapsibleSection>
            </>
          )}

          <CollapsibleSection
            title="Color Gradient"
            isOpen={openSections.gradient}
            onToggle={() => toggleSection('gradient')}
            actions={
              <div className="flex items-center gap-2">
                {!openSections.gradient && (
                  <span
                    className="h-2.5 w-14 rounded-sm border border-[#2a3242]"
                    style={{ background: gradientCSS }}
                  />
                )}
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {gradientStops.length} stops
                </span>
              </div>
            }
            bodyClassName="space-y-3"
          >
            <GradientEditor stops={gradientStops} onChange={onChangeGradientStops} />

            <div className="pt-3 border-t border-[#1e2430] space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Coloring Mode
                  <select
                    aria-label="Coloring Mode"
                    value={coloringMode}
                    onChange={(e) => onChangeColoringMode(e.target.value as ColoringMode)}
                    className="mt-1.5 w-full bg-[#141821] hover:bg-[#1a1f2b] border border-[#252c3b] focus:border-amber-500/60 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none cursor-pointer"
                  >
                    <option value="ifs">IFS Classic</option>
                    <option value="radial">Radial Distance</option>
                    <option value="velocity">Step Velocity</option>
                    <option value="z-depth">3D Z-Depth</option>
                  </select>
                </label>
              </div>

              <SliderRow
                label="Color Spread / Scale"
                value={colorScale}
                min={0.2}
                max={4.0}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={onChangeColorScale}
                onDoubleClickReset={() => onChangeColorScale(1.0)}
              />

              <button
                type="button"
                onClick={onSpreadTransformColors}
                disabled={transforms.filter((t) => t.weight > 0).length === 0}
                title="Evenly distribute Color Index (0.05–0.95) across all active transforms"
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] disabled:opacity-45 disabled:pointer-events-none text-slate-200 hover:text-amber-300 border border-[#2a3242] rounded transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Spread Transform Colors
              </button>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="Tone Mapping"
            isOpen={openSections.toneMapping}
            onToggle={() => toggleSection('toneMapping')}
            actions={
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {openSections.toneMapping
                  ? 'Live log-density'
                  : `γ${toneMapping.gamma.toFixed(1)} · B${toneMapping.brightness.toFixed(1)}`}
              </span>
            }
            bodyClassName="space-y-3.5"
          >
            <div className="space-y-3">
              <SliderRow
                label="Gamma"
                value={toneMapping.gamma}
                min={0.5}
                max={5}
                step={0.05}
                onChange={(gamma) => onUpdateToneMapping({ gamma })}
                onDoubleClickReset={() => onUpdateToneMapping({ gamma: 2.2 })}
              />
              <SliderRow
                label="Brightness"
                value={toneMapping.brightness}
                min={0.5}
                max={20}
                step={0.1}
                decimals={1}
                onChange={(brightness) => onUpdateToneMapping({ brightness })}
                onDoubleClickReset={() => onUpdateToneMapping({ brightness: 4.5 })}
              />
              <SliderRow
                label="Vibrancy"
                value={toneMapping.vibrancy}
                min={0}
                max={1}
                step={0.01}
                onChange={(vibrancy) => onUpdateToneMapping({ vibrancy })}
                onDoubleClickReset={() => onUpdateToneMapping({ vibrancy: 0.75 })}
              />
            </div>

            <div className="pt-3 border-t border-[#1e2430] flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-slate-300">
                  Transparent Background
                </div>
                <div className="text-[11px] text-slate-500">
                  Compute pixel alpha from log-density
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={transparentBackground}
                aria-label="Transparent Background"
                onClick={() => onToggleTransparentBackground(!transparentBackground)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  transparentBackground
                    ? 'bg-amber-500/25 border-amber-500/60'
                    : 'bg-[#141821] border-[#2a3242]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    transparentBackground
                      ? 'translate-x-4 bg-amber-400'
                      : 'translate-x-0.5 bg-slate-500'
                  }`}
                />
              </button>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="Post-Processing"
            isOpen={openSections.postProcess}
            onToggle={() => toggleSection('postProcess')}
            badge={
              !isPostProcessIdentity({ ...postProcess, enabled: true }) ? (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    postProcess.enabled ? 'bg-amber-400' : 'bg-slate-500'
                  }`}
                />
              ) : null
            }
            actions={
              <>
                <button
                  type="button"
                  onClick={() => onUpdatePostProcess({ enabled: !postProcess.enabled })}
                  title={
                    postProcess.enabled
                      ? 'Bypass post-processing to preview Before'
                      : 'Re-enable post-processing to preview After'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border rounded transition-colors cursor-pointer ${
                    postProcess.enabled
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/50 text-amber-300'
                      : 'bg-[#141821] hover:bg-[#1a1f2b] border-[#2a3242] text-slate-400'
                  }`}
                >
                  {postProcess.enabled ? (
                    <>
                      <Eye className="w-3 h-3" />
                      After
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3" />
                      Before
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onResetPostProcess}
                  title="Reset all post-processing settings"
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-300 hover:text-slate-100 border border-[#2a3242] rounded transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  Reset
                </button>
              </>
            }
            bodyClassName="space-y-3.5"
          >
            <div
              className={`space-y-4 transition-opacity ${
                postProcess.enabled ? 'opacity-100' : 'opacity-55'
              }`}
            >
              <div className="space-y-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Levels &amp; Highlights
                </div>
                <SliderRow
                  label="Black Point"
                  value={postProcess.blackPoint}
                  min={0.0}
                  max={0.5}
                  step={0.005}
                  decimals={3}
                  onChange={(blackPoint) => onUpdatePostProcess({ blackPoint })}
                  onDoubleClickReset={() => onUpdatePostProcess({ blackPoint: 0.0 })}
                />
                <SliderRow
                  label="White Point"
                  value={postProcess.whitePoint}
                  min={0.5}
                  max={1.5}
                  step={0.005}
                  decimals={3}
                  onChange={(whitePoint) => onUpdatePostProcess({ whitePoint })}
                  onDoubleClickReset={() => onUpdatePostProcess({ whitePoint: 1.0 })}
                />
                <SliderRow
                  label="Highlight Compression"
                  value={postProcess.highlightCompression}
                  min={0.0}
                  max={1.0}
                  step={0.01}
                  onChange={(highlightCompression) =>
                    onUpdatePostProcess({ highlightCompression })
                  }
                  onDoubleClickReset={() =>
                    onUpdatePostProcess({ highlightCompression: 0.0 })
                  }
                />
              </div>

              <div className="pt-3 border-t border-[#1e2430]">
                <ToneCurveEditor
                  points={postProcess.curvePoints}
                  onChange={(curvePoints) => onUpdatePostProcess({ curvePoints })}
                  disabled={!postProcess.enabled}
                />
              </div>

              <div className="pt-3 border-t border-[#1e2430] space-y-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Color
                </div>
                <SliderRow
                  label="Hue Shift"
                  value={postProcess.hueShift}
                  min={-180}
                  max={180}
                  step={1}
                  decimals={0}
                  unit="°"
                  onChange={(hueShift) => onUpdatePostProcess({ hueShift })}
                  onDoubleClickReset={() => onUpdatePostProcess({ hueShift: 0 })}
                />
                <SliderRow
                  label="Saturation"
                  value={postProcess.saturation}
                  min={0.0}
                  max={2.0}
                  step={0.01}
                  onChange={(saturation) => onUpdatePostProcess({ saturation })}
                  onDoubleClickReset={() => onUpdatePostProcess({ saturation: 1.0 })}
                />
                <SliderRow
                  label="Contrast"
                  value={postProcess.contrast}
                  min={0.5}
                  max={1.5}
                  step={0.01}
                  onChange={(contrast) => onUpdatePostProcess({ contrast })}
                  onDoubleClickReset={() => onUpdatePostProcess({ contrast: 1.0 })}
                />
              </div>

              <div className="pt-3 border-t border-[#1e2430] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Bloom
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Threshold highlight glow
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={postProcess.bloomEnabled}
                    aria-label="Enable Bloom"
                    onClick={() =>
                      onUpdatePostProcess({ bloomEnabled: !postProcess.bloomEnabled })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      postProcess.bloomEnabled
                        ? 'bg-amber-500/25 border-amber-500/60'
                        : 'bg-[#141821] border-[#2a3242]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                        postProcess.bloomEnabled
                          ? 'translate-x-4 bg-amber-400'
                          : 'translate-x-0.5 bg-slate-500'
                      }`}
                    />
                  </button>
                </div>

                <div
                  className={`space-y-2.5 transition-opacity ${
                    postProcess.bloomEnabled ? 'opacity-100' : 'opacity-50'
                  }`}
                >
                  <SliderRow
                    label="Threshold"
                    value={postProcess.bloomThreshold}
                    min={0.3}
                    max={0.95}
                    step={0.01}
                    onChange={(bloomThreshold) =>
                      onUpdatePostProcess({ bloomThreshold })
                    }
                    onDoubleClickReset={() =>
                      onUpdatePostProcess({ bloomThreshold: 0.7 })
                    }
                  />
                  <SliderRow
                    label="Intensity"
                    value={postProcess.bloomIntensity}
                    min={0.0}
                    max={1.5}
                    step={0.01}
                    onChange={(bloomIntensity) =>
                      onUpdatePostProcess({ bloomIntensity })
                    }
                    onDoubleClickReset={() =>
                      onUpdatePostProcess({ bloomIntensity: 0.4 })
                    }
                  />
                  <SliderRow
                    label="Radius"
                    value={postProcess.bloomRadius}
                    min={4}
                    max={32}
                    step={1}
                    decimals={0}
                    unit="px"
                    onChange={(bloomRadius) => onUpdatePostProcess({ bloomRadius })}
                    onDoubleClickReset={() => onUpdatePostProcess({ bloomRadius: 14 })}
                  />
                </div>
              </div>
            </div>
          </CollapsibleSection>
        </div>
      </aside>
    </div>
  );
};
