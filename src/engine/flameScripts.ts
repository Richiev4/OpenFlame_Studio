import type {
  Camera,
  FlamePreset,
  GradientStop,
  SavedScript,
  ToneMapping,
  Transform,
  VariationId,
  VariationParams,
  VariationWeights,
} from '../types/flame';
import { cloneGradientStops } from './gradient';
import { clonePostProcessSettings } from './postProcess';
import { clonePreset, createDefaultFinalTransform } from './presets';
import {
  cloneVariationParams,
  createDefaultVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  VARIATION_DEFINITIONS,
} from './variations';
import { isJwfScript, runJwfScript } from './jwfScriptRunner';

export type FlameScriptCategory = 'Wrap & Tile' | 'Symmetry' | 'Organic' | 'Lens';

export interface FlameScript {
  id: string;
  name: string;
  description: string;
  category: FlameScriptCategory;
  apply: (flame: FlamePreset) => FlamePreset;
}

export interface CreateTransformOptions {
  id?: string;
  name?: string;
  a?: number;
  b?: number;
  c?: number;
  d?: number;
  e?: number;
  f?: number;
  weight?: number;
  colorIndex?: number;
  variations?: Partial<VariationWeights>;
  variationWeights?: Partial<VariationWeights>;
  variationParams?: {
    [K in keyof VariationParams]?: Partial<VariationParams[K]>;
  };
  postTransformEnabled?: boolean;
  enabled?: boolean;
}

export interface FlameScriptHelpers {
  createTransform: (options?: CreateTransformOptions) => Transform;
  createFinalTransform: (options?: CreateTransformOptions) => Transform;
  degToRad: (degrees: number) => number;
  randomRange: (min: number, max: number) => number;
  randomInt: (min: number, max: number) => number;
  scaleTransform: (tx: Transform, factor: number, includeTranslation?: boolean) => Transform;
  rotateTransform: (tx: Transform, degrees: number) => Transform;
  harmonizeColors: (transforms: Transform[]) => void;
}

export interface CustomScriptResult {
  flame?: FlamePreset;
  error?: string;
}

const VALID_VARIATION_IDS = new Set<VariationId>(
  VARIATION_DEFINITIONS.map((def) => def.id)
);

