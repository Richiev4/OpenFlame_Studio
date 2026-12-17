import type {
  AffineMatrix,
  BokehShape,
  Camera,
  FlamePreset,
  GradientCategoryNote,
  GradientCategoryNotes,
  GradientStop,
  SavedFlame,
  SavedGradient,
  SavedScript,
  ScriptCategoryNote,
  ScriptCategoryNotes,
  SolidShadingSettings,
  SubFlameColorMode,
  SubFlameConfig,
  ToneMapping,
  Transform,
  VariationId,
  VariationParams,
  VariationWeights,
} from '../types/flame';
import { cloneSolidShadingSettings } from './FlameRenderer';
import { clamp01, GRADIENT_PRESETS, normalizeGradientStops } from './gradient';
import {
  createDefaultVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  DEFAULT_VARIATION_PARAMS,
  VARIATION_DEFINITIONS,
} from './variations';

const STORAGE_KEY = 'pyroflame.savedFlames.v1';
const SAVED_GRADIENTS_STORAGE_KEY = 'pyroflame.savedGradients.v1';
const SAVED_GRADIENT_NOTES_STORAGE_KEY = 'pyroflame.savedGradientNotes.v1';
const SAVED_SCRIPTS_STORAGE_KEY = 'pyroflame.savedScripts.v1';
const SAVED_SCRIPT_NOTES_STORAGE_KEY = 'pyroflame.savedScriptNotes.v1';
const FAVORITE_SCRIPTS_STORAGE_KEY = 'pyroflame.favoriteScripts.v1';
const GPU_SCRIPTS_STORAGE_KEY = 'pyroflame.gpuScripts.v1';
const RECENT_SCRIPTS_STORAGE_KEY = 'pyroflame.recentScripts.v1';
const VALID_VARIATION_IDS: readonly VariationId[] = VARIATION_DEFINITIONS.map((v) => v.id);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function sanitizeAffine(raw: unknown, fallback: AffineMatrix): AffineMatrix {
  if (!isRecord(raw)) return { ...fallback };
  return {
    a: finiteOr(raw.a, fallback.a),
    b: finiteOr(raw.b, fallback.b),
    c: finiteOr(raw.c, fallback.c),
    d: finiteOr(raw.d, fallback.d),
    e: finiteOr(raw.e, fallback.e),
    f: finiteOr(raw.f, fallback.f),
  };
}

function sanitizeVariationWeights(raw: unknown): VariationWeights {
  const weights = createZeroVariationWeights();
  if (!isRecord(raw)) {
    weights.linear = 1;
    return weights;
  }
  for (const id of VALID_VARIATION_IDS) {
    const value = raw[id];
    if (typeof value === 'number' && Number.isFinite(value)) {
      weights[id] = value;
    }
  }
  return weights;
}

