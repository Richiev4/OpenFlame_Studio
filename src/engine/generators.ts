import type {
  AffineMatrix,
  Camera,
  ColoringMode,
  FlamePreset,
  GradientStop,
  MobiusParams,
  ParameterizedVariationId,
  Point3D,
  Transform,
  VariationId,
  VariationParams,
} from '../types/flame';
import {
  clamp01,
  cloneGradientStops,
  generateRandomGradient,
  GRADIENT_PRESETS,
  hslToHex,
  normalizeGradientStops,
  parseHexColor,
} from './gradient';
import {
  createRandomFinalTransform,
  type RandomBatchOptions,
} from './randomizer';
import {
  cloneVariationParams,
  createDefaultVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  isParameterizedVariation,
  VARIATION_MAP,
  VARIATION_PARAM_SPECS,
  type VariationContext,
} from './variations';

export type GeneratorType =
  | 'random-all'
  | 'flower'
  | 'heart'
  | 'mandala'
  | 'julian-lace'
  | 'gnarl'
  | 'bokeh-bubbles'
  | 'kaleidoscope'
  | 'kleinian-mobius'
  | 'spiral-vortex'
  | 'volumetric-3d'
  | 'hyperbolic-lattice'
  | 'elliptic-mandala';

type ConcreteGeneratorType = Exclude<GeneratorType, 'random-all'>;

interface GeneratedRecipe {
  transforms: Transform[];
  finalTransforms: Transform[];
  cameraOverrides?: Pick<
    Camera,
    'camPitch' | 'camYaw' | 'camPerspective' | 'camDOF' | 'camZFocus'
  >;
  coloringMode?: ColoringMode;
}

export interface GeneratorOption {
  id: GeneratorType;
  label: string;
}

export const GENERATOR_OPTIONS: readonly GeneratorOption[] = [
  { id: 'random-all', label: 'Random (Surprise Me)' },
  { id: 'flower', label: 'Botanical Flower' },
  { id: 'heart', label: 'Cardioid Heart' },
  { id: 'mandala', label: 'Sacred Mandala' },
  { id: 'julian-lace', label: 'Julian Lace' },
  { id: 'gnarl', label: 'Gnarl' },
  { id: 'bokeh-bubbles', label: 'Bokeh Bubbles' },
  { id: 'kaleidoscope', label: 'Kaleidoscope' },
  { id: 'kleinian-mobius', label: 'Kleinian Mobius' },
  { id: 'spiral-vortex', label: 'Spiral Vortex' },
  { id: 'volumetric-3d', label: '3D Volumetric Sculpture' },
  { id: 'hyperbolic-lattice', label: 'Poincare Hyperbolic Lattice' },
  { id: 'elliptic-mandala', label: 'Elliptic & Wedge Mandala' },
];

const CONCRETE_GENERATORS: readonly ConcreteGeneratorType[] = [
  'flower',
  'heart',
  'mandala',
  'julian-lace',
  'gnarl',
  'bokeh-bubbles',
  'kaleidoscope',
  'kleinian-mobius',
  'spiral-vortex',
  'volumetric-3d',
  'hyperbolic-lattice',
  'elliptic-mandala',
];

const BATCH_2D_ARCHETYPES: readonly ConcreteGeneratorType[] = [
  'flower',
  'heart',
  'mandala',
  'julian-lace',
  'gnarl',
  'bokeh-bubbles',
  'kaleidoscope',
  'kleinian-mobius',
  'spiral-vortex',
  'hyperbolic-lattice',
  'elliptic-mandala',
];

const NAME_ADJECTIVES: readonly string[] = [
  'Solar',
  'Astral',
  'Velvet',
  'Prism',
  'Lumen',
  'Aether',
  'Radiant',
  'Chroma',
  'Obsidian',
  'Nova',
  'Opal',
  'Ember',
  'Crystal',
  'Celestial',
];

const GENERATOR_NOUNS: Record<ConcreteGeneratorType, readonly string[]> = {
  flower: ['Blossom', 'Lotus', 'Camellia', 'Dahlia'],
  heart: ['Heart', 'Cardioid', 'Pulse', 'Embrace'],
  mandala: ['Mandala', 'Yantra', 'Chakra', 'Rosette'],
  'julian-lace': ['Lace', 'Filigree', 'Rosette', 'Medallion'],
  gnarl: ['Gnarl', 'Current', 'Tendril', 'Drift'],
  'bokeh-bubbles': ['Bokeh', 'Orbs', 'Bubbles', 'Pearls'],
  kaleidoscope: ['Kaleidoscope', 'Starburst', 'Prism', 'Facet'],
  'kleinian-mobius': ['Kleinian', 'Mobius', 'Lattice', 'Inversion'],
  'spiral-vortex': ['Vortex', 'Spiral', 'Cyclone', 'Helix'],
  'volumetric-3d': ['Sculpture', 'Torus', 'Monolith', 'Relic'],
  'hyperbolic-lattice': ['Poincare', 'Hypergrid', 'Tessellation', 'Disk'],
  'elliptic-mandala': ['Elliptic', 'Wedge', 'Compass', 'Mandala'],
};

const KALEIDOSCOPE_VARIATIONS: readonly VariationId[] = [
  'swirl',
  'horseshoe',
  'diamond',
  'heart',
  'ngon',
  'loonie',
  'scry',
  'fan2',
  'rings2',
  'splits',
  'bwraps',
  'hypertile1',
  'hypertile2',
  'elliptic',
  'lazysusan',
  'wedge',
  'wedge_julia',
  'whorl',
  'auger',
  'flower',
  'escher',
  'flux',
];

const CURATED_RANDOM_VARIATIONS: readonly VariationId[] = [
  'sinusoidal',
  'spherical',
  'swirl',
  'julia',
  'bubble',
  'eyefish',
  'horseshoe',
  'spiral',
  'diamond',
  'handkerchief',
  'disc',
  'fisheye',
  'glynnia',
  'loonie',
  'scry',
  'julian',
  'juliascope',
  'curl',
  'waves2',
  'ngon',
  'mobius',
  'splits',
  'fan2',
  'rings2',
  'bwraps',
  'hypertile1',
  'hypertile2',
  'elliptic',
  'lazysusan',
  'wedge',
  'wedge_julia',
  'whorl',
  'auger',
  'flower',
  'escher',
  'flux',
];

const MUTATABLE_3D_VARIATIONS: readonly VariationId[] = [
  'zcone',
  'hemisphere',
  'torus3d',
  'julian3d',
  'waves2_3d',
  'post_rotate_x',
  'post_rotate_y',
];

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randInt(min: number, max: number): number {
  return Math.floor(randRange(min, max + 1));
}