const MAX_TRANSFORMS = 64;
const MAX_FINAL_TRANSFORMS = 16;

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function degToRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function randomInt(min: number, max: number): number {
  const low = Math.ceil(Math.min(min, max));
  const high = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

function deepCloneFlame(flame: FlamePreset): FlamePreset {
  const cloned = clonePreset(flame);
  const camPitch = cloned.camera.camPitch ?? cloned.camPitch ?? 0;
  const camYaw = cloned.camera.camYaw ?? cloned.camYaw ?? 0;
  const camPerspective = cloned.camera.camPerspective ?? cloned.camPerspective ?? 0;
  const camDOF = cloned.camera.camDOF ?? cloned.camDOF ?? 0;
  const camZFocus = cloned.camera.camZFocus ?? cloned.camZFocus ?? 0;

  return {
    ...cloned,
    camera: {
      ...cloned.camera,
      camPitch,
      camYaw,
      camPerspective,
      camDOF,
      camZFocus,
    },
    camPitch,
    camYaw,
    camPerspective,
    camDOF,
    camZFocus,
    postProcess: clonePostProcessSettings(flame.postProcess),
  };
}

function buildWeights(overrides?: Partial<VariationWeights>): VariationWeights {
  const weights = createZeroVariationWeights();
  if (!overrides) {
    weights.linear = 1;
    return weights;
  }
  let hasAny = false;
  for (const key of Object.keys(overrides) as VariationId[]) {
    if (!VALID_VARIATION_IDS.has(key)) continue;
    const raw = overrides[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      weights[key] = round3(raw);
      if (raw !== 0) hasAny = true;
    }
  }
  if (!hasAny) {
    weights.linear = 1;
  }
  return weights;
}

export function createScriptTransform(options: CreateTransformOptions = {}): Transform {
  const variationOverrides = options.variations ?? options.variationWeights;
  return {
    id: options.id ?? uid('script-tx'),
    name: options.name,
    a: round3(options.a ?? 1),
    b: round3(options.b ?? 0),
    c: round3(options.c ?? 0),
    d: round3(options.d ?? 0),
    e: round3(options.e ?? 1),
    f: round3(options.f ?? 0),
    weight: round3(Math.max(0.01, options.weight ?? 1)),
    colorIndex: round3(clamp(options.colorIndex ?? 0.5, 0, 1)),
    variationWeights: buildWeights(variationOverrides),
    variationParams: createDefaultVariationParams(options.variationParams),
    postTransform: createIdentityAffine(),
    postTransformEnabled: Boolean(options.postTransformEnabled),
  };
}

export function createScriptFinalTransform(
  options: CreateTransformOptions = {}
): Transform {
  const base = createDefaultFinalTransform();
  const variationOverrides = options.variations ?? options.variationWeights;
  return {
    ...base,
    id: options.id ?? uid('script-fx'),
    name: options.name ?? base.name,
    a: round3(options.a ?? 1),
    b: round3(options.b ?? 0),
    c: round3(options.c ?? 0),
    d: round3(options.d ?? 0),
    e: round3(options.e ?? 1),
    f: round3(options.f ?? 0),
    weight: round3(Math.max(0.01, options.weight ?? 1)),
    colorIndex: round3(clamp(options.colorIndex ?? 0.5, 0, 1)),
    variationWeights: buildWeights(variationOverrides),
    variationParams: createDefaultVariationParams(options.variationParams),
    postTransform: createIdentityAffine(),
    postTransformEnabled: Boolean(options.postTransformEnabled),
    enabled: options.enabled !== false,
  };
}

function scaleTransform(
  tx: Transform,
  factor: number,
  includeTranslation = true
): Transform {
  tx.a = round3(tx.a * factor);
  tx.b = round3(tx.b * factor);
  tx.d = round3(tx.d * factor);
  tx.e = round3(tx.e * factor);
  if (includeTranslation) {
    tx.c = round3(tx.c * factor);
    tx.f = round3(tx.f * factor);
  }
  return tx;
}

function rotateTransform(tx: Transform, degrees: number): Transform {
  const rad = degToRad(degrees);
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const nextA = tx.a * cosA - tx.d * sinA;
  const nextD = tx.a * sinA + tx.d * cosA;
  const nextB = tx.b * cosA - tx.e * sinA;
  const nextE = tx.b * sinA + tx.e * cosA;
  tx.a = round3(nextA);
  tx.b = round3(nextB);
  tx.d = round3(nextD);
  tx.e = round3(nextE);
  return tx;
}

function harmonizeColors(transforms: Transform[]): void {
  const count = transforms.length;
  if (count === 0) return;
  if (count === 1) {
    transforms[0].colorIndex = 0.5;
    return;
  }
  for (let i = 0; i < count; i++) {
    transforms[i].colorIndex = round3(0.08 + (i / (count - 1)) * 0.84);
  }
}

function stripScriptSuffix(name: string): string {
  return name.replace(/\s*·\s*[^·]+$/u, '').trim() || name.trim() || 'Flame';
}

function applyJulianize(flame: FlamePreset, seedOffset?: number): FlamePreset {
  const next = deepCloneFlame(flame);
  const scaleFactor =
    seedOffset !== undefined ? round3(0.65 * randomRange(0.9, 1.1)) : 0.65;

  for (const tx of next.transforms) {
    scaleTransform(tx, scaleFactor, true);
  }

  const power =
    seedOffset !== undefined
      ? 3 + (seedOffset % 4)
      : randomInt(3, 6);
  const dist =
    seedOffset !== undefined ? round3(randomRange(0.85, 1.25)) : 1.0;
  const angle = seedOffset !== undefined ? randomRange(-25, 25) : 0;

  const julianTx = createScriptTransform({
    name: `Julian (p=${power})`,
    weight: 1.4,
    colorIndex: 0.9,
    variations: { julian: 1.0 },
    variationParams: {
      julian: { power, dist },
    },
  });

  if (angle !== 0) {
    rotateTransform(julianTx, angle);
  }

  next.transforms.push(julianTx);
  harmonizeColors(next.transforms);
  next.name = `${stripScriptSuffix(flame.name)} · Julianize`;
  return next;
}

function applyBubbleWrapFrame(flame: FlamePreset, varied = false): FlamePreset {
  const next = deepCloneFlame(flame);
  const cellsize = varied ? round3(randomRange(0.8, 1.45)) : 1.1;
  const space = varied ? round3(randomRange(-0.08, 0.22)) : 0.05;
  const gain = varied ? round3(randomRange(1.6, 2.8)) : 2.2;

  const fx = createScriptFinalTransform({
    name: 'Bubble-Wrap Frame',
    variations: { bwraps: 1.0 },
    variationParams: {
      bwraps: { cellsize, space, gain },
    },
    enabled: true,
  });

  if (varied) {
    rotateTransform(fx, randomRange(-35, 35));
    fx.c = round3(randomRange(-0.18, 0.18));
    fx.f = round3(randomRange(-0.18, 0.18));
  }

  next.finalTransforms.push(fx);
  next.name = `${stripScriptSuffix(flame.name)} · Bubble-Wrap`;
  return next;
}

function applySixFoldKaleidoscope(flame: FlamePreset, varied = false): FlamePreset {
  const next = deepCloneFlame(flame);
  const baseWeight = varied ? round3(randomRange(0.85, 1.15)) : 1.0;

  for (let k = 1; k <= 5; k++) {
    const degrees = k * 60;
    const rad = degToRad(degrees);
    const cosA = round3(Math.cos(rad));
    const sinA = round3(Math.sin(rad));
    next.transforms.push(
      createScriptTransform({
        name: `Kaleido ${degrees}°`,
        a: cosA,
        b: round3(-sinA),
        c: 0,
        d: sinA,
        e: cosA,
        f: 0,
        weight: baseWeight,
        colorIndex: round3(k / 6),
        variations: { linear: 1.0 },
      })
    );
  }

  const curlScale = varied ? round3(randomRange(0.45, 0.68)) : 0.56;
  const curlC1 = varied ? round3(randomRange(0.15, 0.55)) : 0.28;
  const curlC2 = varied ? round3(randomRange(-0.18, 0.24)) : 0.08;
  const curlAccent = createScriptTransform({
    name: 'Curl Accent',
    a: curlScale,
    b: 0,
    c: varied ? round3(randomRange(-0.12, 0.12)) : 0.05,
    d: 0,
    e: curlScale,
    f: varied ? round3(randomRange(-0.12, 0.12)) : -0.05,
    weight: varied ? round3(randomRange(0.25, 0.55)) : 0.35,
    colorIndex: 0.92,
    variations: { curl: 0.85, linear: 0.15 },
    variationParams: {
      curl: { c1: curlC1, c2: curlC2 },
    },
  });

  if (varied) {
    rotateTransform(curlAccent, randomRange(-45, 45));
  }

  next.transforms.push(curlAccent);
  next.name = `${stripScriptSuffix(flame.name)} · 6-Fold Kaleido`;
  return next;
}

function applyLoonieOrbLens(flame: FlamePreset, varied = false): FlamePreset {
  const next = deepCloneFlame(flame);
  const loonieWeight = varied ? round3(randomRange(0.6, 1.05)) : 0.8;
  const sphericalWeight = varied ? round3(randomRange(0.18, 0.48)) : 0.3;
  const scale = varied ? round3(randomRange(0.68, 0.92)) : 0.8;

  const orbTx = createScriptTransform({
    name: 'Loonie Orb Lens',
    a: scale,
    b: 0,
    c: varied ? round3(randomRange(-0.15, 0.15)) : 0,
    d: 0,
    e: scale,
    f: varied ? round3(randomRange(-0.15, 0.15)) : 0,
    weight: varied ? round3(randomRange(0.65, 1.15)) : 0.85,
    colorIndex: 0.65,
    variations: {
      loonie: loonieWeight,
      spherical: sphericalWeight,
    },
  });

  if (varied) {
    rotateTransform(orbTx, randomRange(-60, 60));
  }

  next.transforms.push(orbTx);
  next.camera = {
    ...next.camera,
    x: 0,
    y: 0,
  };
  next.name = `${stripScriptSuffix(flame.name)} · Loonie Orb`;
  return next;
}

function applyGnarlizeTendrils(flame: FlamePreset, varied = false): FlamePreset {
  const next = deepCloneFlame(flame);
  const scale = varied ? round3(randomRange(0.68, 0.84)) : 0.76;
  const freqx = varied ? round3(randomRange(1.8, 3.6)) : 2.5;
  const freqy = varied ? round3(randomRange(1.8, 3.6)) : 2.5;
  const scalex = varied ? round3(randomRange(0.2, 0.38)) : 0.28;
  const scaley = varied ? round3(randomRange(0.2, 0.38)) : 0.28;
  const curlWeight = varied ? round3(randomRange(0.16, 0.38)) : 0.25;

  const gnarlTx = createScriptTransform({
    name: 'Gnarl Tendrils',
    a: scale,
    b: 0,
    c: varied ? round3(randomRange(-0.1, 0.1)) : 0.04,
    d: 0,
    e: scale,
    f: varied ? round3(randomRange(-0.1, 0.1)) : -0.04,
    weight: varied ? round3(randomRange(0.75, 1.35)) : 1.0,
    colorIndex: 0.78,
    variations: {
      waves2: 0.85,
      curl: curlWeight,
    },
    variationParams: {
      waves2: { freqx, freqy, scalex, scaley },
      curl: {
        c1: varied ? round3(randomRange(0.18, 0.55)) : 0.32,
        c2: varied ? round3(randomRange(-0.15, 0.2)) : 0.05,
      },
    },
  });

  rotateTransform(gnarlTx, varied ? randomRange(-30, 30) : 12);

  next.transforms.push(gnarlTx);
  next.name = `${stripScriptSuffix(flame.name)} · Gnarlize`;
  return next;
}

function applyQuadSplitMirror(flame: FlamePreset, varied = false): FlamePreset {
  const next = deepCloneFlame(flame);

  const mirrorTx = createScriptTransform({
    name: 'Bilateral Mirror',
    a: -1,
    b: 0,
    c: 0,
    d: 0,
    e: 1,
    f: 0,
    weight: 1.0,
    colorIndex: 0.5,
    variations: { linear: 1.0 },
  });

  const splitX = varied ? round3(randomRange(0.12, 0.38)) : 0.22;
  const splitY = varied ? round3(randomRange(0.12, 0.38)) : 0.22;

  const splitsFx = createScriptFinalTransform({
    name: 'Quad Splits FX',
    variations: { splits: 1.0 },
    variationParams: {
      splits: { x: splitX, y: splitY },
    },
    enabled: true,
  });

  if (varied) {
    rotateTransform(splitsFx, randomRange(-45, 45));
  }

  next.transforms.push(mirrorTx);
  next.finalTransforms.push(splitsFx);
  next.name = `${stripScriptSuffix(flame.name)} · Quad-Split`;
  return next;
}

function apply3DFlowerDomeLift(flame: FlamePreset, varied = false): FlamePreset {
  const next = deepCloneFlame(flame);
  const zconeTxBoost = varied ? round3(randomRange(0.1, 0.28)) : 0.16;

  for (const tx of next.transforms) {
    if ((tx.variationWeights.flatten ?? 0) === 0) {
      tx.variationWeights.zcone = round3(
        (tx.variationWeights.zcone ?? 0) + zconeTxBoost
      );
    }
  }

  const hemisphereWeight = varied ? round3(randomRange(0.62, 0.95)) : 0.78;
  const zconeFxWeight = varied ? round3(randomRange(0.15, 0.4)) : 0.25;

  const domeFx = createScriptFinalTransform({
    name: '3D Dome Lift',
    variations: {
      hemisphere: hemisphereWeight,
      zcone: zconeFxWeight,
    },
    enabled: true,
  });

  if (varied) {
    rotateTransform(domeFx, randomRange(-25, 25));
  }

  next.finalTransforms.push(domeFx);

  const pitch = varied ? round3(randomRange(36, 64)) : 48;
  const yaw = varied ? round3(randomRange(-32, 32)) : 0;
  const perspective = varied ? round3(randomRange(0.26, 0.46)) : 0.35;
  const dof = varied ? round3(randomRange(0, 0.12)) : 0;

  next.camera = {
    ...next.camera,
    camPitch: pitch,
    camYaw: yaw,
    camPerspective: perspective,
    camDOF: dof,
    camZFocus: 0,
  };
  next.camPitch = pitch;
  next.camYaw = yaw;
  next.camPerspective = perspective;
  next.camDOF = dof;
  next.camZFocus = 0;

  next.name = `${stripScriptSuffix(flame.name)} · 3D Dome Lift`;
  return next;
}

export const BUILT_IN_SCRIPTS: readonly FlameScript[] = [
  {
    id: 'julianize',
    name: 'Julianize',
    category: 'Wrap & Tile',
    description:
      'Contractive-scales existing transforms (×0.65), appends a Julian fold (power 3–6), and harmonizes palette spacing.',
    apply: (flame) => applyJulianize(flame),
  },
  {
    id: 'bubble-wrap-frame',
    name: 'Bubble-Wrap Frame',
    category: 'Wrap & Tile',
    description:
      'Appends an enabled bwraps Final Transform (FX) to encase the active flame in refractive glass spheres.',
    apply: (flame) => applyBubbleWrapFrame(flame, false),
  },
  {
    id: 'six-fold-kaleidoscope',
    name: '6-Fold Kaleidoscope',
    category: 'Symmetry',
    description:
      'Appends 5 rotated linear symmetry transforms at 60° increments plus a subtle curl accent transform.',
    apply: (flame) => applySixFoldKaleidoscope(flame, false),
  },
  {
    id: 'loonie-orb-lens',
    name: 'Loonie Orb Lens',
    category: 'Lens',
    description:
      'Appends a loonie + spherical optical lens transform and recenters the viewport camera on the orb.',
    apply: (flame) => applyLoonieOrbLens(flame, false),
  },
  {
    id: 'gnarlize-tendrils',
    name: 'Gnarlize Tendrils',
    category: 'Organic',
    description:
      'Appends a contractive waves2 + curl transform to weave flowing organic tendrils through the structure.',
    apply: (flame) => applyGnarlizeTendrils(flame, false),
  },
  {
    id: 'quad-split-mirror',
    name: 'Quad-Split Mirror',
    category: 'Symmetry',
    description:
      'Adds a bilateral mirror transform and a splits Final Transform (FX) to cleave the flame into mirrored quadrants.',
    apply: (flame) => applyQuadSplitMirror(flame, false),
  },
  {
    id: '3d-flower-dome-lift',
    name: '3D Flower / Dome Lift',
    category: 'Organic',
    description:
      'Tilts the 3D camera (48° pitch, 0.35 perspective) and lifts the flame into a sculptural 3D dome with hemisphere + zcone.',
    apply: (flame) => apply3DFlowerDomeLift(flame, false),
  },
];

export function generateScriptVariations(
  script: FlameScript,
  activeFlame: FlamePreset,
  count = 6
): FlamePreset[] {
  const total = Math.max(1, Math.floor(count));
  const baseRoot = stripScriptSuffix(activeFlame.name);
  const results: FlamePreset[] = [];

  for (let i = 0; i < total; i++) {
    let variant: FlamePreset;
    switch (script.id) {
      case 'julianize':
        variant = applyJulianize(activeFlame, i);
        break;
      case 'bubble-wrap-frame':
        variant = applyBubbleWrapFrame(activeFlame, true);
        break;
      case 'six-fold-kaleidoscope':
        variant = applySixFoldKaleidoscope(activeFlame, true);
        break;
      case 'loonie-orb-lens':
        variant = applyLoonieOrbLens(activeFlame, true);
        break;
      case 'gnarlize-tendrils':
        variant = applyGnarlizeTendrils(activeFlame, true);
        break;
      case 'quad-split-mirror':
        variant = applyQuadSplitMirror(activeFlame, true);
        break;
      case '3d-flower-dome-lift':
        variant = apply3DFlowerDomeLift(activeFlame, true);
        break;
      default:
        variant = script.apply(activeFlame);
        break;
    }

    results.push({
      ...variant,
      id: uid(`script-var-${script.id}`),
      name: `${baseRoot} · ${script.name} #${i + 1}`,
    });
  }

  return results;
}

export const DEFAULT_CUSTOM_SCRIPT = `// Mutate \`flame\` and return it.
// Available helpers:
//   helpers.createTransform({ name, weight, variations, variationParams, ... })
//   helpers.createFinalTransform({ name, variations, variationParams, ... })
//   helpers.degToRad(deg), helpers.randomRange(min, max), helpers.randomInt(min, max)
//   helpers.scaleTransform(tx, factor), helpers.rotateTransform(tx, deg)
//   helpers.harmonizeColors(flame.transforms)

const scale = helpers.randomRange(0.68, 0.78);
for (const tx of flame.transforms) {
  helpers.scaleTransform(tx, scale);
}

const angle = helpers.degToRad(helpers.randomRange(20, 70));
const orb = helpers.createTransform({
  name: 'Custom Swirl Fold',
  a: Math.cos(angle) * 0.85,
  b: -Math.sin(angle) * 0.85,
  d: Math.sin(angle) * 0.85,
  e: Math.cos(angle) * 0.85,
  weight: 1.1,
  variations: { julian: 0.75, swirl: 0.25 },
  variationParams: {
    julian: { power: helpers.randomInt(3, 6), dist: 1.0 },
  },
});

flame.transforms.push(orb);
helpers.harmonizeColors(flame.transforms);
return flame;`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function validateAndNormalizeTransform(
  raw: unknown,
  index: number,
  isFinal: boolean
): Transform | null {
  if (!isRecord(raw)) return null;

  const rawWeights = isRecord(raw.variationWeights) ? raw.variationWeights : null;
  const variationWeights = createZeroVariationWeights();
  let hasActiveVariation = false;
  if (rawWeights) {
    for (const def of VARIATION_DEFINITIONS) {
      const w = rawWeights[def.id];
      if (typeof w === 'number' && Number.isFinite(w)) {
        variationWeights[def.id] = clamp(w, -10, 10);
        if (w !== 0) hasActiveVariation = true;
      }
    }
  }
  if (!hasActiveVariation) {
    variationWeights.linear = 1;
  }

  const variationParams = cloneVariationParams(
    isRecord(raw.variationParams)
      ? (raw.variationParams as unknown as VariationParams)
      : undefined
  );

  const postRaw = isRecord(raw.postTransform) ? raw.postTransform : null;
  const postTransform = postRaw
    ? {
        a: readFiniteNumber(postRaw.a, 1),
        b: readFiniteNumber(postRaw.b, 0),
        c: readFiniteNumber(postRaw.c, 0),
        d: readFiniteNumber(postRaw.d, 0),
        e: readFiniteNumber(postRaw.e, 1),
        f: readFiniteNumber(postRaw.f, 0),
      }
    : createIdentityAffine();

  const idValue =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? raw.id.trim()
      : uid(isFinal ? 'custom-fx' : 'custom-tx');

  const nameValue =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim().slice(0, 60)
      : isFinal
        ? `FX ${index + 1}`
        : `Transform ${index + 1}`;

  return {
    id: idValue,
    name: nameValue,
    a: readFiniteNumber(raw.a, 1),
    b: readFiniteNumber(raw.b, 0),
    c: readFiniteNumber(raw.c, 0),
    d: readFiniteNumber(raw.d, 0),
    e: readFiniteNumber(raw.e, 1),
    f: readFiniteNumber(raw.f, 0),
    weight: Math.max(0.01, readFiniteNumber(raw.weight, 1)),
    colorIndex: clamp(readFiniteNumber(raw.colorIndex, 0.5), 0, 1),
    variationWeights,
    variationParams,
    postTransform,
    postTransformEnabled: Boolean(raw.postTransformEnabled),
    ...(isFinal ? { enabled: raw.enabled !== false } : {}),
  };
}

function validateCamera(
  raw: unknown,
  fallback: Camera,
  topLevel?: Record<string, unknown>,
  initial3D?: {
    camPitch: number;
    camYaw: number;
    camPerspective: number;
    camDOF: number;
    camZFocus: number;
  }
): Camera {
  const camRec = isRecord(raw) ? raw : {};

  const resolve3DField = (
    key: 'camPitch' | 'camYaw' | 'camPerspective' | 'camDOF' | 'camZFocus',
    min: number,
    max: number
  ): number => {
    const baseFallback = fallback[key] ?? 0;
    const camVal = readFiniteNumber(camRec[key], NaN);
    const topVal = topLevel ? readFiniteNumber(topLevel[key], NaN) : NaN;
    if (initial3D) {
      const initVal = initial3D[key];
      if (Number.isFinite(topVal) && topVal !== initVal) {
        return clamp(topVal, min, max);
      }
      if (Number.isFinite(camVal) && camVal !== initVal) {
        return clamp(camVal, min, max);
      }
    }
    if (Number.isFinite(camVal)) return clamp(camVal, min, max);
    if (Number.isFinite(topVal)) return clamp(topVal, min, max);
    return clamp(baseFallback, min, max);
  };

  const camPitch = resolve3DField('camPitch', -180, 180);
  const camYaw = resolve3DField('camYaw', -180, 180);
  const camPerspective = resolve3DField('camPerspective', 0, 1);
  const camDOF = resolve3DField('camDOF', 0, 1);
  const camZFocus = resolve3DField('camZFocus', -3, 3);

  return {
    x: readFiniteNumber(camRec.x, fallback.x),
    y: readFiniteNumber(camRec.y, fallback.y),
    zoom: clamp(readFiniteNumber(camRec.zoom, fallback.zoom), 0.05, 40),
    rotation: readFiniteNumber(camRec.rotation, fallback.rotation),
    ...(camPitch !== 0 || fallback.camPitch !== undefined ? { camPitch } : {}),
    ...(camYaw !== 0 || fallback.camYaw !== undefined ? { camYaw } : {}),
    ...(camPerspective !== 0 || fallback.camPerspective !== undefined ? { camPerspective } : {}),
    ...(camDOF !== 0 || fallback.camDOF !== undefined ? { camDOF } : {}),
    ...(camZFocus !== 0 || fallback.camZFocus !== undefined ? { camZFocus } : {}),
  };
}

function validateToneMapping(raw: unknown, fallback: ToneMapping): ToneMapping {
  if (!isRecord(raw)) return { ...fallback };
  return {
    gamma: clamp(readFiniteNumber(raw.gamma, fallback.gamma), 0.5, 6),
    brightness: clamp(readFiniteNumber(raw.brightness, fallback.brightness), 0.2, 20),
    vibrancy: clamp(readFiniteNumber(raw.vibrancy, fallback.vibrancy), 0, 2),
  };
}

function validateGradientStops(
  raw: unknown,
  fallback: GradientStop[]
): GradientStop[] {
  if (!Array.isArray(raw) || raw.length < 2) {
    return cloneGradientStops(fallback);
  }
  const stops: GradientStop[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const position = readFiniteNumber(entry.position, NaN);
    const color = typeof entry.color === 'string' ? entry.color.trim() : '';
    if (!Number.isFinite(position) || !/^#[0-9a-fA-F]{6}$/.test(color)) {
      continue;
    }
    stops.push({
      position: clamp(position, 0, 1),
      color,
      ...(entry.hard ? { hard: true } : {}),
    });
  }
  return stops.length >= 2 ? stops : cloneGradientStops(fallback);
}

export function runCustomFlameScript(
  code: string,
  activeFlame: FlamePreset
): CustomScriptResult {
  const trimmed = code.trim();
  if (!trimmed) {
    return { error: 'Script cannot be empty.' };
  }

  const workingCopy = deepCloneFlame(activeFlame);

  const initial3D = {
    camPitch: workingCopy.camPitch ?? 0,
    camYaw: workingCopy.camYaw ?? 0,
    camPerspective: workingCopy.camPerspective ?? 0,
    camDOF: workingCopy.camDOF ?? 0,
    camZFocus: workingCopy.camZFocus ?? 0,
  };

  let candidate: unknown;
  if (isJwfScript(trimmed)) {
    const jwfResult = runJwfScript(trimmed, workingCopy);
    if (jwfResult.error || !jwfResult.flame) {
      return { error: jwfResult.error ?? 'Failed to execute JWildfire script.' };
    }
    candidate = jwfResult.flame;
  } else {
    const helpers: FlameScriptHelpers = {
      createTransform: createScriptTransform,
      createFinalTransform: createScriptFinalTransform,
      degToRad,
      randomRange,
      randomInt,
      scaleTransform,
      rotateTransform,
      harmonizeColors,
    };

    let compiledFn: (flame: FlamePreset, helpers: FlameScriptHelpers) => unknown;
    try {
      compiledFn = new Function(
        'flame',
        'helpers',
        `"use strict";\n${trimmed}`
      ) as (flame: FlamePreset, helpers: FlameScriptHelpers) => unknown;
    } catch (err) {
      return {
        error: `Syntax error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    let output: unknown;
    try {
      output = compiledFn(workingCopy, helpers);
    } catch (err) {
      return {
        error: `Runtime error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    candidate = output === undefined ? workingCopy : output;
  }

  if (!isRecord(candidate)) {
    return {
      error: 'Script must return a valid FlamePreset object (or mutate flame).',
    };
  }

  if (!Array.isArray(candidate.transforms) || candidate.transforms.length === 0) {
    return {
      error: 'Returned flame must contain at least one transform in flame.transforms.',
    };
  }

  if (candidate.transforms.length > MAX_TRANSFORMS) {
    return {
      error: `Too many transforms (${candidate.transforms.length}). Maximum allowed is ${MAX_TRANSFORMS}.`,
    };
  }

  const normalizedTransforms: Transform[] = [];
  for (let i = 0; i < candidate.transforms.length; i++) {
    const normalized = validateAndNormalizeTransform(candidate.transforms[i], i, false);
    if (!normalized) {
      return { error: `Transform at index ${i} is not a valid object.` };
    }
    normalizedTransforms.push(normalized);
  }

  const rawFinals = candidate.finalTransforms ?? [];
  if (!Array.isArray(rawFinals)) {
    return { error: 'flame.finalTransforms must be an array.' };
  }
  if (rawFinals.length > MAX_FINAL_TRANSFORMS) {
    return {
      error: `Too many final transforms (${rawFinals.length}). Maximum allowed is ${MAX_FINAL_TRANSFORMS}.`,
    };
  }

  const normalizedFinals: Transform[] = [];
  for (let i = 0; i < rawFinals.length; i++) {
    const normalized = validateAndNormalizeTransform(rawFinals[i], i, true);
    if (!normalized) {
      return { error: `Final transform at index ${i} is not a valid object.` };
    }
    normalizedFinals.push(normalized);
  }

  const validatedCamera = validateCamera(
    candidate.camera,
    activeFlame.camera,
    candidate,
    initial3D
  );

  const validatedFlame: FlamePreset = {
    id:
      typeof candidate.id === 'string' && candidate.id.trim().length > 0
        ? candidate.id.trim()
        : activeFlame.id,
    name:
      typeof candidate.name === 'string' && candidate.name.trim().length > 0
        ? candidate.name.trim().slice(0, 80)
        : activeFlame.name,
    transforms: normalizedTransforms,
    finalTransforms: normalizedFinals,
    camera: validatedCamera,
    toneMapping: validateToneMapping(candidate.toneMapping, activeFlame.toneMapping),
    gradientStops: validateGradientStops(
      candidate.gradientStops,
      activeFlame.gradientStops
    ),
    transparentBackground:
      typeof candidate.transparentBackground === 'boolean'
        ? candidate.transparentBackground
        : activeFlame.transparentBackground,
    postProcess: clonePostProcessSettings(
      isRecord(candidate.postProcess)
        ? (candidate.postProcess as unknown as FlamePreset['postProcess'])
        : activeFlame.postProcess
    ),
  };

  return { flame: validatedFlame };
}

export function savedScriptToFlameScript(saved: SavedScript): FlameScript {
  return {
    id: saved.id,
    name: saved.name,
    category: 'Organic',
    description: saved.description ?? 'Imported or saved custom script.',
    apply: (flame) => {
      const result = runCustomFlameScript(saved.code, flame);
      return result.flame ?? deepCloneFlame(flame);
    },
  };
}