function sanitizeVariationParams(raw: unknown): VariationParams {
  if (!isRecord(raw)) return createDefaultVariationParams();

  const pickGroup = <K extends keyof VariationParams>(key: K): VariationParams[K] => {
    const defaults = DEFAULT_VARIATION_PARAMS[key];
    const source = isRecord(raw[key]) ? (raw[key] as Record<string, unknown>) : null;
    if (!source) return { ...defaults };
    const result = { ...defaults };
    for (const prop of Object.keys(defaults) as Array<keyof VariationParams[K]>) {
      const candidate = source[prop as string];
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        result[prop] = candidate as VariationParams[K][typeof prop];
      }
    }
    return result;
  };

  return {
    julian: pickGroup('julian'),
    juliascope: pickGroup('juliascope'),
    curl: pickGroup('curl'),
    curl3d: pickGroup('curl3d'),
    waves2: pickGroup('waves2'),
    ngon: pickGroup('ngon'),
    mobius: pickGroup('mobius'),
    splits: pickGroup('splits'),
    pie: pickGroup('pie'),
    rectangles: pickGroup('rectangles'),
    fan2: pickGroup('fan2'),
    rings2: pickGroup('rings2'),
    perspective: pickGroup('perspective'),
    bwraps: pickGroup('bwraps'),
    hypertile1: pickGroup('hypertile1'),
    hypertile2: pickGroup('hypertile2'),
    crop: pickGroup('crop'),
    lazysusan: pickGroup('lazysusan'),
    wedge: pickGroup('wedge'),
    wedge_julia: pickGroup('wedge_julia'),
    whorl: pickGroup('whorl'),
    auger: pickGroup('auger'),
    flower: pickGroup('flower'),
    escher: pickGroup('escher'),
    flux: pickGroup('flux'),
    torus3d: pickGroup('torus3d'),
    julian3d: pickGroup('julian3d'),
    juliascope3d: pickGroup('juliascope3d'),
    julia3dz: pickGroup('julia3dz'),
    mandelbulb: pickGroup('mandelbulb'),
    menger_sponge: pickGroup('menger_sponge'),
    sierpinski3d: pickGroup('sierpinski3d'),
    supershape3d: pickGroup('supershape3d'),
    helix3d: pickGroup('helix3d'),
    mobius_strip: pickGroup('mobius_strip'),
    primitives3d: pickGroup('primitives3d'),
    waves2_3d: pickGroup('waves2_3d'),
    splits3d: pickGroup('splits3d'),
  };
}

function sanitizeSubFlamePresetRaw(raw: unknown): FlamePreset | null {
  if (!isRecord(raw) || !Array.isArray(raw.transforms)) return null;

  const transforms: Transform[] = [];
  raw.transforms.forEach((item, index) => {
    const parsed = sanitizeTransform(item, index, false, false);
    if (parsed) transforms.push(parsed);
  });

  if (transforms.length === 0) return null;

  const finalTransforms: Transform[] = [];
  if (Array.isArray(raw.finalTransforms)) {
    raw.finalTransforms.forEach((item, index) => {
      const parsed = sanitizeTransform(item, index, true, false);
      if (parsed) finalTransforms.push(parsed);
    });
  }

  const shading3D = isRecord(raw.shading3D)
    ? cloneSolidShadingSettings(raw.shading3D as Partial<SolidShadingSettings>)
    : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim()
        : `subflame-${Date.now()}`,
    name:
      typeof raw.name === 'string' && raw.name.trim().length > 0
        ? raw.name.trim().slice(0, 64)
        : 'SubFlame',
    transforms,
    finalTransforms,
    camera: sanitizeCamera(raw.camera),
    toneMapping: sanitizeToneMapping(raw.toneMapping),
    gradientStops: sanitizeGradientStops(raw.gradientStops),
    transparentBackground: Boolean(raw.transparentBackground),
    ...(shading3D ? { shading3D } : {}),
  };
}

function sanitizeSubFlameConfig(raw: unknown): SubFlameConfig | undefined {
  if (!isRecord(raw)) return undefined;
  const preset = sanitizeSubFlamePresetRaw(raw.preset);
  if (!preset) return undefined;

  const colorMode: SubFlameColorMode =
    raw.colorMode === 'parent' ||
    raw.colorMode === 'subflame' ||
    raw.colorMode === 'blend'
      ? raw.colorMode
      : 'blend';

  return {
    preset,
    colorMode,
    scale: Math.max(0.1, Math.min(3.0, finiteOr(raw.scale, 1.0))),
    offsetX: finiteOr(raw.offsetX, 0.0),
    offsetY: finiteOr(raw.offsetY, 0.0),
  };
}