function pickOne<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function uidPrefix(tag: string): string {
  return `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function buildVariationWeights(
  entries: Partial<Record<VariationId, number>>
): Transform['variationWeights'] {
  const weights = createZeroVariationWeights();
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      weights[key as VariationId] = round3(value);
    }
  }
  return weights;
}

function pickHyperbolicPQ(): { p: number; q: number } {
  const p = randInt(3, 5);
  const minQ = p === 3 ? 7 : 5;
  const q = randInt(minQ, 8);
  return { p, q };
}

function createCuratedVariationParams(
  overrides?: Parameters<typeof createDefaultVariationParams>[0]
): VariationParams {
  const hyper1 = pickHyperbolicPQ();
  const hyper2 = pickHyperbolicPQ();
  const wedgeJuliaPower = randInt(3, 6) * (Math.random() < 0.25 ? -1 : 1);
  const julianPower = randInt(3, 6) * (Math.random() < 0.3 ? -1 : 1);

  return createDefaultVariationParams({
    julian: {
      power: julianPower,
      dist: round3(randRange(0.85, 1.35)),
    },
    juliascope: {
      power: julianPower,
      dist: round3(randRange(0.85, 1.35)),
    },
    curl: {
      c1: round3(randRange(-0.5, 0.5)),
      c2: round3(randRange(-0.22, 0.22)),
    },
    waves2: {
      freqx: round3(randRange(1.5, 4.0)),
      freqy: round3(randRange(1.5, 4.0)),
      scalex: round3(randRange(0.1, 0.26)),
      scaley: round3(randRange(0.1, 0.26)),
    },
    ngon: {
      power: round3(randRange(1.6, 2.5)),
      sides: randInt(3, 8),
      corners: round3(randRange(0.7, 1.4)),
      circle: round3(randRange(0.7, 1.25)),
    },
    splits: {
      x: round3(randRange(-0.45, 0.45)),
      y: round3(randRange(-0.45, 0.45)),
    },
    fan2: {
      x: round3(randRange(0.18, 0.78)),
      y: round3(randRange(-1.1, 1.1)),
    },
    rings2: {
      val: round3(randRange(0.2, 0.7)),
    },
    bwraps: {
      cellsize: round3(randRange(0.6, 1.35)),
      space: round3(randRange(-0.3, 0.4)),
      gain: round3(randRange(1.2, 2.8)),
    },
    hypertile1: hyper1,
    hypertile2: hyper2,
    lazysusan: {
      space: round3(randRange(-0.25, 0.35)),
      twist: round3(randRange(-1.8, 1.8)),
      spin: round3(randRange(-1.5, 1.5)),
      x: round3(randRange(-0.35, 0.35)),
      y: round3(randRange(-0.35, 0.35)),
    },
    wedge: {
      angle: round3(randRange(0.25, 1.35)),
      hole: round3(randRange(-0.18, 0.32)),
      count: randInt(3, 7),
      swirl: round3(randRange(-0.75, 0.75)),
    },
    wedge_julia: {
      angle: round3(randRange(0.25, 1.2)),
      hole: round3(randRange(-0.12, 0.28)),
      count: randInt(3, 6),
      swirl: round3(randRange(-0.6, 0.6)),
      power: wedgeJuliaPower,
      dist: round3(randRange(0.85, 1.35)),
    },
    whorl: {
      inside: round3(randRange(0.2, 1.15) * (Math.random() < 0.5 ? 1 : -1)),
      outside: round3(randRange(0.2, 1.15) * (Math.random() < 0.5 ? 1 : -1)),
    },
    auger: {
      sym: round3(randRange(-0.75, 0.75)),
      weight: round3(randRange(0.25, 0.72)),
      freq: round3(randRange(2.5, 6.8)),
      scale: round3(randRange(0.12, 0.38)),
    },
    flower: {
      petals: randInt(4, 8),
      holes: round3(randRange(0.05, 0.42)),
    },
    escher: {
      beta: round3(randRange(-1.05, 1.05)),
    },
    flux: {
      spread: round3(randRange(0.2, 1.15)),
    },
    ...overrides,
  });
}

function injectCuratedVariation(transforms: readonly Transform[]): Transform[] {
  if (transforms.length === 0) return [];

  const candidateIndices: number[] = [];
  for (let i = 0; i < transforms.length; i++) {
    if (!transforms[i].name?.startsWith('Symmetry')) {
      candidateIndices.push(i);
    }
  }
  const targetIndex =
    candidateIndices.length > 0
      ? pickOne(candidateIndices)
      : randInt(0, transforms.length - 1);

  const extraVar = pickOne(CURATED_RANDOM_VARIATIONS);
  const blendWeight = round3(randRange(0.18, 0.44));
  const randomParams = createCuratedVariationParams();

  return transforms.map((t, idx) => {
    if (idx !== targetIndex) return t;
    const nextWeights = {
      ...t.variationWeights,
      [extraVar]: round3(Math.max(t.variationWeights[extraVar] ?? 0, blendWeight)),
    };
    const nextParams = cloneVariationParams(t.variationParams);
    if (isParameterizedVariation(extraVar)) {
      const key = extraVar as keyof VariationParams;
      (nextParams as Record<keyof VariationParams, VariationParams[keyof VariationParams]>)[key] =
        randomParams[key];
    }
    return {
      ...t,
      variationWeights: nextWeights,
      variationParams: nextParams,
    };
  });
}

function createContractiveAffine(
  minScale: number,
  maxScale: number,
  maxOffset: number,
  options?: {
    allowMirror?: boolean;
    maxShear?: number;
    angle?: number;
    offsetX?: number;
    offsetY?: number;
  }
): AffineMatrix {
  const angle = options?.angle ?? randRange(0, Math.PI * 2);
  const scaleX = randRange(minScale, maxScale);
  const allowMirror = options?.allowMirror ?? true;
  const scaleY = randRange(minScale, maxScale) * (allowMirror && Math.random() < 0.25 ? -1 : 1);
  const maxShear = options?.maxShear ?? 0.16;
  const shear = maxShear > 0 ? randRange(-maxShear, maxShear) : 0;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  return {
    a: round3(cosA * scaleX),
    b: round3(-sinA * scaleY + cosA * shear),
    c: round3(options?.offsetX ?? randRange(-maxOffset, maxOffset)),
    d: round3(sinA * scaleX),
    e: round3(cosA * scaleY + sinA * shear),
    f: round3(options?.offsetY ?? randRange(-maxOffset, maxOffset)),
  };
}

function cloneTransform(t: Transform): Transform {
  return {
    ...t,
    variationWeights: { ...t.variationWeights },
    variationParams: cloneVariationParams(t.variationParams),
    postTransform: t.postTransform ? { ...t.postTransform } : createIdentityAffine(),
  };
}

export function applySymmetry(
  transforms: Transform[],
  order: number,
  bilateral: boolean
): Transform[] {
  const result = transforms.map(cloneTransform);
  const clampedOrder = Math.max(1, Math.min(12, Math.round(order)));
  const prefix = uidPrefix('sym');

  if (bilateral) {
    result.push({
      id: `${prefix}-mirror`,
      name: 'Symmetry Mirror',
      a: -1,
      b: 0,
      c: 0,
      d: 0,
      e: 1,
      f: 0,
      weight: 1.0,
      colorIndex: 0.5,
      variationWeights: buildVariationWeights({ linear: 1 }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  if (clampedOrder >= 2) {
    const rotCount = clampedOrder - 1;
    for (let k = 1; k <= rotCount; k++) {
      const theta = (2 * Math.PI * k) / clampedOrder;
      const cosT = round3(Math.cos(theta));
      const sinT = round3(Math.sin(theta));
      const degrees = Math.round((360 * k) / clampedOrder);
      const colorIndex =
        rotCount === 1 ? 0.5 : round3((k - 1) / (rotCount - 1));

      result.push({
        id: `${prefix}-rot-${k}`,
        name: `Symmetry ${degrees}°`,
        a: cosT,
        b: round3(-sinT),
        c: 0,
        d: sinT,
        e: cosT,
        f: 0,
        weight: 1.0,
        colorIndex,
        variationWeights: buildVariationWeights({ linear: 1 }),
        variationParams: createDefaultVariationParams(),
        postTransform: createIdentityAffine(),
        postTransformEnabled: false,
      });
    }
  }

  return result;
}

function generateBokehGradient(): GradientStop[] {
  const baseHue = Math.random() * 360;
  const accentHue = (baseHue + pickOne([145, 165, 195, 215])) % 360;
  const midHue = (baseHue + pickOne([42, 58, -48])) % 360;
  const stopCount = 5;

  const stops: GradientStop[] = [
    { position: 0.0, color: hslToHex(baseHue, 68, 18) },
    { position: 0.24, color: hslToHex(baseHue + 18, 90, 52) },
    { position: 0.52, color: hslToHex(midHue, 96, 66) },
    { position: 0.78, color: hslToHex(accentHue, 95, 64) },
    { position: 1.0, color: hslToHex(accentHue + 16, 92, 90) },
  ];

  return normalizeGradientStops(
    stops.map((stop, idx) => ({
      position:
        idx === 0 || idx === stopCount - 1
          ? stop.position
          : round3(clamp01(stop.position + randRange(-0.04, 0.04))),
      color: stop.color,
    }))
  );
}

function generateFloralGradient(): GradientStop[] {
  const petalHue = pickOne([334, 346, 356, 10, 22, 318]);
  const blushHue = (petalHue + randRange(16, 34)) % 360;
  const pollenHue = randRange(40, 54);

  const stops: GradientStop[] = [
    { position: 0.0, color: hslToHex((petalHue + 345) % 360, 58, 14) },
    { position: 0.26, color: hslToHex(petalHue, 82, 46) },
    { position: 0.56, color: hslToHex(blushHue, 88, 62) },
    { position: 0.82, color: hslToHex(pollenHue, 95, 68) },
    { position: 1.0, color: hslToHex(pollenHue + 6, 92, 90) },
  ];

  return normalizeGradientStops(stops);
}

function generateHeartGradient(): GradientStop[] {
  const coreHue = pickOne([338, 348, 355, 326]);
  const warmHue = (coreHue + randRange(18, 36)) % 360;
  const highlightHue = randRange(36, 52);

  const stops: GradientStop[] = [
    { position: 0.0, color: hslToHex((coreHue + 350) % 360, 72, 16) },
    { position: 0.28, color: hslToHex(coreHue, 90, 48) },
    { position: 0.58, color: hslToHex(warmHue, 94, 62) },
    { position: 0.84, color: hslToHex(highlightHue, 96, 72) },
    { position: 1.0, color: hslToHex(highlightHue + 6, 94, 92) },
  ];

  return normalizeGradientStops(stops);
}

function generateMandalaGradient(): GradientStop[] {
  const baseHue = pickOne([218, 252, 185, 290, 16]);
  const midHue = (baseHue + pickOne([55, 130, 165])) % 360;
  const goldHue = randRange(38, 52);

  const stops: GradientStop[] = [
    { position: 0.0, color: hslToHex(baseHue, 68, 15) },
    { position: 0.28, color: hslToHex((baseHue + 22) % 360, 84, 46) },
    { position: 0.58, color: hslToHex(midHue, 88, 58) },
    { position: 0.84, color: hslToHex(goldHue, 94, 68) },
    { position: 1.0, color: hslToHex(goldHue + 8, 90, 90) },
  ];

  return normalizeGradientStops(stops);
}

function createFlowerRecipe(prefix: string): GeneratedRecipe {
  const symmetryOrder = pickOne([5, 6, 8]);
  const petalTwist = randRange(0.12, 0.34) * (Math.random() < 0.5 ? 1 : -1);
  const c1 = round3(randRange(0.28, 0.56) * (petalTwist >= 0 ? 1 : -1));
  const c2 = round3(randRange(0.08, 0.24));

  const baseTransforms: Transform[] = [
    {
      id: `${prefix}-petal`,
      name: 'Curved Petal',
      ...createContractiveAffine(0.68, 0.82, 0.36, {
        allowMirror: false,
        maxShear: 0.08,
        angle: petalTwist,
        offsetX: randRange(0.24, 0.42),
        offsetY: randRange(0.06, 0.2),
      }),
      weight: round3(randRange(1.45, 1.85)),
      colorIndex: round3(randRange(0.22, 0.38)),
      variationWeights: buildVariationWeights({
        curl: round3(randRange(0.68, 0.88)),
        linear: round3(randRange(0.22, 0.36)),
      }),
      variationParams: createDefaultVariationParams({
        curl: { c1, c2 },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-fold`,
      name: 'Petal Fold',
      ...createContractiveAffine(0.46, 0.64, 0.34, {
        allowMirror: true,
        maxShear: 0.1,
        angle: -petalTwist * 0.75,
        offsetX: randRange(-0.14, 0.16),
        offsetY: randRange(0.22, 0.38),
      }),
      weight: round3(randRange(0.55, 0.85)),
      colorIndex: round3(randRange(0.56, 0.74)),
      variationWeights: buildVariationWeights({
        curl: round3(randRange(0.5, 0.72)),
        linear: round3(randRange(0.26, 0.42)),
      }),
      variationParams: createDefaultVariationParams({
        curl: { c1: round3(-c1 * 0.45), c2: round3(c2 * 1.15) },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-stamen`,
      name: 'Central Stamen',
      ...createContractiveAffine(0.24, 0.36, 0.06, {
        allowMirror: false,
        maxShear: 0.03,
        offsetX: randRange(-0.04, 0.04),
        offsetY: randRange(-0.04, 0.04),
      }),
      weight: round3(randRange(0.22, 0.36)),
      colorIndex: round3(randRange(0.86, 0.96)),
      variationWeights: buildVariationWeights({
        bubble: round3(randRange(0.58, 0.82)),
        blur: round3(randRange(0.18, 0.34)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    transforms: applySymmetry(baseTransforms, symmetryOrder, false),
    finalTransforms: [],
  };
}

function createHeartRecipe(prefix: string): GeneratedRecipe {
  const spiralAngle = randRange(0.24, 0.62) * (Math.random() < 0.5 ? 1 : -1);
  const fxScale = round3(randRange(1.02, 1.22));
  const coreOffsetY = round3(randRange(0.14, 0.34));

  const baseTransforms: Transform[] = [
    {
      id: `${prefix}-spiral`,
      name: 'Spiral Core',
      ...createContractiveAffine(0.62, 0.78, 0.24, {
        allowMirror: false,
        maxShear: 0.12,
        angle: spiralAngle,
        offsetX: randRange(0.12, 0.32),
        offsetY: coreOffsetY,
      }),
      weight: round3(randRange(1.15, 1.55)),
      colorIndex: round3(randRange(0.16, 0.36)),
      variationWeights: buildVariationWeights({
        spiral: round3(randRange(0.42, 0.68)),
        linear: round3(randRange(0.36, 0.56)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-rib`,
      name: 'Luminous Arc',
      ...createContractiveAffine(0.48, 0.68, 0.28, {
        allowMirror: false,
        maxShear: 0.1,
        angle: -spiralAngle * 0.8,
        offsetX: randRange(-0.28, 0.28),
        offsetY: randRange(-0.22, 0.24),
      }),
      weight: round3(randRange(0.65, 1.0)),
      colorIndex: round3(randRange(0.66, 0.9)),
      variationWeights: buildVariationWeights({
        linear: round3(randRange(0.65, 0.85)),
        eyefish: round3(randRange(0.14, 0.32)),
        blur: round3(randRange(0.02, 0.05)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  const finalTransform: Transform = {
    id: `${prefix}-fx-heart`,
    name: 'Heart FX',
    a: 0,
    b: fxScale,
    c: 0,
    d: -fxScale,
    e: 0,
    f: 0,
    weight: 1.0,
    colorIndex: 0.5,
    variationWeights: buildVariationWeights({ heart: 1.0 }),
    variationParams: createDefaultVariationParams(),
    postTransform: createIdentityAffine(),
    postTransformEnabled: false,
    enabled: true,
  };

  return {
    transforms: applySymmetry(baseTransforms, 1, true),
    finalTransforms: [finalTransform],
  };
}

function createMandalaRecipe(prefix: string): GeneratedRecipe {
  const order = pickOne([6, 8]);
  const useNgon = Math.random() < 0.5;
  const baseAngle = randRange(0, Math.PI * 2);

  const primaryWeights: Partial<Record<VariationId, number>> = useNgon
    ? {
        ngon: round3(randRange(0.82, 1.0)),
        linear: round3(randRange(0.06, 0.15)),
      }
    : {
        julian: round3(randRange(0.88, 1.05)),
        blur: round3(randRange(0.01, 0.04)),
      };

  const sharedParams = createDefaultVariationParams({
    julian: { power: order, dist: round3(randRange(0.9, 1.35)) },
    ngon: {
      power: round3(randRange(1.8, 2.4)),
      sides: order,
      corners: round3(randRange(0.85, 1.35)),
      circle: round3(randRange(0.8, 1.2)),
    },
  });

  const baseTransforms: Transform[] = [
    {
      id: `${prefix}-sacred`,
      name: useNgon ? `Ngon ${order}-Fold` : `Julian ${order}-Fold`,
      ...createContractiveAffine(0.6, 0.8, 0.24, {
        allowMirror: false,
        maxShear: 0.06,
        angle: baseAngle,
      }),
      weight: round3(randRange(1.2, 1.65)),
      colorIndex: round3(randRange(0.14, 0.34)),
      variationWeights: buildVariationWeights(primaryWeights),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-glynnia`,
      name: 'Glynnia Filigree',
      ...createContractiveAffine(0.46, 0.7, 0.42, {
        allowMirror: true,
        maxShear: 0.1,
        angle: baseAngle + Math.PI / order,
      }),
      weight: round3(randRange(0.65, 1.05)),
      colorIndex: round3(randRange(0.55, 0.8)),
      variationWeights: buildVariationWeights({
        glynnia: round3(randRange(0.75, 0.96)),
        linear: round3(randRange(0.06, 0.16)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-jewel`,
      name: 'Mandala Crown',
      ...createContractiveAffine(0.32, 0.54, 0.34, {
        allowMirror: false,
        maxShear: 0.06,
        angle: baseAngle + (2 * Math.PI) / order,
      }),
      weight: round3(randRange(0.28, 0.52)),
      colorIndex: round3(randRange(0.84, 0.96)),
      variationWeights: buildVariationWeights({
        [useNgon ? 'julian' : 'ngon']: round3(randRange(0.55, 0.82)),
        eyefish: round3(randRange(0.14, 0.3)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    transforms: applySymmetry(baseTransforms, order, Math.random() < 0.35),
    finalTransforms: [],
  };
}

function createJulianLaceTransforms(prefix: string): Transform[] {
  const count = randInt(2, 3);
  const power = randInt(2, 7);
  const dist = round3(randRange(0.8, 1.5));
  const companion: VariationId = Math.random() < 0.5 ? 'glynnia' : 'spherical';
  const baseAngle = randRange(0, Math.PI * 2);
  const transforms: Transform[] = [];

  const julianParams = createDefaultVariationParams({
    julian: { power, dist },
  });

  transforms.push({
    id: `${prefix}-t1`,
    name: 'Julian Core',
    ...createContractiveAffine(0.66, 0.88, 0.28, {
      allowMirror: false,
      maxShear: 0.1,
      angle: baseAngle,
    }),
    weight: round3(randRange(1.2, 1.75)),
    colorIndex: round3(randRange(0.12, 0.3)),
    variationWeights: buildVariationWeights({
      julian: round3(randRange(0.85, 1.1)),
      blur: round3(randRange(0.02, 0.05)),
    }),
    variationParams: julianParams,
    postTransform: createIdentityAffine(),
    postTransformEnabled: false,
  });

  transforms.push({
    id: `${prefix}-t2`,
    name: companion === 'glynnia' ? 'Glynnia Lace' : 'Spherical Web',
    ...createContractiveAffine(0.46, 0.74, 0.45, {
      allowMirror: true,
      maxShear: 0.14,
      angle: baseAngle + randRange(0.6, 2.2),
    }),
    weight: round3(randRange(0.55, 1.0)),
    colorIndex: round3(randRange(0.5, 0.72)),
    variationWeights: buildVariationWeights({
      [companion]: round3(randRange(0.6, 0.95)),
      julian: round3(randRange(0.15, 0.38)),
      blur: round3(randRange(0.02, 0.06)),
    }),
    variationParams: createDefaultVariationParams({
      julian: { power, dist: round3(randRange(0.8, 1.5)) },
    }),
    postTransform: createIdentityAffine(),
    postTransformEnabled: false,
  });

  if (count === 3) {
    transforms.push({
      id: `${prefix}-t3`,
      name: 'Filigree Accent',
      ...createContractiveAffine(0.36, 0.62, 0.42, {
        allowMirror: true,
        maxShear: 0.12,
        angle: baseAngle + randRange(2.2, 4.4),
      }),
      weight: round3(randRange(0.28, 0.58)),
      colorIndex: round3(randRange(0.78, 0.94)),
      variationWeights: buildVariationWeights({
        julian: round3(randRange(0.55, 0.85)),
        blur: round3(randRange(0.02, 0.06)),
      }),
      variationParams: createDefaultVariationParams({
        julian: { power, dist: round3(randRange(0.85, 1.4)) },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  return transforms;
}

function createGnarlTransforms(prefix: string): Transform[] {
  const freqx = round3(randRange(1.2, 4.0));
  const freqy = round3(randRange(1.2, 4.0));
  const scalex = round3(randRange(0.15, 0.45));
  const scaley = round3(randRange(0.15, 0.45));
  const useCurl = Math.random() < 0.55;
  const c1 = round3(randRange(-0.5, 0.5));
  const c2 = round3(randRange(-0.22, 0.22));
  const driftAngle = randRange(0.06, 0.32) * (Math.random() < 0.5 ? 1 : -1);

  const transforms: Transform[] = [
    {
      id: `${prefix}-t1`,
      name: 'Waves2 Flow',
      ...createContractiveAffine(0.86, 0.95, 0.1, {
        allowMirror: false,
        maxShear: 0.05,
        angle: driftAngle,
      }),
      weight: round3(randRange(1.45, 2.2)),
      colorIndex: round3(randRange(0.15, 0.35)),
      variationWeights: buildVariationWeights({
        waves2: round3(randRange(0.88, 1.05)),
      }),
      variationParams: createDefaultVariationParams({
        waves2: { freqx, freqy, scalex, scaley },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t2`,
      name: useCurl ? 'Curl Tendril' : 'Linear Anchor',
      ...createContractiveAffine(0.48, 0.74, 0.42, {
        allowMirror: true,
        maxShear: 0.12,
      }),
      weight: round3(randRange(0.32, 0.65)),
      colorIndex: round3(randRange(0.68, 0.92)),
      variationWeights: useCurl
        ? buildVariationWeights({
            curl: round3(randRange(0.65, 0.95)),
            waves2: round3(randRange(0.08, 0.22)),
          })
        : buildVariationWeights({
            linear: round3(randRange(0.7, 0.95)),
            blur: round3(randRange(0.02, 0.06)),
          }),
      variationParams: createDefaultVariationParams({
        waves2: {
          freqx: round3(freqx * randRange(0.8, 1.2)),
          freqy: round3(freqy * randRange(0.8, 1.2)),
          scalex: round3(scalex * 0.7),
          scaley: round3(scaley * 0.7),
        },
        curl: { c1, c2 },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  if (Math.random() < 0.5) {
    transforms.push({
      id: `${prefix}-t3`,
      name: 'Flow Bridge',
      ...createContractiveAffine(0.42, 0.68, 0.48, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.2, 0.45)),
      colorIndex: round3(randRange(0.42, 0.62)),
      variationWeights: buildVariationWeights({
        linear: round3(randRange(0.5, 0.8)),
        curl: round3(randRange(0.15, 0.35)),
      }),
      variationParams: createDefaultVariationParams({
        curl: { c1: round3(-c1 * 0.6), c2: round3(c2 * 0.5) },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  return transforms;
}

function createBokehBubblesTransforms(prefix: string): Transform[] {
  const count = randInt(3, 4);
  const transforms: Transform[] = [];
  const startAngle = randRange(0, Math.PI * 2);

  for (let i = 0; i < count; i++) {
    const orbitAngle = startAngle + (2 * Math.PI * i) / count + randRange(-0.25, 0.25);
    const orbitRadius = i === 0 ? randRange(0.05, 0.24) : randRange(0.28, 0.62);
    const offsetX = Math.cos(orbitAngle) * orbitRadius;
    const offsetY = Math.sin(orbitAngle) * orbitRadius;
    const blurWeight = round3(randRange(0.15, 0.4));
    const bubbleWeight = round3(randRange(0.35, 0.85));
    const eyefishWeight = round3(randRange(0.22, 0.62));

    transforms.push({
      id: `${prefix}-t${i + 1}`,
      name: i === 0 ? 'Bokeh Core' : `Bubble ${i}`,
      ...createContractiveAffine(0.42, 0.74, 0.5, {
        allowMirror: false,
        maxShear: 0.08,
        offsetX,
        offsetY,
      }),
      weight: round3(i === 0 ? randRange(0.95, 1.35) : randRange(0.45, 0.9)),
      colorIndex: round3((i + 0.5) / count),
      variationWeights: buildVariationWeights({
        bubble: bubbleWeight,
        eyefish: eyefishWeight,
        blur: blurWeight,
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  return transforms;
}

function createKaleidoscopeTransforms(prefix: string): Transform[] {
  const baseCount = randInt(2, 3);
  const symmetryOrder = randInt(3, 8);
  const ngonSides = randInt(3, 8);
  const baseTransforms: Transform[] = [];

  for (let i = 0; i < baseCount; i++) {
    const primary = pickOne(KALEIDOSCOPE_VARIATIONS);
    const secondary = pickOne(KALEIDOSCOPE_VARIATIONS);
    const weights: Partial<Record<VariationId, number>> = {
      [primary]: round3(randRange(0.55, 0.92)),
    };
    if (secondary !== primary) {
      weights[secondary] = round3(randRange(0.18, 0.45));
    } else {
      weights.linear = round3(randRange(0.1, 0.28));
    }

    baseTransforms.push({
      id: `${prefix}-t${i + 1}`,
      name: `Facet ${i + 1}`,
      ...createContractiveAffine(0.42, 0.74, 0.48, {
        allowMirror: true,
        maxShear: 0.14,
      }),
      weight: round3(randRange(0.55, 1.15)),
      colorIndex: round3((i + 0.5) / baseCount),
      variationWeights: buildVariationWeights(weights),
      variationParams: createCuratedVariationParams({
        ngon: {
          power: round3(randRange(1.6, 2.6)),
          sides: ngonSides,
          corners: round3(randRange(0.6, 1.5)),
          circle: round3(randRange(0.7, 1.3)),
        },
      }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  return applySymmetry(baseTransforms, symmetryOrder, Math.random() < 0.35);
}

function invertMobiusParams(m: MobiusParams): MobiusParams {
  return {
    re_a: m.re_d,
    im_a: m.im_d,
    re_b: round3(-m.re_b),
    im_b: round3(-m.im_b),
    re_c: round3(-m.re_c),
    im_c: round3(-m.im_c),
    re_d: m.re_a,
    im_d: m.im_a,
  };
}

function createKleinianMobiusTransforms(prefix: string): Transform[] {
  const mobiusCount = randInt(2, 3);
  const baseMobius: MobiusParams = {
    re_a: round3(randRange(0.72, 1.15)),
    im_a: round3(randRange(-0.35, 0.35)),
    re_b: round3(randRange(-0.55, 0.55)),
    im_b: round3(randRange(-0.45, 0.45)),
    re_c: round3(randRange(-0.45, 0.45)),
    im_c: round3(randRange(-0.4, 0.4)),
    re_d: round3(randRange(0.72, 1.15)),
    im_d: round3(randRange(-0.35, 0.35)),
  };
  const inverseMobius = invertMobiusParams(baseMobius);

  const transforms: Transform[] = [
    {
      id: `${prefix}-t1`,
      name: 'Mobius Forward',
      ...createContractiveAffine(0.58, 0.82, 0.3, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.75, 1.15)),
      colorIndex: round3(randRange(0.1, 0.28)),
      variationWeights: buildVariationWeights({
        mobius: round3(randRange(0.8, 1.0)),
      }),
      variationParams: createDefaultVariationParams({ mobius: baseMobius }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t2`,
      name: 'Mobius Inverse',
      ...createContractiveAffine(0.58, 0.82, 0.3, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.75, 1.15)),
      colorIndex: round3(randRange(0.42, 0.62)),
      variationWeights: buildVariationWeights({
        mobius: round3(randRange(0.8, 1.0)),
      }),
      variationParams: createDefaultVariationParams({ mobius: inverseMobius }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  if (mobiusCount === 3) {
    const secondaryMobius: MobiusParams = {
      re_a: round3(randRange(0.65, 1.05)),
      im_a: round3(randRange(-0.45, 0.45)),
      re_b: round3(randRange(-0.4, 0.4)),
      im_b: round3(randRange(-0.4, 0.4)),
      re_c: round3(randRange(-0.35, 0.35)),
      im_c: round3(randRange(-0.35, 0.35)),
      re_d: round3(randRange(0.65, 1.05)),
      im_d: round3(randRange(-0.35, 0.35)),
    };
    transforms.push({
      id: `${prefix}-t3`,
      name: 'Mobius Conjugate',
      ...createContractiveAffine(0.5, 0.76, 0.34, {
        allowMirror: true,
        maxShear: 0.1,
      }),
      weight: round3(randRange(0.45, 0.85)),
      colorIndex: round3(randRange(0.65, 0.8)),
      variationWeights: buildVariationWeights({
        mobius: round3(randRange(0.7, 0.95)),
      }),
      variationParams: createDefaultVariationParams({ mobius: secondaryMobius }),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  transforms.push({
    id: `${prefix}-inv`,
    name: 'Spherical Inversion',
    ...createContractiveAffine(0.48, 0.78, 0.38, {
      allowMirror: false,
      maxShear: 0.08,
    }),
    weight: round3(randRange(0.45, 0.85)),
    colorIndex: round3(randRange(0.82, 0.96)),
    variationWeights: buildVariationWeights({
      spherical: round3(randRange(0.72, 1.0)),
      linear: round3(randRange(0.05, 0.18)),
    }),
    variationParams: createDefaultVariationParams(),
    postTransform: createIdentityAffine(),
    postTransformEnabled: false,
  });

  return transforms;
}

function createSpiralVortexTransforms(prefix: string): Transform[] {
  const primaryVar: VariationId = Math.random() < 0.6 ? 'spiral' : 'exponential';
  const swirlAngle = randRange(0.28, 0.95) * (Math.random() < 0.5 ? 1 : -1);

  const primaryAffine =
    primaryVar === 'exponential'
      ? createContractiveAffine(0.45, 0.68, 0.32, {
          allowMirror: false,
          maxShear: 0.28,
          angle: swirlAngle,
          offsetX: randRange(-0.35, 0.1),
          offsetY: randRange(-0.3, 0.3),
        })
      : createContractiveAffine(0.56, 0.84, 0.36, {
          allowMirror: false,
          maxShear: 0.32,
          angle: swirlAngle,
        });

  const transforms: Transform[] = [
    {
      id: `${prefix}-t1`,
      name: primaryVar === 'spiral' ? 'Spiral Arm' : 'Exponential Eddy',
      ...primaryAffine,
      weight: round3(randRange(0.85, 1.35)),
      colorIndex: round3(randRange(0.12, 0.34)),
      variationWeights: buildVariationWeights({
        [primaryVar]: round3(randRange(0.65, 0.95)),
        linear: round3(randRange(0.12, 0.32)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t2`,
      name: 'Linear Bridge',
      ...createContractiveAffine(0.64, 0.86, 0.42, {
        allowMirror: false,
        maxShear: 0.26,
        angle: swirlAngle + randRange(0.35, 0.85),
      }),
      weight: round3(randRange(0.9, 1.45)),
      colorIndex: round3(randRange(0.55, 0.82)),
      variationWeights: buildVariationWeights({
        linear: round3(randRange(0.75, 1.0)),
        [primaryVar]: round3(randRange(0.08, 0.25)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  if (Math.random() < 0.65) {
    transforms.push({
      id: `${prefix}-t3`,
      name: 'Vortex Counter',
      ...createContractiveAffine(0.38, 0.64, 0.45, {
        allowMirror: true,
        maxShear: 0.24,
        angle: -swirlAngle * 1.4,
      }),
      weight: round3(randRange(0.3, 0.65)),
      colorIndex: round3(randRange(0.82, 0.96)),
      variationWeights: buildVariationWeights({
        [primaryVar]: round3(randRange(0.45, 0.78)),
        eyefish: round3(randRange(0.15, 0.38)),
      }),
      variationParams: createDefaultVariationParams(),
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    });
  }

  return transforms;
}

function createVolumetric3dRecipe(prefix: string): GeneratedRecipe {
  const primaryChoice = pickOne<'julian3d' | 'torus3d' | 'hemisphere'>([
    'julian3d',
    'torus3d',
    'hemisphere',
  ]);
  const companionChoice: VariationId =
    primaryChoice === 'julian3d'
      ? pickOne(['torus3d', 'hemisphere', 'zcone'])
      : primaryChoice === 'torus3d'
        ? pickOne(['julian3d', 'hemisphere', 'waves2_3d'])
        : pickOne(['julian3d', 'torus3d', 'zcone']);

  const julian3dParams = {
    power: pickOne([3, 4, 5, 6, -3, -4]),
    dist: round3(randRange(0.85, 1.3)),
    zpower: round3(randRange(0.7, 1.45)),
  };
  const torus3dParams = {
    majorRadius: round3(randRange(0.95, 1.55)),
    minorRadius: round3(randRange(0.32, 0.62)),
  };
  const waves2_3dParams = {
    freqx: round3(randRange(1.8, 3.6)),
    freqy: round3(randRange(1.8, 3.6)),
    freqz: round3(randRange(1.8, 3.6)),
    scalex: round3(randRange(0.12, 0.28)),
    scaley: round3(randRange(0.12, 0.28)),
    scalez: round3(randRange(0.12, 0.28)),
  };
  const curl3dParams = {
    c1: round3(randRange(-0.24, 0.24)),
    c2: round3(randRange(-0.2, 0.2)),
    c3: round3(randRange(-0.2, 0.2)),
  };

  const shared3dParams = createDefaultVariationParams({
    julian3d: julian3dParams,
    torus3d: torus3dParams,
    waves2_3d: waves2_3dParams,
    curl3d: curl3dParams,
  });

  const primaryWeights: Partial<Record<VariationId, number>> = {
    [primaryChoice]: round3(randRange(0.78, 1.02)),
    post_rotate_x: round3(randRange(0.12, 0.28)),
  };
  if (primaryChoice === 'torus3d') {
    primaryWeights.linear = round3(randRange(0.08, 0.2));
  } else {
    primaryWeights.zcone = round3(randRange(0.08, 0.22));
  }

  const transforms: Transform[] = [
    {
      id: `${prefix}-t1`,
      name: `3D ${primaryChoice}`,
      ...createContractiveAffine(0.62, 0.84, 0.24, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(1.15, 1.65)),
      colorIndex: round3(randRange(0.14, 0.34)),
      variationWeights: buildVariationWeights(primaryWeights),
      variationParams: shared3dParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t2`,
      name: `3D ${companionChoice}`,
      ...createContractiveAffine(0.48, 0.74, 0.36, {
        allowMirror: true,
        maxShear: 0.1,
      }),
      weight: round3(randRange(0.6, 1.05)),
      colorIndex: round3(randRange(0.54, 0.78)),
      variationWeights: buildVariationWeights({
        [companionChoice]: round3(randRange(0.62, 0.94)),
        post_rotate_y: round3(randRange(-0.18, 0.18)),
        linear: round3(randRange(0.06, 0.16)),
      }),
      variationParams: shared3dParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t3`,
      name: '3D Depth Ribbon',
      ...createContractiveAffine(0.36, 0.62, 0.38, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.32, 0.62)),
      colorIndex: round3(randRange(0.84, 0.96)),
      variationWeights: buildVariationWeights({
        [Math.random() < 0.5 ? 'bubble3d' : 'curl3d']: round3(randRange(0.45, 0.78)),
        ztranslate: round3(randRange(-0.22, 0.28)),
        post_rotate_x: round3(randRange(0.12, 0.24)),
      }),
      variationParams: shared3dParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    transforms,
    finalTransforms: [],
    cameraOverrides: {
      camPitch: round3(randRange(38, 62)),
      camYaw: round3(randRange(-45, 45)),
      camPerspective: round3(randRange(0.28, 0.42)),
      camDOF: round3(randRange(0.08, 0.18)),
      camZFocus: 0,
    },
    coloringMode: 'z-depth',
  };
}

function createHyperbolicLatticeRecipe(prefix: string): GeneratedRecipe {
  const hyperVar: 'hypertile1' | 'hypertile2' =
    Math.random() < 0.5 ? 'hypertile1' : 'hypertile2';
  const companionVar: 'mobius' | 'julian' = Math.random() < 0.5 ? 'mobius' : 'julian';
  const hyperParams = pickHyperbolicPQ();
  const baseMobius: MobiusParams = {
    re_a: round3(randRange(0.75, 1.12)),
    im_a: round3(randRange(-0.32, 0.32)),
    re_b: round3(randRange(-0.48, 0.48)),
    im_b: round3(randRange(-0.38, 0.38)),
    re_c: round3(randRange(-0.38, 0.38)),
    im_c: round3(randRange(-0.32, 0.32)),
    re_d: round3(randRange(0.75, 1.12)),
    im_d: round3(randRange(-0.32, 0.32)),
  };
  const sharedParams = createDefaultVariationParams({
    hypertile1: hyperParams,
    hypertile2: hyperParams,
    mobius: baseMobius,
    julian: {
      power: pickOne([3, 4, 5, 6, -3, -4]),
      dist: round3(randRange(0.85, 1.32)),
    },
  });

  const transforms: Transform[] = [
    {
      id: `${prefix}-t1`,
      name: hyperVar === 'hypertile1' ? 'Hypertile I Core' : 'Hypertile II Core',
      ...createContractiveAffine(0.72, 0.92, 0.18, {
        allowMirror: false,
        maxShear: 0.06,
      }),
      weight: round3(randRange(1.1, 1.58)),
      colorIndex: round3(randRange(0.05, 0.18)),
      colorSpeed: round3(randRange(-0.82, -0.48)),
      variationWeights: buildVariationWeights({
        [hyperVar]: round3(randRange(0.84, 1.05)),
        linear: round3(randRange(0.03, 0.1)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t2`,
      name: companionVar === 'mobius' ? 'Mobius Inversion' : 'Julian Orbit',
      ...createContractiveAffine(0.56, 0.8, 0.28, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.65, 1.1)),
      colorIndex: round3(randRange(0.52, 0.68)),
      colorSpeed: round3(randRange(0.35, 0.72)),
      variationWeights: buildVariationWeights({
        [companionVar]: round3(randRange(0.74, 0.98)),
        spherical: round3(randRange(0.08, 0.22)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-t3`,
      name: 'Poincare Boundary',
      ...createContractiveAffine(0.42, 0.68, 0.34, {
        allowMirror: true,
        maxShear: 0.1,
      }),
      weight: round3(randRange(0.34, 0.66)),
      colorIndex: round3(randRange(0.86, 0.97)),
      colorSpeed: round3(randRange(-0.75, -0.38)),
      variationWeights: buildVariationWeights({
        [hyperVar === 'hypertile1' ? 'hypertile2' : 'hypertile1']: round3(
          randRange(0.55, 0.85)
        ),
        linear: round3(randRange(0.06, 0.16)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    transforms,
    finalTransforms: [],
  };
}

function createEllipticMandalaRecipe(prefix: string): GeneratedRecipe {
  const useEllipticSplits = Math.random() < 0.5;
  const order = pickOne([4, 5, 6, 8]);
  const baseAngle = randRange(0, Math.PI * 2);

  const sharedParams = createDefaultVariationParams({
    splits: {
      x: round3(randRange(0.14, 0.4) * (Math.random() < 0.5 ? 1 : -1)),
      y: round3(randRange(0.14, 0.4) * (Math.random() < 0.5 ? 1 : -1)),
    },
    wedge_julia: {
      angle: round3(randRange(0.28, 1.12)),
      hole: round3(randRange(-0.1, 0.24)),
      count: randInt(3, 6),
      swirl: round3(randRange(-0.55, 0.55)),
      power: randInt(3, 6) * (Math.random() < 0.25 ? -1 : 1),
      dist: round3(randRange(0.85, 1.32)),
    },
    curl: {
      c1: round3(randRange(-0.52, 0.52)),
      c2: round3(randRange(-0.22, 0.22)),
    },
  });

  const baseTransforms: Transform[] = useEllipticSplits
    ? [
        {
          id: `${prefix}-t1`,
          name: 'Elliptic Core',
          ...createContractiveAffine(0.6, 0.82, 0.28, {
            allowMirror: false,
            maxShear: 0.08,
            angle: baseAngle,
          }),
          weight: round3(randRange(1.1, 1.55)),
          colorIndex: round3(randRange(0.14, 0.34)),
          variationWeights: buildVariationWeights({
            elliptic: round3(randRange(0.75, 1.0)),
            linear: round3(randRange(0.06, 0.18)),
          }),
          variationParams: sharedParams,
          postTransform: createIdentityAffine(),
          postTransformEnabled: false,
        },
        {
          id: `${prefix}-t2`,
          name: 'Splits Symmetry',
          ...createContractiveAffine(0.46, 0.72, 0.32, {
            allowMirror: true,
            maxShear: 0.08,
            angle: baseAngle + Math.PI / order,
          }),
          weight: round3(randRange(0.6, 0.98)),
          colorIndex: round3(randRange(0.62, 0.88)),
          variationWeights: buildVariationWeights({
            splits: round3(randRange(0.72, 0.96)),
            elliptic: round3(randRange(0.14, 0.32)),
          }),
          variationParams: sharedParams,
          postTransform: createIdentityAffine(),
          postTransformEnabled: false,
        },
      ]
    : [
        {
          id: `${prefix}-t1`,
          name: 'Wedge Julia Core',
          ...createContractiveAffine(0.62, 0.84, 0.26, {
            allowMirror: false,
            maxShear: 0.08,
            angle: baseAngle,
          }),
          weight: round3(randRange(1.15, 1.58)),
          colorIndex: round3(randRange(0.14, 0.34)),
          variationWeights: buildVariationWeights({
            wedge_julia: round3(randRange(0.78, 1.02)),
            linear: round3(randRange(0.05, 0.14)),
          }),
          variationParams: sharedParams,
          postTransform: createIdentityAffine(),
          postTransformEnabled: false,
        },
        {
          id: `${prefix}-t2`,
          name: 'Curl Filigree',
          ...createContractiveAffine(0.46, 0.72, 0.34, {
            allowMirror: true,
            maxShear: 0.1,
            angle: baseAngle + Math.PI / order,
          }),
          weight: round3(randRange(0.55, 0.95)),
          colorIndex: round3(randRange(0.62, 0.88)),
          variationWeights: buildVariationWeights({
            curl: round3(randRange(0.68, 0.96)),
            linear: round3(randRange(0.08, 0.2)),
          }),
          variationParams: sharedParams,
          postTransform: createIdentityAffine(),
          postTransformEnabled: false,
        },
      ];

  return {
    transforms: applySymmetry(baseTransforms, order, Math.random() < 0.35),
    finalTransforms: [],
    coloringMode: 'radial',
  };
}

function buildRecipeForType(
  type: ConcreteGeneratorType,
  prefix: string
): GeneratedRecipe {
  switch (type) {
    case 'flower':
      return createFlowerRecipe(prefix);
    case 'heart':
      return createHeartRecipe(prefix);
    case 'mandala':
      return createMandalaRecipe(prefix);
    case 'julian-lace':
      return { transforms: createJulianLaceTransforms(prefix), finalTransforms: [] };
    case 'gnarl':
      return { transforms: createGnarlTransforms(prefix), finalTransforms: [] };
    case 'bokeh-bubbles':
      return { transforms: createBokehBubblesTransforms(prefix), finalTransforms: [] };
    case 'kaleidoscope':
      return { transforms: createKaleidoscopeTransforms(prefix), finalTransforms: [] };
    case 'kleinian-mobius':
      return { transforms: createKleinianMobiusTransforms(prefix), finalTransforms: [] };
    case 'spiral-vortex':
      return { transforms: createSpiralVortexTransforms(prefix), finalTransforms: [] };
    case 'volumetric-3d':
      return createVolumetric3dRecipe(prefix);
    case 'hyperbolic-lattice':
      return createHyperbolicLatticeRecipe(prefix);
    case 'elliptic-mandala':
      return createEllipticMandalaRecipe(prefix);
  }
}

function compileProbeTransform(t: Transform, cumulativeWeight: number) {
  const activeVariations = Object.entries(t.variationWeights)
    .filter(
      ([id, w]) =>
        w !== 0 &&
        Number.isFinite(w) &&
        id !== 'post_rotate_x' &&
        id !== 'post_rotate_y'
    )
    .map(([id, weight]) => ({
      fn: VARIATION_MAP[id as VariationId],
      weight,
    }));
  return {
    t,
    post: t.postTransform ?? createIdentityAffine(),
    params: cloneVariationParams(t.variationParams),
    cumulativeWeight,
    variations: activeVariations,
    postRotateXWeight: t.variationWeights.post_rotate_x ?? 0,
    postRotateYWeight: t.variationWeights.post_rotate_y ?? 0,
  };
}

function autoFrameTransforms(
  transforms: readonly Transform[],
  finalTransforms: readonly Transform[] = [],
  camera3D?: Pick<Camera, 'camPitch' | 'camYaw' | 'camPerspective'>
): Camera | null {
  let totalWeight = 0;
  const compiled = transforms
    .filter((t) => t.weight > 0)
    .map((t) => {
      totalWeight += t.weight;
      return compileProbeTransform(t, totalWeight);
    });

  if (compiled.length === 0 || totalWeight <= 0) {
    return null;
  }

  const compiledFinals = finalTransforms
    .filter((t) => t.enabled !== false)
    .map((t) => compileProbeTransform(t, 1));

  let rng = (Math.floor(Math.random() * 0x7fffffff) | 1) >>> 0;
  const nextRand = (): number => {
    let x = rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    rng = x;
    return (x >>> 0) * 2.3283064365386963e-10;
  };

  let x = nextRand() * 2 - 1;
  let y = nextRand() * 2 - 1;
  let z = 0;
  let iter = 0;
  const xs: number[] = [];
  const ys: number[] = [];
  const tmp: Point3D = { x: 0, y: 0, z: 0 };
  const ctx: VariationContext = { x: 0, y: 0, z: 0, r: 0, r2: 0, theta: 0, c: 0, f: 0 };

  const PROBE_STEPS = 2400;
  for (let s = 0; s < PROBE_STEPS; s++) {
    if (iter >= 512) {
      x = nextRand() * 2 - 1;
      y = nextRand() * 2 - 1;
      z = 0;
      iter = 0;
    }

    const rPick = nextRand() * totalWeight;
    let entry = compiled[compiled.length - 1];
    for (let i = 0; i < compiled.length; i++) {
      if (rPick <= compiled[i].cumulativeWeight) {
        entry = compiled[i];
        break;
      }
    }

    const { t, post, params, variations } = entry;
    const ax = t.a * x + t.b * y + t.c;
    const ay = t.d * x + t.e * y + t.f;
    const r2 = ax * ax + ay * ay;
    ctx.x = ax;
    ctx.y = ay;
    ctx.z = z;
    ctx.r2 = r2;
    ctx.r = Math.sqrt(r2);
    ctx.theta = Math.atan2(ay, ax);
    ctx.c = t.c;
    ctx.f = t.f;

    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let v = 0; v < variations.length; v++) {
      tmp.z = ctx.z;
      variations[v].fn(ctx, tmp, params, nextRand);
      nx += variations[v].weight * tmp.x;
      ny += variations[v].weight * tmp.y;
      nz += variations[v].weight * tmp.z;
    }
    if (entry.postRotateXWeight !== 0) {
      const angle = entry.postRotateXWeight * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const ry = ny * cosA - nz * sinA;
      const rz = ny * sinA + nz * cosA;
      ny = ry;
      nz = rz;
    }
    if (entry.postRotateYWeight !== 0) {
      const angle = entry.postRotateYWeight * Math.PI;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rx = nx * cosA + nz * sinA;
      const rz = -nx * sinA + nz * cosA;
      nx = rx;
      nz = rz;
    }
    if ((t.variationWeights.flatten ?? 0) !== 0) {
      nz = 0;
    }

    if (t.postTransformEnabled) {
      const px = post.a * nx + post.b * ny + post.c;
      const py = post.d * nx + post.e * ny + post.f;
      nx = px;
      ny = py;
    }

    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(nz) ||
      Math.abs(nx) > 400 ||
      Math.abs(ny) > 400 ||
      Math.abs(nz) > 400
    ) {
      x = nextRand() * 2 - 1;
      y = nextRand() * 2 - 1;
      z = 0;
      iter = 0;
      continue;
    }

    x = nx;
    y = ny;
    z = nz;
    iter++;

    if (iter > 25) {
      let plotX = x;
      let plotY = y;
      let plotZ = z;

      if (compiledFinals.length > 0) {
        let escaped = false;
        for (let fi = 0; fi < compiledFinals.length; fi++) {
          const compiledFinal = compiledFinals[fi];
          const ft = compiledFinal.t;
          const fax = ft.a * plotX + ft.b * plotY + ft.c;
          const fay = ft.d * plotX + ft.e * plotY + ft.f;
          const fr2 = fax * fax + fay * fay;
          ctx.x = fax;
          ctx.y = fay;
          ctx.z = plotZ;
          ctx.r2 = fr2;
          ctx.r = Math.sqrt(fr2);
          ctx.theta = Math.atan2(fay, fax);
          ctx.c = ft.c;
          ctx.f = ft.f;

          let fx = 0;
          let fy = 0;
          let fz = 0;
          for (let v = 0; v < compiledFinal.variations.length; v++) {
            tmp.z = ctx.z;
            compiledFinal.variations[v].fn(ctx, tmp, compiledFinal.params, nextRand);
            fx += compiledFinal.variations[v].weight * tmp.x;
            fy += compiledFinal.variations[v].weight * tmp.y;
            fz += compiledFinal.variations[v].weight * tmp.z;
          }
          if (compiledFinal.postRotateXWeight !== 0) {
            const angle = compiledFinal.postRotateXWeight * Math.PI;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const ry = fy * cosA - fz * sinA;
            const rz = fy * sinA + fz * cosA;
            fy = ry;
            fz = rz;
          }
          if (compiledFinal.postRotateYWeight !== 0) {
            const angle = compiledFinal.postRotateYWeight * Math.PI;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const rx = fx * cosA + fz * sinA;
            const rz = -fx * sinA + fz * cosA;
            fx = rx;
            fz = rz;
          }
          if ((ft.variationWeights.flatten ?? 0) !== 0) {
            fz = 0;
          }

          if (ft.postTransformEnabled) {
            const fpx =
              compiledFinal.post.a * fx +
              compiledFinal.post.b * fy +
              compiledFinal.post.c;
            const fpy =
              compiledFinal.post.d * fx +
              compiledFinal.post.e * fy +
              compiledFinal.post.f;
            fx = fpx;
            fy = fpy;
          }

          if (
            !Number.isFinite(fx) ||
            !Number.isFinite(fy) ||
            !Number.isFinite(fz) ||
            Math.abs(fx) > 400 ||
            Math.abs(fy) > 400 ||
            Math.abs(fz) > 400
          ) {
            escaped = true;
            break;
          }

          plotX = fx;
          plotY = fy;
          plotZ = fz;
        }
        if (escaped) {
          continue;
        }
      }

      const pitchRad = ((camera3D?.camPitch ?? 0) * Math.PI) / 180;
      const yawRad = ((camera3D?.camYaw ?? 0) * Math.PI) / 180;
      const perspective = Math.max(0, Math.min(1, camera3D?.camPerspective ?? 0));
      let projX = plotX;
      let projY = plotY;
      if (pitchRad !== 0 || yawRad !== 0 || perspective > 0) {
        const cosYaw = Math.cos(yawRad);
        const sinYaw = Math.sin(yawRad);
        const cosPitch = Math.cos(pitchRad);
        const sinPitch = Math.sin(pitchRad);
        const yx = plotX * cosYaw + plotZ * sinYaw;
        const yz = -plotX * sinYaw + plotZ * cosYaw;
        const py3 = plotY * cosPitch - yz * sinPitch;
        const pz3 = plotY * sinPitch + yz * cosPitch;
        if (perspective > 0) {
          const denom = Math.max(0.15, 1.0 - pz3 * perspective);
          projX = yx / denom;
          projY = py3 / denom;
        } else {
          projX = yx;
          projY = py3;
        }
      }

      xs.push(projX);
      ys.push(projY);
    }
  }

  if (xs.length < 520) {
    return null;
  }

  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);

  const n = xs.length;
  const p04 = Math.floor(n * 0.04);
  const p96 = Math.min(n - 1, Math.floor(n * 0.96));
  const p25 = Math.floor(n * 0.25);
  const p75 = Math.min(n - 1, Math.floor(n * 0.75));

  const spanX = xs[p96] - xs[p04];
  const spanY = ys[p96] - ys[p04];
  const iqrX = xs[p75] - xs[p25];
  const iqrY = ys[p75] - ys[p25];

  if (Math.max(spanX, spanY) < 0.1 || Math.max(iqrX, iqrY) < 0.03) {
    return null;
  }

  const centerX = (xs[p04] + xs[p96]) * 0.5;
  const centerY = (ys[p04] + ys[p96]) * 0.5;
  const halfSpan = Math.max(spanX, spanY) * 0.5;
  const zoom = Math.max(0.14, Math.min(2.6, 0.85 / Math.max(halfSpan, 0.14)));

  return {
    x: round3(centerX),
    y: round3(centerY),
    zoom: round3(zoom),
    rotation: 0,
  };
}

interface Curated3DRecipeSpec {
  label: string;
  recipe: GeneratedRecipe;
  brightnessRange: readonly [number, number];
}

function generate3DGradient(randomizePalette?: boolean): GradientStop[] {
  if (randomizePalette === false) {
    return cloneGradientStops(pickOne(GRADIENT_PRESETS).stops);
  }

  const baseHue = Math.random() * 360;
  const shiftA = pickOne([48, 64, 132, 165, 205]);
  const shiftB = pickOne([145, 180, 225, 275]);
  const tipHue = (baseHue + shiftB + randRange(-18, 22)) % 360;

  const stops: GradientStop[] = [
    { position: 0.0, color: hslToHex(baseHue, randRange(66, 82), randRange(10, 15)) },
    {
      position: 0.24,
      color: hslToHex(baseHue + randRange(14, 28), randRange(84, 96), randRange(40, 50)),
    },
    {
      position: 0.5,
      color: hslToHex(baseHue + shiftA, randRange(88, 98), randRange(54, 64)),
    },
    {
      position: 0.76,
      color: hslToHex(baseHue + shiftB, randRange(90, 98), randRange(66, 76)),
    },
    { position: 1.0, color: hslToHex(tipHue, randRange(88, 96), randRange(88, 94)) },
  ];

  return normalizeGradientStops(stops);
}

function createLotusBowl3dRecipe(prefix: string): Curated3DRecipeSpec {
  const julianPower = randInt(5, 8);
  const curlSign = Math.random() < 0.5 ? 1 : -1;
  const c1 = round3(randRange(0.2, 0.38) * curlSign);
  const c2 = round3(randRange(0.08, 0.2) * -curlSign);
  const hemisphereWeight = round3(randRange(0.65, 0.95));

  const sharedParams = createDefaultVariationParams({
    curl: { c1, c2 },
    julian3d: {
      power: julianPower,
      dist: 1.0,
      zpower: 1.2,
    },
  });

  const transforms: Transform[] = [
    {
      id: `${prefix}-core`,
      name: 'Lotus Curl Core',
      ...createContractiveAffine(0.56, 0.72, 0.16, {
        allowMirror: false,
        maxShear: 0.06,
      }),
      weight: round3(randRange(1.05, 1.38)),
      colorIndex: round3(randRange(0.05, 0.14)),
      variationWeights: buildVariationWeights({
        linear: round3(randRange(0.38, 0.54)),
        curl: round3(randRange(0.42, 0.58)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-petals`,
      name: 'Julian3D Petals',
      ...createContractiveAffine(0.62, 0.8, 0.2, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(1.25, 1.65)),
      colorIndex: round3(randRange(0.44, 0.58)),
      variationWeights: buildVariationWeights({
        julian3d: round3(randRange(0.84, 1.0)),
        post_rotate_x: round3(randRange(0.05, 0.12)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-cup`,
      name: 'Hemisphere Bowl',
      ...createContractiveAffine(0.5, 0.7, 0.24, {
        allowMirror: false,
        maxShear: 0.06,
      }),
      weight: round3(randRange(0.68, 0.96)),
      colorIndex: round3(randRange(0.84, 0.95)),
      variationWeights: buildVariationWeights({
        hemisphere: hemisphereWeight,
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    label: '3D Lotus Bowl',
    recipe: {
      transforms,
      finalTransforms: [],
      cameraOverrides: {
        camPitch: round3(randRange(54, 65)),
        camYaw: round3(randRange(-45, 45)),
        camPerspective: 0.34,
        camDOF: 0.06,
        camZFocus: 0,
      },
      coloringMode: 'z-depth',
    },
    brightnessRange: [5.0, 6.4],
  };
}

function createOrbitalGyroscope3dRecipe(prefix: string): Curated3DRecipeSpec {
  const rotSignX = Math.random() < 0.5 ? 1 : -1;
  const rotSignY = Math.random() < 0.5 ? 1 : -1;
  const tiltX1 = round3(randRange(0.18, 0.32) * rotSignX);
  const tiltY1 = round3(randRange(0.18, 0.32) * rotSignY);
  const tiltX2 = round3(randRange(0.18, 0.32) * -rotSignX);
  const tiltY2 = round3(randRange(0.18, 0.32) * -rotSignY);

  const sharedParams = createDefaultVariationParams({
    torus3d: {
      majorRadius: 1.15,
      minorRadius: 0.4,
    },
  });

  const transforms: Transform[] = [
    {
      id: `${prefix}-torus`,
      name: 'Outer Torus Ring',
      ...createContractiveAffine(0.64, 0.82, 0.14, {
        allowMirror: false,
        maxShear: 0.06,
      }),
      weight: round3(randRange(1.25, 1.65)),
      colorIndex: round3(randRange(0.05, 0.16)),
      variationWeights: buildVariationWeights({
        torus3d: round3(randRange(0.86, 1.0)),
        post_rotate_x: tiltX1,
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-bubble`,
      name: 'Orbital Bubble Core',
      ...createContractiveAffine(0.58, 0.78, 0.18, {
        allowMirror: false,
        maxShear: 0.06,
      }),
      weight: round3(randRange(0.88, 1.25)),
      colorIndex: round3(randRange(0.45, 0.6)),
      variationWeights: buildVariationWeights({
        bubble3d: round3(randRange(0.76, 0.96)),
        linear: round3(randRange(0.1, 0.22)),
        post_rotate_y: tiltY1,
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-gimbal`,
      name: 'Cross Gimbal Ring',
      ...createContractiveAffine(0.48, 0.68, 0.22, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.56, 0.88)),
      colorIndex: round3(randRange(0.84, 0.95)),
      variationWeights: buildVariationWeights({
        torus3d: round3(randRange(0.54, 0.78)),
        bubble3d: round3(randRange(0.22, 0.38)),
        post_rotate_x: tiltX2,
        post_rotate_y: tiltY2,
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    label: '3D Orbital Gyroscope',
    recipe: {
      transforms,
      finalTransforms: [],
      cameraOverrides: {
        camPitch: round3(randRange(42, 58)),
        camYaw: round3(randRange(-38, 38)),
        camPerspective: 0.32,
        camDOF: 0.12,
        camZFocus: 0,
      },
      coloringMode: 'ifs',
    },
    brightnessRange: [5.0, 6.5],
  };
}

function createAscensionHelix3dRecipe(prefix: string): Curated3DRecipeSpec {
  const spinDeg = randRange(24, 38) * (Math.random() < 0.5 ? 1 : -1);
  const spinRad = (spinDeg * Math.PI) / 180;
  const cosS = Math.cos(spinRad) * 0.85;
  const sinS = Math.sin(spinRad) * 0.85;
  const zStep = round3(randRange(0.18, 0.28));
  const useFlower = Math.random() < 0.5;

  const accentParams = createDefaultVariationParams({
    julian: {
      power: pickOne([3, 4, 5, -3, -4]),
      dist: round3(randRange(0.9, 1.2)),
    },
    flower: {
      petals: randInt(4, 7),
      holes: round3(randRange(0.08, 0.26)),
    },
  });

  const transforms: Transform[] = [
    {
      id: `${prefix}-spiral`,
      name: 'Helix Spiral',
      a: round3(cosS),
      b: round3(-sinS),
      c: round3(randRange(0.1, 0.22) * (Math.random() < 0.5 ? 1 : -1)),
      d: round3(sinS),
      e: round3(cosS),
      f: round3(randRange(0.08, 0.2)),
      weight: round3(randRange(1.65, 2.05)),
      colorIndex: round3(randRange(0.05, 0.16)),
      variationWeights: buildVariationWeights({
        linear: 0.85,
        ztranslate: zStep,
      }),
      variationParams: accentParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-accent`,
      name: useFlower ? 'Flower Accent' : 'Julian Accent',
      ...createContractiveAffine(0.46, 0.64, 0.34, {
        allowMirror: false,
        maxShear: 0.08,
        offsetX: randRange(0.2, 0.36),
        offsetY: randRange(-0.22, 0.22),
      }),
      weight: round3(randRange(0.48, 0.72)),
      colorIndex: round3(randRange(0.45, 0.62)),
      variationWeights: buildVariationWeights({
        [useFlower ? 'flower' : 'julian']: round3(randRange(0.72, 0.94)),
        zscale: 0.14,
      }),
      variationParams: accentParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-spire`,
      name: 'Ascension Counter',
      ...createContractiveAffine(0.4, 0.58, 0.24, {
        allowMirror: false,
        maxShear: 0.06,
        angle: -spinRad * 0.85,
      }),
      weight: round3(randRange(0.32, 0.52)),
      colorIndex: round3(randRange(0.84, 0.95)),
      variationWeights: buildVariationWeights({
        linear: round3(randRange(0.58, 0.76)),
        zcone: round3(randRange(0.14, 0.24)),
        post_rotate_y: round3(randRange(0.06, 0.14)),
      }),
      variationParams: accentParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    label: '3D Ascension Helix',
    recipe: {
      transforms,
      finalTransforms: [],
      cameraOverrides: {
        camPitch: round3(randRange(60, 72)),
        camYaw: round3(randRange(-42, 42)),
        camPerspective: 0.38,
        camDOF: 0.08,
        camZFocus: 0,
      },
      coloringMode: 'z-depth',
    },
    brightnessRange: [5.2, 6.8],
  };
}

function createVolumetricCoral3dRecipe(prefix: string): Curated3DRecipeSpec {
  const wavesParams = {
    freqx: round3(randRange(2.4, 3.2)),
    freqy: round3(randRange(2.4, 3.2)),
    freqz: round3(randRange(2.4, 3.2)),
    scalex: round3(randRange(0.26, 0.34)),
    scaley: round3(randRange(0.26, 0.34)),
    scalez: round3(randRange(0.26, 0.34)),
  };
  const curl3dParams = {
    c1: 0.18,
    c2: round3(randRange(-0.14, 0.14)),
    c3: round3(randRange(-0.12, 0.12)),
  };

  const sharedParams = createDefaultVariationParams({
    waves2_3d: wavesParams,
    curl3d: curl3dParams,
  });

  const transforms: Transform[] = [
    {
      id: `${prefix}-waves`,
      name: 'Coral Waves3D',
      ...createContractiveAffine(0.84, 0.94, 0.16, {
        allowMirror: false,
        maxShear: 0.06,
      }),
      weight: round3(randRange(1.45, 1.95)),
      colorIndex: round3(randRange(0.05, 0.16)),
      variationWeights: buildVariationWeights({
        waves2_3d: round3(randRange(0.88, 1.02)),
        zcone: 0.06,
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-reef`,
      name: 'Curl3D Reef',
      ...createContractiveAffine(0.6, 0.78, 0.36, {
        allowMirror: true,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.55, 0.85)),
      colorIndex: round3(randRange(0.44, 0.62)),
      variationWeights: buildVariationWeights({
        curl3d: round3(randRange(0.68, 0.9)),
        zcone: 0.25,
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
    {
      id: `${prefix}-branch`,
      name: 'Coral Branch',
      ...createContractiveAffine(0.52, 0.72, 0.38, {
        allowMirror: false,
        maxShear: 0.08,
      }),
      weight: round3(randRange(0.36, 0.6)),
      colorIndex: round3(randRange(0.84, 0.95)),
      variationWeights: buildVariationWeights({
        waves2_3d: round3(randRange(0.52, 0.74)),
        curl3d: round3(randRange(0.24, 0.4)),
        post_rotate_x: round3(randRange(0.08, 0.18)),
      }),
      variationParams: sharedParams,
      postTransform: createIdentityAffine(),
      postTransformEnabled: false,
    },
  ];

  return {
    label: '3D Volumetric Coral',
    recipe: {
      transforms,
      finalTransforms: [],
      cameraOverrides: {
        camPitch: round3(randRange(45, 60)),
        camYaw: round3(randRange(-42, 42)),
        camPerspective: 0.3,
        camDOF: 0.16,
        camZFocus: 0,
      },
      coloringMode: 'velocity',
    },
    brightnessRange: [5.0, 6.6],
  };
}

const CURATED_3D_RECIPE_BUILDERS = [
  createLotusBowl3dRecipe,
  createOrbitalGyroscope3dRecipe,
  createAscensionHelix3dRecipe,
  createVolumetricCoral3dRecipe,
] as const;

export function generate3DFlame(
  recipeIndex?: number,
  options?: Partial<RandomBatchOptions>
): FlamePreset {
  const count = CURATED_3D_RECIPE_BUILDERS.length;
  const resolvedIndex =
    typeof recipeIndex === 'number' && Number.isFinite(recipeIndex)
      ? ((Math.floor(recipeIndex) % count) + count) % count
      : randInt(0, count - 1);
  const buildSpec = CURATED_3D_RECIPE_BUILDERS[resolvedIndex];
  const uid = uidPrefix(`gen-3d-${resolvedIndex}`);
  const gradientStops = generate3DGradient(options?.randomizePalette);
  const adjective = pickOne(NAME_ADJECTIVES);

  for (let attempt = 0; attempt < 12; attempt++) {
    const spec = buildSpec(`${uid}-${attempt}`);
    const { recipe } = spec;
    const camera = autoFrameTransforms(
      recipe.transforms,
      recipe.finalTransforms,
      recipe.cameraOverrides
    );
    if (!camera) continue;

    const mergedCamera: Camera = recipe.cameraOverrides
      ? { ...camera, ...recipe.cameraOverrides }
      : camera;

    return {
      id: uid,
      name: `${adjective} ${spec.label}`,
      transforms: recipe.transforms,
      finalTransforms: recipe.finalTransforms,
      camera: mergedCamera,
      ...(recipe.cameraOverrides?.camPitch !== undefined
        ? { camPitch: recipe.cameraOverrides.camPitch }
        : {}),
      ...(recipe.cameraOverrides?.camYaw !== undefined
        ? { camYaw: recipe.cameraOverrides.camYaw }
        : {}),
      ...(recipe.cameraOverrides?.camPerspective !== undefined
        ? { camPerspective: recipe.cameraOverrides.camPerspective }
        : {}),
      ...(recipe.cameraOverrides?.camDOF !== undefined
        ? { camDOF: recipe.cameraOverrides.camDOF }
        : {}),
      ...(recipe.cameraOverrides?.camZFocus !== undefined
        ? { camZFocus: recipe.cameraOverrides.camZFocus }
        : {}),
      ...(recipe.coloringMode ? { coloringMode: recipe.coloringMode } : {}),
      toneMapping: {
        gamma: round3(randRange(2.2, 2.45)),
        brightness: round3(randRange(spec.brightnessRange[0], spec.brightnessRange[1])),
        vibrancy: round3(randRange(0.78, 0.9)),
      },
      gradientStops,
      transparentBackground: false,
    };
  }

  const fallbackSpec = buildSpec(`${uid}-fb`);
  const fallbackRecipe = fallbackSpec.recipe;
  const fallbackCamera: Camera = fallbackRecipe.cameraOverrides
    ? { x: 0, y: 0, zoom: 0.55, rotation: 0, ...fallbackRecipe.cameraOverrides }
    : { x: 0, y: 0, zoom: 0.55, rotation: 0 };

  return {
    id: uid,
    name: `${adjective} ${fallbackSpec.label}`,
    transforms: fallbackRecipe.transforms,
    finalTransforms: fallbackRecipe.finalTransforms,
    camera: fallbackCamera,
    ...(fallbackRecipe.cameraOverrides?.camPitch !== undefined
      ? { camPitch: fallbackRecipe.cameraOverrides.camPitch }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camYaw !== undefined
      ? { camYaw: fallbackRecipe.cameraOverrides.camYaw }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camPerspective !== undefined
      ? { camPerspective: fallbackRecipe.cameraOverrides.camPerspective }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camDOF !== undefined
      ? { camDOF: fallbackRecipe.cameraOverrides.camDOF }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camZFocus !== undefined
      ? { camZFocus: fallbackRecipe.cameraOverrides.camZFocus }
      : {}),
    ...(fallbackRecipe.coloringMode ? { coloringMode: fallbackRecipe.coloringMode } : {}),
    toneMapping: { gamma: 2.3, brightness: 5.6, vibrancy: 0.84 },
    gradientStops,
    transparentBackground: false,
  };
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

export function create3DBatchSlots(
  totalCount: number,
  options?: Partial<RandomBatchOptions>
): FlamePreset[] {
  const clampedTotal = Math.max(0, Math.floor(totalCount));
  if (clampedTotal === 0) return [];

  const recipeIndices = shuffleInPlace([0, 1, 2, 3]);
  const threeDFlames: FlamePreset[] = [];

  if (clampedTotal >= 12) {
    for (const idx of recipeIndices) {
      threeDFlames.push(generate3DFlame(idx, options));
    }
    threeDFlames.push(generate3DFlame(undefined, options));
  } else if (clampedTotal >= 4) {
    const pickCount = Math.min(4, Math.max(2, Math.round(clampedTotal / 3)));
    for (let i = 0; i < pickCount; i++) {
      threeDFlames.push(generate3DFlame(recipeIndices[i], options));
    }
  } else if (clampedTotal >= 2) {
    threeDFlames.push(generate3DFlame(recipeIndices[0], options));
  }

  return threeDFlames;
}

function generateGradientForType(
  type: ConcreteGeneratorType,
  randomizePalette?: boolean
): GradientStop[] {
  if (randomizePalette === true) {
    return generateRandomGradient();
  }
  switch (type) {
    case 'flower':
      return generateFloralGradient();
    case 'heart':
      return generateHeartGradient();
    case 'mandala':
    case 'elliptic-mandala':
      return generateMandalaGradient();
    case 'bokeh-bubbles':
      return generateBokehGradient();
    default:
      return randomizePalette === false
        ? cloneGradientStops(pickOne(GRADIENT_PRESETS).stops)
        : generateRandomGradient();
  }
}

export function generateFlame(
  type: GeneratorType,
  options?: Partial<RandomBatchOptions>
): FlamePreset {
  const resolvedType: ConcreteGeneratorType =
    type === 'random-all' ? pickOne(CONCRETE_GENERATORS) : type;
  const uid = uidPrefix(`gen-${resolvedType}`);
  const gradientStops = generateGradientForType(resolvedType, options?.randomizePalette);
  const name = `${pickOne(NAME_ADJECTIVES)} ${pickOne(GENERATOR_NOUNS[resolvedType])}`;
  const includeFinalTransform = options?.includeFinalTransform === true;
  const includeRandomVariation = options?.includeRandomVariation === true;

  for (let attempt = 0; attempt < 12; attempt++) {
    const recipe = buildRecipeForType(resolvedType, `${uid}-${attempt}`);
    const transforms = includeRandomVariation
      ? injectCuratedVariation(recipe.transforms)
      : recipe.transforms;
    const finalTransforms = includeFinalTransform
      ? [
          ...recipe.finalTransforms,
          createRandomFinalTransform(`${uid}-${attempt}`, recipe.finalTransforms.length + 1),
        ]
      : recipe.finalTransforms;
    const camera = autoFrameTransforms(transforms, finalTransforms, recipe.cameraOverrides);
    if (!camera) continue;

    const mergedCamera: Camera = recipe.cameraOverrides
      ? { ...camera, ...recipe.cameraOverrides }
      : camera;

    return {
      id: uid,
      name,
      transforms,
      finalTransforms,
      camera: mergedCamera,
      ...(recipe.cameraOverrides?.camPitch !== undefined
        ? { camPitch: recipe.cameraOverrides.camPitch }
        : {}),
      ...(recipe.cameraOverrides?.camYaw !== undefined
        ? { camYaw: recipe.cameraOverrides.camYaw }
        : {}),
      ...(recipe.cameraOverrides?.camPerspective !== undefined
        ? { camPerspective: recipe.cameraOverrides.camPerspective }
        : {}),
      ...(recipe.cameraOverrides?.camDOF !== undefined
        ? { camDOF: recipe.cameraOverrides.camDOF }
        : {}),
      ...(recipe.cameraOverrides?.camZFocus !== undefined
        ? { camZFocus: recipe.cameraOverrides.camZFocus }
        : {}),
      ...(recipe.coloringMode ? { coloringMode: recipe.coloringMode } : {}),
      toneMapping: {
        gamma: round3(randRange(2.15, 2.5)),
        brightness: round3(
          resolvedType === 'bokeh-bubbles'
            ? randRange(5.6, 7.4)
            : resolvedType === 'heart' || resolvedType === 'flower'
              ? randRange(5.2, 6.8)
              : randRange(4.8, 6.5)
        ),
        vibrancy: round3(randRange(0.76, 0.88)),
      },
      gradientStops,
      transparentBackground: false,
    };
  }

  const fallbackRecipe = buildRecipeForType(resolvedType, `${uid}-fb`);
  const fallbackTransforms = includeRandomVariation
    ? injectCuratedVariation(fallbackRecipe.transforms)
    : fallbackRecipe.transforms;
  const fallbackFinals = includeFinalTransform
    ? [
        ...fallbackRecipe.finalTransforms,
        createRandomFinalTransform(`${uid}-fb`, fallbackRecipe.finalTransforms.length + 1),
      ]
    : fallbackRecipe.finalTransforms;
  const fallbackCamera: Camera = fallbackRecipe.cameraOverrides
    ? { x: 0, y: 0, zoom: 0.55, rotation: 0, ...fallbackRecipe.cameraOverrides }
    : { x: 0, y: 0, zoom: 0.55, rotation: 0 };

  return {
    id: uid,
    name,
    transforms: fallbackTransforms,
    finalTransforms: fallbackFinals,
    camera: fallbackCamera,
    ...(fallbackRecipe.cameraOverrides?.camPitch !== undefined
      ? { camPitch: fallbackRecipe.cameraOverrides.camPitch }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camYaw !== undefined
      ? { camYaw: fallbackRecipe.cameraOverrides.camYaw }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camPerspective !== undefined
      ? { camPerspective: fallbackRecipe.cameraOverrides.camPerspective }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camDOF !== undefined
      ? { camDOF: fallbackRecipe.cameraOverrides.camDOF }
      : {}),
    ...(fallbackRecipe.cameraOverrides?.camZFocus !== undefined
      ? { camZFocus: fallbackRecipe.cameraOverrides.camZFocus }
      : {}),
    ...(fallbackRecipe.coloringMode ? { coloringMode: fallbackRecipe.coloringMode } : {}),
    toneMapping: { gamma: 2.3, brightness: 5.5, vibrancy: 0.8 },
    gradientStops,
    transparentBackground: false,
  };
}

export function generateBatch(
  count: number,
  options?: Partial<RandomBatchOptions>
): FlamePreset[] {
  const targetCount = Math.max(1, Math.floor(count));
  const threeDBatch = create3DBatchSlots(targetCount, options);
  const twoDCount = Math.max(0, targetCount - threeDBatch.length);
  const pool = shuffleInPlace([...BATCH_2D_ARCHETYPES]);

  const batch: FlamePreset[] = [...threeDBatch];
  for (let i = 0; i < twoDCount; i++) {
    batch.push(generateFlame(pool[i % pool.length], options));
  }
  return shuffleInPlace(batch);
}

export type MutationStrength = 'subtle' | 'medium' | 'wild';

const MUTATION_STRENGTH_MULTIPLIERS: Record<MutationStrength, number> = {
  subtle: 0.04,
  medium: 0.12,
  wild: 0.28,
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) * 0.5;

  if (delta < 1e-6) {
    return [0, 0, l * 100];
  }

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) {
    h = 60 * (((gn - bn) / delta) % 6);
  } else if (max === gn) {
    h = 60 * ((bn - rn) / delta + 2);
  } else {
    h = 60 * ((rn - gn) / delta + 4);
  }

  return [(h + 360) % 360, s * 100, l * 100];
}

function rotateGradientHue(stops: readonly GradientStop[], deltaHueDeg: number): GradientStop[] {
  return cloneGradientStops(stops).map((stop) => {
    const [r, g, b] = parseHexColor(stop.color);
    const [h, s, l] = rgbToHsl(r, g, b);
    return {
      position: stop.position,
      color: hslToHex(h + deltaHueDeg, s, l),
    };
  });
}

function isSymmetryTransform(t: Transform): boolean {
  if (Math.abs(t.c) > 1e-4 || Math.abs(t.f) > 1e-4) {
    return false;
  }
  const det = t.a * t.e - t.b * t.d;
  if (Math.abs(Math.abs(det) - 1) > 2e-3) {
    return false;
  }
  const col1Sq = t.a * t.a + t.d * t.d;
  const col2Sq = t.b * t.b + t.e * t.e;
  const dot = t.a * t.b + t.d * t.e;
  if (
    Math.abs(col1Sq - 1) > 2e-3 ||
    Math.abs(col2Sq - 1) > 2e-3 ||
    Math.abs(dot) > 2e-3
  ) {
    return false;
  }

  for (const [varId, weight] of Object.entries(t.variationWeights)) {
    if (varId !== 'linear' && Math.abs(weight) > 1e-4) {
      return false;
    }
  }
  return Math.abs(t.variationWeights.linear - 1) < 1e-3;
}

function perturbAffine(matrix: AffineMatrix, delta: number): AffineMatrix {
  const linearDelta = delta;
  const translateDelta = delta * 0.5;
  return {
    a: round3(matrix.a + randRange(-linearDelta, linearDelta)),
    b: round3(matrix.b + randRange(-linearDelta, linearDelta)),
    c: round3(matrix.c + randRange(-translateDelta, translateDelta)),
    d: round3(matrix.d + randRange(-linearDelta, linearDelta)),
    e: round3(matrix.e + randRange(-linearDelta, linearDelta)),
    f: round3(matrix.f + randRange(-translateDelta, translateDelta)),
  };
}

function perturbVariationParamGroup<K extends ParameterizedVariationId>(
  variationId: K,
  params: VariationParams[K],
  delta: number
): VariationParams[K] {
  const next = { ...params };
  const specs = VARIATION_PARAM_SPECS[variationId];

  for (const spec of specs) {
    const current = Number(next[spec.key]);
    if (!Number.isFinite(current)) continue;

    if (spec.step >= 1) {
      if (Math.random() < Math.min(0.45, delta * 1.4)) {
        let candidate = Math.round(current + (Math.random() < 0.5 ? -1 : 1));
        if (
          (variationId === 'julian' ||
            variationId === 'juliascope' ||
            variationId === 'julian3d') &&
          spec.key === 'power' &&
          candidate === 0
        ) {
          candidate = current >= 0 ? 1 : -1;
        }
        candidate = Math.max(spec.min, Math.min(spec.max, candidate));
        next[spec.key] = candidate as VariationParams[K][typeof spec.key];
      }
      continue;
    }

    const span = spec.max - spec.min;
    const stepScale = Math.max(0.25, Math.min(1.4, span * 0.16));
    const drifted = current + randRange(-delta, delta) * stepScale;
    const clamped = Math.max(spec.min, Math.min(spec.max, drifted));
    next[spec.key] = round3(clamped) as VariationParams[K][typeof spec.key];
  }

  return next;
}

function perturbTransform(t: Transform, delta: number): Transform {
  const mutated = cloneTransform(t);
  const nextAffine = perturbAffine(mutated, delta);
  mutated.a = nextAffine.a;
  mutated.b = nextAffine.b;
  mutated.c = nextAffine.c;
  mutated.d = nextAffine.d;
  mutated.e = nextAffine.e;
  mutated.f = nextAffine.f;

  if (mutated.postTransformEnabled && mutated.postTransform) {
    mutated.postTransform = perturbAffine(mutated.postTransform, delta * 0.5);
  }

  const nextParams = cloneVariationParams(mutated.variationParams);
  const weightDelta = delta * 0.5;

  for (const varId of Object.keys(mutated.variationWeights) as VariationId[]) {
    const w = mutated.variationWeights[varId];
    if (!Number.isFinite(w) || Math.abs(w) < 1e-6) continue;

    const nudged = w + randRange(-weightDelta, weightDelta);
    if (w > 0) {
      const minW = Math.min(w * 0.35, 0.02);
      const maxW = Math.max(2.5, w * 1.6);
      mutated.variationWeights[varId] = round3(Math.max(minW, Math.min(maxW, nudged)));
    } else {
      const maxW = Math.max(w * 0.35, -0.02);
      const minW = Math.min(-2.5, w * 1.6);
      mutated.variationWeights[varId] = round3(Math.max(minW, Math.min(maxW, nudged)));
    }

    if (isParameterizedVariation(varId)) {
      switch (varId) {
        case 'julian':
          nextParams.julian = perturbVariationParamGroup('julian', nextParams.julian, delta);
          break;
        case 'juliascope':
          nextParams.juliascope = perturbVariationParamGroup(
            'juliascope',
            nextParams.juliascope,
            delta
          );
          break;
        case 'curl':
          nextParams.curl = perturbVariationParamGroup('curl', nextParams.curl, delta);
          break;
        case 'curl3d':
          nextParams.curl3d = perturbVariationParamGroup('curl3d', nextParams.curl3d, delta);
          break;
        case 'waves2':
          nextParams.waves2 = perturbVariationParamGroup('waves2', nextParams.waves2, delta);
          break;
        case 'ngon':
          nextParams.ngon = perturbVariationParamGroup('ngon', nextParams.ngon, delta);
          break;
        case 'mobius':
          nextParams.mobius = perturbVariationParamGroup('mobius', nextParams.mobius, delta);
          break;
        case 'splits':
          nextParams.splits = perturbVariationParamGroup('splits', nextParams.splits, delta);
          break;
        case 'pie':
          nextParams.pie = perturbVariationParamGroup('pie', nextParams.pie, delta);
          break;
        case 'rectangles':
          nextParams.rectangles = perturbVariationParamGroup(
            'rectangles',
            nextParams.rectangles,
            delta
          );
          break;
        case 'fan2':
          nextParams.fan2 = perturbVariationParamGroup('fan2', nextParams.fan2, delta);
          break;
        case 'rings2':
          nextParams.rings2 = perturbVariationParamGroup('rings2', nextParams.rings2, delta);
          break;
        case 'perspective':
          nextParams.perspective = perturbVariationParamGroup(
            'perspective',
            nextParams.perspective,
            delta
          );
          break;
        case 'bwraps':
          nextParams.bwraps = perturbVariationParamGroup('bwraps', nextParams.bwraps, delta);
          break;
        case 'hypertile1':
          nextParams.hypertile1 = perturbVariationParamGroup(
            'hypertile1',
            nextParams.hypertile1,
            delta
          );
          break;
        case 'hypertile2':
          nextParams.hypertile2 = perturbVariationParamGroup(
            'hypertile2',
            nextParams.hypertile2,
            delta
          );
          break;
        case 'crop':
          nextParams.crop = perturbVariationParamGroup('crop', nextParams.crop, delta);
          break;
        case 'lazysusan':
          nextParams.lazysusan = perturbVariationParamGroup(
            'lazysusan',
            nextParams.lazysusan,
            delta
          );
          break;
        case 'wedge':
          nextParams.wedge = perturbVariationParamGroup('wedge', nextParams.wedge, delta);
          break;
        case 'wedge_julia':
          nextParams.wedge_julia = perturbVariationParamGroup(
            'wedge_julia',
            nextParams.wedge_julia,
            delta
          );
          break;
        case 'whorl':
          nextParams.whorl = perturbVariationParamGroup('whorl', nextParams.whorl, delta);
          break;
        case 'auger':
          nextParams.auger = perturbVariationParamGroup('auger', nextParams.auger, delta);
          break;
        case 'flower':
          nextParams.flower = perturbVariationParamGroup('flower', nextParams.flower, delta);
          break;
        case 'escher':
          nextParams.escher = perturbVariationParamGroup('escher', nextParams.escher, delta);
          break;
        case 'flux':
          nextParams.flux = perturbVariationParamGroup('flux', nextParams.flux, delta);
          break;
        case 'torus3d':
          nextParams.torus3d = perturbVariationParamGroup('torus3d', nextParams.torus3d, delta);
          break;
        case 'julian3d':
          nextParams.julian3d = perturbVariationParamGroup('julian3d', nextParams.julian3d, delta);
          break;
        case 'waves2_3d':
          nextParams.waves2_3d = perturbVariationParamGroup(
            'waves2_3d',
            nextParams.waves2_3d,
            delta
          );
          break;
        case 'splits3d':
          nextParams.splits3d = perturbVariationParamGroup('splits3d', nextParams.splits3d, delta);
          break;
      }
    }
  }

  mutated.variationParams = nextParams;
  return mutated;
}

function clampRange(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function nudge3DVariationWeights(
  transforms: Transform[],
  nonSymmetryIndices: readonly number[],
  effDelta: number
): void {
  if (nonSymmetryIndices.length === 0) return;

  for (const idx of nonSymmetryIndices) {
    const tx = transforms[idx];
    for (const varId of MUTATABLE_3D_VARIATIONS) {
      const current = tx.variationWeights[varId];
      if (Math.abs(current) > 1e-6) {
        const nudged = current + randRange(-effDelta * 0.45, effDelta * 0.45);
        tx.variationWeights[varId] =
          varId === 'post_rotate_x' || varId === 'post_rotate_y'
            ? round3(clampRange(nudged, -1, 1))
            : round3(Math.max(0.02, Math.min(2.0, nudged)));
      }
    }
  }

  if (Math.random() < Math.min(0.6, 0.25 + effDelta)) {
    const target = transforms[pickOne(nonSymmetryIndices)];
    const candidateVar = pickOne(MUTATABLE_3D_VARIATIONS);
    const existing = target.variationWeights[candidateVar];
    if (Math.abs(existing) < 1e-6) {
      target.variationWeights[candidateVar] = round3(
        candidateVar === 'post_rotate_x' || candidateVar === 'post_rotate_y'
          ? randRange(0.05, 0.2) * (Math.random() < 0.5 ? 1 : -1)
          : randRange(0.06, 0.22)
      );
    }
  }
}

function stripMutationSuffix(name: string): string {
  return name.replace(/\s*·\s*Mut\s+\d+$/i, '').trim() || 'Flame';
}

export function mutateFlame(
  base: FlamePreset,
  strength: MutationStrength,
  count: number
): FlamePreset[] {
  const targetCount = Math.max(1, Math.floor(count));
  const baseStrength = MUTATION_STRENGTH_MULTIPLIERS[strength];
  const uid = uidPrefix(`mut-${strength}`);
  const rootName = stripMutationSuffix(base.name);

  const baseCamPitch = base.camera.camPitch ?? base.camPitch ?? 0;
  const baseCamYaw = base.camera.camYaw ?? base.camYaw ?? 0;
  const baseCamPerspective = base.camera.camPerspective ?? base.camPerspective ?? 0;
  const baseCamDOF = base.camera.camDOF ?? base.camDOF ?? 0;
  const baseCamZFocus = base.camera.camZFocus ?? base.camZFocus ?? 0;
  const is3DFlame = baseCamPitch !== 0 || baseCamPerspective > 0;

  const hueShiftIndices = new Set<number>();
  if (targetCount >= 3) {
    const candidateIndices = Array.from({ length: targetCount }, (_, idx) => idx);
    for (let i = candidateIndices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidateIndices[i];
      candidateIndices[i] = candidateIndices[j];
      candidateIndices[j] = tmp;
    }
    const hueCount = Math.min(2, Math.floor(targetCount / 3));
    for (let k = 0; k < hueCount; k++) {
      hueShiftIndices.add(candidateIndices[k]);
    }
  }

  const results: FlamePreset[] = [];

  for (let i = 0; i < targetCount; i++) {
    const progressiveScale =
      targetCount > 1 ? 0.72 + (i / (targetCount - 1)) * 0.56 : 1.0;
    const candidateDelta = baseStrength * progressiveScale;

    let chosenTransforms: Transform[] | null = null;
    let chosenFinals: Transform[] = base.finalTransforms.map(cloneTransform);
    let chosenCamera: Camera = { ...base.camera };

    const pitchDelta = strength === 'subtle' ? 3 : strength === 'medium' ? 7 : 14;
    const yawDelta = strength === 'subtle' ? 4 : strength === 'medium' ? 10 : 18;
    const perspDelta = strength === 'subtle' ? 0.02 : strength === 'medium' ? 0.05 : 0.09;
    const dofDelta = strength === 'subtle' ? 0.015 : strength === 'medium' ? 0.03 : 0.05;

    const mutated3DCamera = is3DFlame
      ? {
          camPitch: round3(
            clampRange(baseCamPitch + randRange(-pitchDelta, pitchDelta), -85, 85)
          ),
          camYaw: round3(
            clampRange(baseCamYaw + randRange(-yawDelta, yawDelta), -180, 180)
          ),
          camPerspective: round3(
            clampRange(baseCamPerspective + randRange(-perspDelta, perspDelta), 0, 0.85)
          ),
          camDOF: round3(
            clampRange(baseCamDOF + randRange(-dofDelta, dofDelta), 0, 0.5)
          ),
          camZFocus: baseCamZFocus,
        }
      : undefined;

    if (mutated3DCamera) {
      chosenCamera = {
        ...chosenCamera,
        ...mutated3DCamera,
      };
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const attemptScale = attempt >= 3 ? 0.5 : 1.0;
      const effDelta = candidateDelta * attemptScale;

      const mutatedTransforms = base.transforms.map((t) =>
        isSymmetryTransform(t) ? cloneTransform(t) : perturbTransform(t, effDelta)
      );

      const nonSymmetryIndices: number[] = [];
      for (let tIdx = 0; tIdx < mutatedTransforms.length; tIdx++) {
        if (!isSymmetryTransform(base.transforms[tIdx])) {
          nonSymmetryIndices.push(tIdx);
        }
      }

      if (is3DFlame) {
        nudge3DVariationWeights(mutatedTransforms, nonSymmetryIndices, effDelta);
      }

      if (nonSymmetryIndices.length > 0 && !hueShiftIndices.has(i)) {
        const shiftCount = Math.min(nonSymmetryIndices.length, randInt(1, 2));
        for (let s = 0; s < shiftCount; s++) {
          const pickedIdx = pickOne(nonSymmetryIndices);
          const tx = mutatedTransforms[pickedIdx];
          tx.colorIndex = round3(clamp01(tx.colorIndex + randRange(-0.08, 0.08)));
        }
      }

      const mutatedFinals = base.finalTransforms.map((fx) =>
        fx.enabled !== false ? perturbTransform(fx, effDelta * 0.5) : cloneTransform(fx)
      );

      const probedCamera = autoFrameTransforms(
        mutatedTransforms,
        mutatedFinals,
        mutated3DCamera
      );

      if (probedCamera !== null || attempt === 4) {
        chosenTransforms = mutatedTransforms;
        chosenFinals = mutatedFinals;
        if (probedCamera && strength === 'wild') {
          const drift = Math.hypot(
            probedCamera.x - base.camera.x,
            probedCamera.y - base.camera.y
          );
          const zoomRatio = probedCamera.zoom / Math.max(0.05, base.camera.zoom);
          if (drift > 0.65 || zoomRatio < 0.45 || zoomRatio > 2.2) {
            chosenCamera = {
              x: probedCamera.x,
              y: probedCamera.y,
              zoom: probedCamera.zoom,
              rotation: base.camera.rotation,
              ...(mutated3DCamera ?? {}),
            };
          }
        }
        break;
      }
    }

    const gradientStops = hueShiftIndices.has(i)
      ? rotateGradientHue(
          base.gradientStops,
          (Math.random() < 0.5 ? -1 : 1) *
            randRange(
              strength === 'subtle' ? 16 : strength === 'medium' ? 28 : 42,
              strength === 'subtle' ? 32 : strength === 'medium' ? 54 : 85
            )
        )
      : cloneGradientStops(base.gradientStops);

    results.push({
      id: `${uid}-${i + 1}`,
      name: `${rootName} · Mut ${i + 1}`,
      transforms: chosenTransforms ?? base.transforms.map(cloneTransform),
      finalTransforms: chosenFinals,
      camera: chosenCamera,
      ...(mutated3DCamera
        ? {
            camPitch: mutated3DCamera.camPitch,
            camYaw: mutated3DCamera.camYaw,
            camPerspective: mutated3DCamera.camPerspective,
            camDOF: mutated3DCamera.camDOF,
            camZFocus: mutated3DCamera.camZFocus,
          }
        : {}),
      ...(base.coloringMode ? { coloringMode: base.coloringMode } : {}),
      ...(base.colorScale !== undefined ? { colorScale: base.colorScale } : {}),
      ...(base.postProcess ? { postProcess: { ...base.postProcess } } : {}),
      toneMapping: { ...base.toneMapping },
      gradientStops,
      transparentBackground: base.transparentBackground,
    });
  }

  return results;
}