function sanitizeTransform(
  raw: unknown,
  index: number,
  isFinal = false,
  allowSubflame = true
): Transform | null {
  if (!isRecord(raw)) return null;
  const affine = sanitizeAffine(raw, createIdentityAffine());
  const postTransformEnabled = Boolean(raw.postTransformEnabled);
  const postTransform = isRecord(raw.postTransform)
    ? sanitizeAffine(raw.postTransform, createIdentityAffine())
    : undefined;
  const enabled = isFinal ? raw.enabled !== false : undefined;
  const variationWeights = sanitizeVariationWeights(raw.variationWeights);
  if (!allowSubflame) {
    variationWeights.subflame = 0;
  }
  const subflameConfig = allowSubflame
    ? sanitizeSubFlameConfig(raw.subflameConfig)
    : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim()
        : `${isFinal ? 'fx' : 'tx'}-${Date.now()}-${index}`,
    name:
      typeof raw.name === 'string' && raw.name.trim().length > 0
        ? raw.name.trim().slice(0, 60)
        : isFinal
          ? `FX ${index + 1}`
          : `Transform ${index + 1}`,
    ...affine,
    weight: Math.max(0.01, finiteOr(raw.weight, isFinal ? 1.0 : 0.5)),
    colorIndex: clamp01(finiteOr(raw.colorIndex, 0.5)),
    variationWeights,
    variationParams: sanitizeVariationParams(raw.variationParams),
    ...(subflameConfig ? { subflameConfig } : {}),
    postTransform,
    postTransformEnabled,
    ...(isFinal ? { enabled } : {}),
  };
}

function sanitizeCamera(raw: unknown): Camera {
  if (!isRecord(raw)) {
    return { x: 0, y: 0, zoom: 0.6, rotation: 0 };
  }
  const camPitch =
    typeof raw.camPitch === 'number' && Number.isFinite(raw.camPitch)
      ? Math.max(-180, Math.min(180, raw.camPitch))
      : undefined;
  const camYaw =
    typeof raw.camYaw === 'number' && Number.isFinite(raw.camYaw)
      ? Math.max(-180, Math.min(180, raw.camYaw))
      : undefined;
  const camBank =
    typeof raw.camBank === 'number' && Number.isFinite(raw.camBank)
      ? Math.max(-180, Math.min(180, raw.camBank))
      : undefined;
  const camZ =
    typeof raw.camZ === 'number' && Number.isFinite(raw.camZ)
      ? Math.max(-3, Math.min(3, raw.camZ))
      : undefined;
  const camPerspective =
    typeof raw.camPerspective === 'number' && Number.isFinite(raw.camPerspective)
      ? Math.max(0, Math.min(1, raw.camPerspective))
      : undefined;
  const camDOF =
    typeof raw.camDOF === 'number' && Number.isFinite(raw.camDOF)
      ? Math.max(0, Math.min(1, raw.camDOF))
      : undefined;
  const camZFocus =
    typeof raw.camZFocus === 'number' && Number.isFinite(raw.camZFocus)
      ? Math.max(-3, Math.min(3, raw.camZFocus))
      : undefined;
  const camDOFShape: BokehShape | undefined =
    raw.camDOFShape === 'circle' ||
    raw.camDOFShape === 'polygon' ||
    raw.camDOFShape === 'ring' ||
    raw.camDOFShape === 'star' ||
    raw.camDOFShape === 'heart'
      ? raw.camDOFShape
      : undefined;
  const camDOFSides =
    typeof raw.camDOFSides === 'number' && Number.isFinite(raw.camDOFSides)
      ? Math.max(3, Math.min(12, Math.round(raw.camDOFSides)))
      : undefined;
  const camDOFExponent =
    typeof raw.camDOFExponent === 'number' && Number.isFinite(raw.camDOFExponent)
      ? Math.max(0.5, Math.min(4, raw.camDOFExponent))
      : undefined;

  return {
    x: finiteOr(raw.x, 0),
    y: finiteOr(raw.y, 0),
    zoom: Math.max(0.05, Math.min(40, finiteOr(raw.zoom, 0.6))),
    rotation: finiteOr(raw.rotation, 0),
    ...(camPitch !== undefined ? { camPitch } : {}),
    ...(camYaw !== undefined ? { camYaw } : {}),
    ...(camBank !== undefined ? { camBank } : {}),
    ...(camZ !== undefined ? { camZ } : {}),
    ...(camPerspective !== undefined ? { camPerspective } : {}),
    ...(camDOF !== undefined ? { camDOF } : {}),
    ...(camZFocus !== undefined ? { camZFocus } : {}),
    ...(camDOFShape !== undefined ? { camDOFShape } : {}),
    ...(camDOFSides !== undefined ? { camDOFSides } : {}),
    ...(camDOFExponent !== undefined ? { camDOFExponent } : {}),
  };
}

function sanitizeToneMapping(raw: unknown): ToneMapping {
  if (!isRecord(raw)) {
    return { gamma: 2.2, brightness: 4.5, vibrancy: 0.75 };
  }
  return {
    gamma: Math.max(0.5, Math.min(5, finiteOr(raw.gamma, 2.2))),
    brightness: Math.max(0.5, Math.min(20, finiteOr(raw.brightness, 4.5))),
    vibrancy: clamp01(finiteOr(raw.vibrancy, 0.75)),
  };
}

function sanitizeGradientStops(raw: unknown): GradientStop[] {
  if (!Array.isArray(raw)) {
    return normalizeGradientStops(GRADIENT_PRESETS[0].stops);
  }
  const stops: GradientStop[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.color !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(item.color.trim())) {
      continue;
    }
    const stop: GradientStop = {
      position: clamp01(finiteOr(item.position, 0)),
      color: item.color.trim(),
    };
    if (item.hard === true) {
      stop.hard = true;
    }
    stops.push(stop);
  }
  return normalizeGradientStops(stops.length >= 2 ? stops : GRADIENT_PRESETS[0].stops);
}

export function sanitizeSavedFlame(raw: unknown): SavedFlame | null {
  if (!isRecord(raw) || !Array.isArray(raw.transforms)) return null;

  const transforms: Transform[] = [];
  raw.transforms.forEach((item, index) => {
    const parsed = sanitizeTransform(item, index);
    if (parsed) transforms.push(parsed);
  });

  if (transforms.length === 0) return null;

  const id =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? raw.id.trim()
      : `saved-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim().slice(0, 64)
      : 'Untitled Flame';

  const savedAt = finiteOr(raw.savedAt, Date.now());
  const thumbnail =
    typeof raw.thumbnail === 'string' && raw.thumbnail.startsWith('data:image/')
      ? raw.thumbnail
      : undefined;

  const finalTransforms: Transform[] = [];
  if (Array.isArray(raw.finalTransforms)) {
    raw.finalTransforms.forEach((item, index) => {
      const parsed = sanitizeTransform(item, index, true);
      if (parsed) finalTransforms.push(parsed);
    });
  } else if (isRecord(raw.finalTransform)) {
    const legacyFinal = sanitizeTransform(raw.finalTransform, 0, true);
    if (legacyFinal) {
      finalTransforms.push({
        ...legacyFinal,
        enabled: raw.finalTransformEnabled !== false,
      });
    }
  }

  const shading3D = isRecord(raw.shading3D)
    ? cloneSolidShadingSettings(raw.shading3D as Partial<SolidShadingSettings>)
    : undefined;

  return {
    id,
    name,
    transforms,
    finalTransforms,
    camera: sanitizeCamera(raw.camera),
    toneMapping: sanitizeToneMapping(raw.toneMapping),
    gradientStops: sanitizeGradientStops(raw.gradientStops),
    transparentBackground: Boolean(raw.transparentBackground),
    ...(shading3D ? { shading3D } : {}),
    savedAt,
    thumbnail,
  };
}

export function loadSavedFlames(): SavedFlame[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const flames: SavedFlame[] = [];
    for (const entry of parsed) {
      const sanitized = sanitizeSavedFlame(entry);
      if (sanitized) flames.push(sanitized);
    }
    return flames.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function persistSavedFlames(flames: readonly SavedFlame[]): {
  ok: boolean;
  error?: string;
} {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(flames));
    return { ok: true };
  } catch {
    try {
      const compact = flames.map(({ thumbnail: _thumb, ...rest }) => rest);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Browser storage is full. Export flames as JSON or delete older saves.',
      };
    }
  }
}

function decodeCompactHexStrip(hexStrip: string): GradientStop[] | null {
  const cleaned = hexStrip.trim();
  if (cleaned.length < 12 || cleaned.length % 6 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) return null;
  const count = cleaned.length / 6;
  if (count < 2) return null;
  const last = count - 1;
  const stops: GradientStop[] = [];
  for (let i = 0; i < count; i++) {
    stops.push({
      position: Number((i / last).toFixed(4)),
      color: `#${cleaned.slice(i * 6, i * 6 + 6)}`,
    });
  }
  return stops;
}

function encodeCompactHexStrip(stops: readonly GradientStop[]): string | null {
  if (stops.length < 2) return null;
  const last = stops.length - 1;
  let hexStrip = '';
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    if (stop.hard) return null;
    const expectedPos = i / last;
    if (Math.abs(stop.position - expectedPos) > 0.0005) return null;
    const match = stop.color.trim().match(/^#([0-9a-fA-F]{6})$/);
    if (!match) return null;
    hexStrip += match[1].toLowerCase();
  }
  return hexStrip;
}

export function sanitizeSavedGradient(raw: unknown): SavedGradient | null {
  if (!isRecord(raw)) return null;

  let validStops: GradientStop[] = [];
  if (typeof raw.hexStrip === 'string') {
    const decoded = decodeCompactHexStrip(raw.hexStrip);
    if (decoded) {
      validStops = decoded;
    }
  }

  if (validStops.length < 2 && Array.isArray(raw.stops)) {
    for (const item of raw.stops) {
      if (!isRecord(item)) continue;
      if (
        typeof item.color !== 'string' ||
        !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(item.color.trim())
      ) {
        continue;
      }
      const stop: GradientStop = {
        position: clamp01(finiteOr(item.position, 0)),
        color: item.color.trim(),
      };
      if (item.hard === true) {
        stop.hard = true;
      }
      validStops.push(stop);
    }
  }

  if (validStops.length < 2) return null;

  const id =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? raw.id.trim()
      : `grad-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim().slice(0, 64)
      : 'Saved Gradient';

  const category =
    typeof raw.category === 'string' && raw.category.trim().length > 0
      ? raw.category.trim().slice(0, 64)
      : undefined;

  return {
    id,
    name,
    stops: normalizeGradientStops(validStops),
    savedAt: finiteOr(raw.savedAt, Date.now()),
    ...(category ? { category } : {}),
  };
}

export function loadSavedGradients(): SavedGradient[] {
  try {
    const raw = window.localStorage.getItem(SAVED_GRADIENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const gradients: SavedGradient[] = [];
    for (const entry of parsed) {
      const sanitized = sanitizeSavedGradient(entry);
      if (sanitized) gradients.push(sanitized);
    }
    return gradients.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function persistSavedGradients(gradients: readonly SavedGradient[]): {
  ok: boolean;
  error?: string;
} {
  try {
    const serialized = gradients.map((grad) => {
      const hexStrip = encodeCompactHexStrip(grad.stops);
      if (hexStrip) {
        return {
          id: grad.id,
          name: grad.name,
          savedAt: grad.savedAt,
          ...(grad.category ? { category: grad.category } : {}),
          hexStrip,
        };
      }
      return {
        id: grad.id,
        name: grad.name,
        savedAt: grad.savedAt,
        ...(grad.category ? { category: grad.category } : {}),
        stops: grad.stops,
      };
    });
    window.localStorage.setItem(SAVED_GRADIENTS_STORAGE_KEY, JSON.stringify(serialized));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Browser storage is full. Gradients remain available for this session, or delete older categories to free space.',
    };
  }
}

export function loadGradientCategoryNotes(): GradientCategoryNotes {
  try {
    const raw = window.localStorage.getItem(SAVED_GRADIENT_NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const result: GradientCategoryNotes = {};
    for (const [category, value] of Object.entries(parsed)) {
      const cleanCat = category.trim().slice(0, 64);
      if (!cleanCat || !Array.isArray(value)) continue;
      const notes: GradientCategoryNote[] = [];
      for (const entry of value) {
        if (!isRecord(entry)) continue;
        if (typeof entry.filename !== 'string' || typeof entry.content !== 'string') continue;
        const filename = entry.filename.trim().slice(0, 96);
        const content = entry.content.trim();
        if (!filename || !content) continue;
        notes.push({ filename, content });
      }
      if (notes.length > 0) {
        result[cleanCat] = notes;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function persistGradientCategoryNotes(notes: GradientCategoryNotes): {
  ok: boolean;
  error?: string;
} {
  try {
    window.localStorage.setItem(SAVED_GRADIENT_NOTES_STORAGE_KEY, JSON.stringify(notes));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Browser storage is full; category .txt notes will stay available for this session.',
    };
  }
}

function sanitizeSavedScript(raw: unknown): SavedScript | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.code !== 'string' || !raw.code.trim()) return null;

  const id =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? raw.id.trim()
      : `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim().slice(0, 64)
      : 'Custom Script';
  const savedAt = finiteOr(raw.savedAt, Date.now());
  const category =
    typeof raw.category === 'string' && raw.category.trim().length > 0
      ? raw.category.trim().slice(0, 64)
      : undefined;
  const filename =
    typeof raw.filename === 'string' && raw.filename.trim().length > 0
      ? raw.filename.trim().slice(0, 96)
      : undefined;
  const description =
    typeof raw.description === 'string' && raw.description.trim().length > 0
      ? raw.description.trim().slice(0, 180)
      : undefined;

  return {
    id,
    name,
    code: raw.code,
    savedAt,
    ...(category ? { category } : {}),
    ...(filename ? { filename } : {}),
    ...(description ? { description } : {}),
  };
}

export function loadSavedScripts(): SavedScript[] {
  try {
    const raw = window.localStorage.getItem(SAVED_SCRIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const scripts: SavedScript[] = [];
    for (const entry of parsed) {
      const sanitized = sanitizeSavedScript(entry);
      if (sanitized) scripts.push(sanitized);
    }
    return scripts.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export const SAVED_SCRIPTS_UPDATED_EVENT = 'pyroflame:saved-scripts-updated';

export function persistSavedScripts(scripts: readonly SavedScript[]): {
  ok: boolean;
  error?: string;
} {
  try {
    window.localStorage.setItem(SAVED_SCRIPTS_STORAGE_KEY, JSON.stringify(scripts));
    window.dispatchEvent(
      new CustomEvent<readonly SavedScript[]>(SAVED_SCRIPTS_UPDATED_EVENT, {
        detail: scripts,
      })
    );
    return { ok: true };
  } catch {
    window.dispatchEvent(
      new CustomEvent<readonly SavedScript[]>(SAVED_SCRIPTS_UPDATED_EVENT, {
        detail: scripts,
      })
    );
    return {
      ok: false,
      error:
        'Browser storage is full. Scripts remain available for this session, or delete older categories to free space.',
    };
  }
}

function sanitizeScriptCategoryNotesRecord(raw: unknown): ScriptCategoryNotes {
  if (!isRecord(raw)) return {};
  const result: ScriptCategoryNotes = {};
  for (const [category, value] of Object.entries(raw)) {
    const cleanCat = category.trim().slice(0, 64);
    if (!cleanCat || !Array.isArray(value)) continue;
    const notes: ScriptCategoryNote[] = [];
    for (const entry of value) {
      if (!isRecord(entry)) continue;
      if (typeof entry.filename !== 'string' || typeof entry.content !== 'string') continue;
      const filename = entry.filename.trim().slice(0, 96);
      const content = entry.content.trim();
      if (!filename || !content) continue;
      notes.push({ filename, content });
    }
    if (notes.length > 0) {
      result[cleanCat] = notes;
    }
  }
  return result;
}

export function loadScriptCategoryNotes(): ScriptCategoryNotes {
  try {
    const raw = window.localStorage.getItem(SAVED_SCRIPT_NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return sanitizeScriptCategoryNotesRecord(parsed);
  } catch {
    return {};
  }
}

export function persistScriptCategoryNotes(notes: ScriptCategoryNotes): {
  ok: boolean;
  error?: string;
} {
  try {
    window.localStorage.setItem(SAVED_SCRIPT_NOTES_STORAGE_KEY, JSON.stringify(notes));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Browser storage is full; script category notes will stay available for this session.',
    };
  }
}

function loadStringKeyList(storageKey: string, maxItems: number): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string') continue;
      const trimmed = entry.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
      if (result.length >= maxItems) break;
    }
    return result;
  } catch {
    return [];
  }
}

function persistStringKeyList(storageKey: string, keys: readonly string[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(keys));
  } catch {
    // Ignore storage quota errors for lightweight quick-access lists.
  }
}

export function loadFavoriteScriptKeys(): string[] {
  return loadStringKeyList(FAVORITE_SCRIPTS_STORAGE_KEY, 100);
}

export function persistFavoriteScriptKeys(keys: readonly string[]): void {
  persistStringKeyList(FAVORITE_SCRIPTS_STORAGE_KEY, keys);
}

export function loadGpuScriptKeys(): string[] {
  return loadStringKeyList(GPU_SCRIPTS_STORAGE_KEY, 500);
}

export function persistGpuScriptKeys(keys: readonly string[]): void {
  persistStringKeyList(GPU_SCRIPTS_STORAGE_KEY, keys);
}

export function loadRecentScriptKeys(): string[] {
  return loadStringKeyList(RECENT_SCRIPTS_STORAGE_KEY, 12);
}

export function persistRecentScriptKeys(keys: readonly string[]): void {
  persistStringKeyList(RECENT_SCRIPTS_STORAGE_KEY, keys);
}

export function captureCanvasThumbnail(
  canvas: HTMLCanvasElement | null
): string | undefined {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return undefined;
  try {
    const targetWidth = 240;
    const targetHeight = 150;
    const offscreen = document.createElement('canvas');
    offscreen.width = targetWidth;
    offscreen.height = targetHeight;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return undefined;

    ctx.fillStyle = '#07080b';
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    const srcAspect = canvas.width / canvas.height;
    const dstAspect = targetWidth / targetHeight;
    let sx = 0;
    let sy = 0;
    let sw = canvas.width;
    let sh = canvas.height;

    if (srcAspect > dstAspect) {
      sw = canvas.height * dstAspect;
      sx = (canvas.width - sw) * 0.5;
    } else {
      sh = canvas.width / dstAspect;
      sy = (canvas.height - sh) * 0.5;
    }

    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
    return offscreen.toDataURL('image/jpeg', 0.78);
  } catch {
    return undefined;
  }
}

export function slugifyFilename(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'flame';
}

function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportFlameToJson(flame: FlamePreset): void {
  const payload = {
    format: 'openflame',
    version: 1,
    id: flame.id,
    name: flame.name,
    camera: flame.camera,
    toneMapping: flame.toneMapping,
    gradientStops: flame.gradientStops,
    transparentBackground: flame.transparentBackground,
    transforms: flame.transforms,
    finalTransforms: flame.finalTransforms,
    ...(flame.postProcess ? { postProcess: flame.postProcess } : {}),
    ...(flame.shading3D ? { shading3D: flame.shading3D } : {}),
  };

  downloadJsonFile(`${slugifyFilename(flame.name)}.flame.json`, payload);
}

export function exportFlameLibraryToJson(flames: readonly SavedFlame[]): void {
  const now = new Date();
  const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const payload = {
    format: 'openflame-library',
    version: 1,
    exportedAt: now.toISOString(),
    flames: flames.map((flame) => ({
      id: flame.id,
      name: flame.name,
      savedAt: flame.savedAt,
      thumbnail: flame.thumbnail,
      camera: flame.camera,
      toneMapping: flame.toneMapping,
      gradientStops: flame.gradientStops,
      transparentBackground: flame.transparentBackground,
      transforms: flame.transforms,
      finalTransforms: flame.finalTransforms,
      ...(flame.postProcess ? { postProcess: flame.postProcess } : {}),
      ...(flame.shading3D ? { shading3D: flame.shading3D } : {}),
    })),
  };

  downloadJsonFile(`openflame-library-${dateStamp}.json`, payload);
}

export function parseFlameJson(jsonText: string, fallbackName?: string): SavedFlame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('File is not valid JSON.');
  }

  if (!isRecord(parsed)) {
    throw new Error('JSON must contain a flame object.');
  }

  const candidate = {
    ...parsed,
    id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name:
      typeof parsed.name === 'string' && parsed.name.trim().length > 0
        ? parsed.name.trim()
        : fallbackName?.replace(/(\.flame)?\.json$/i, '') || 'Imported Flame',
    savedAt: Date.now(),
  };

  const sanitized = sanitizeSavedFlame(candidate);
  if (!sanitized) {
    throw new Error('Flame JSON is missing valid transforms.');
  }
  return sanitized;
}

export interface ImportedFlameResult {
  kind: 'single' | 'library';
  flames: SavedFlame[];
}

export function parseFlameImportJson(
  jsonText: string,
  fallbackName?: string
): ImportedFlameResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('File is not valid JSON.');
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.flames)
      ? parsed.flames
      : null;

  if (rawList !== null) {
    const baseTime = Date.now();
    const flames: SavedFlame[] = [];
    rawList.forEach((entry, index) => {
      if (!isRecord(entry)) return;
      const sanitized = sanitizeSavedFlame({
        ...entry,
        id: `saved-${baseTime}-${index}-${Math.random().toString(36).slice(2, 7)}`,
        savedAt: finiteOr(entry.savedAt, baseTime - index),
      });
      if (sanitized) {
        flames.push(sanitized);
      }
    });

    if (flames.length === 0) {
      throw new Error('Library JSON contains no valid flames.');
    }

    return { kind: 'library', flames };
  }

  return {
    kind: 'single',
    flames: [parseFlameJson(jsonText, fallbackName)],
  };
}

export function exportScriptLibraryToJson(
  scripts: readonly SavedScript[],
  categoryNotes: ScriptCategoryNotes
): void {
  const now = new Date();
  const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const activeCategories = new Set(
    scripts.map((s) => s.category).filter((c): c is string => Boolean(c))
  );
  const filteredNotes: ScriptCategoryNotes = {};
  for (const [cat, notes] of Object.entries(categoryNotes)) {
    if (activeCategories.has(cat) && notes.length > 0) {
      filteredNotes[cat] = notes;
    }
  }

  const payload = {
    format: 'openflame-scripts-library',
    version: 1,
    exportedAt: now.toISOString(),
    scripts: scripts.map((script) => ({
      id: script.id,
      name: script.name,
      code: script.code,
      savedAt: script.savedAt,
      ...(script.category ? { category: script.category } : {}),
      ...(script.filename ? { filename: script.filename } : {}),
      ...(script.description ? { description: script.description } : {}),
    })),
    categoryNotes: filteredNotes,
  };

  downloadJsonFile(`openflame-scripts-library-${dateStamp}.json`, payload);
}

export interface ImportedScriptLibraryResult {
  scripts: SavedScript[];
  categoryNotes: ScriptCategoryNotes;
}

export function parseScriptLibraryBackupJson(jsonText: string): ImportedScriptLibraryResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  const rawScripts = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.scripts)
      ? parsed.scripts
      : null;

  if (rawScripts === null) {
    throw new Error('JSON file is not a valid scripts library backup.');
  }

  const baseTime = Date.now();
  const scripts: SavedScript[] = [];
  rawScripts.forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const sanitized = sanitizeSavedScript({
      ...entry,
      savedAt: finiteOr(entry.savedAt, baseTime - index),
    });
    if (sanitized) {
      scripts.push(sanitized);
    }
  });

  if (scripts.length === 0) {
    throw new Error('Scripts library backup contains no valid scripts.');
  }

  const categoryNotes = isRecord(parsed)
    ? sanitizeScriptCategoryNotesRecord(parsed.categoryNotes)
    : {};

  return { scripts, categoryNotes };
}

