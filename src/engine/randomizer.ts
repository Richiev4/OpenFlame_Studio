import type {
  Camera,
  FlamePreset,
  Point3D,
  Transform,
  VariationId,
  VariationParams,
} from '../types/flame';
import {
  cloneSolidShadingSettings,
  DEFAULT_SOLID_SHADING_SETTINGS,
  FlameRenderer,
} from './FlameRenderer';
import {
  buildGradientLUT,
  cloneGradientStops,
  generateRandomGradient,
  GRADIENT_PRESETS,
  reverseGradientStops,
} from './gradient';
import { clonePostProcessSettings } from './postProcess';
import {
  cloneVariationParams,
  createDefaultVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  isParameterizedVariation,
  VARIATION_MAP,
  type VariationContext,
} from './variations';

export interface RandomBatchOptions {
  includeFinalTransform: boolean;
  includeRandomVariation: boolean;
  randomizePalette: boolean;
}

export const DEFAULT_RANDOM_BATCH_OPTIONS: RandomBatchOptions = {
  includeFinalTransform: true,
  includeRandomVariation: true,
  randomizePalette: true,
};

type FlameArchetype =
  | 'julian-lace'
  | 'spherical-orbit'
  | 'organic-gnarl'
  | 'spiral-vortex'
  | 'kleinian-lattice'
  | 'glynnia-bloom'
  | 'hyperbolic-tiling'
  | 'wedge-petal'
  | 'classic-ifs';

const ARCHETYPES: readonly FlameArchetype[] = [
  'julian-lace',
  'spherical-orbit',
  'organic-gnarl',
  'spiral-vortex',
  'kleinian-lattice',
  'glynnia-bloom',
  'hyperbolic-tiling',
  'wedge-petal',
  'classic-ifs',
];

const NAME_ADJECTIVES: readonly string[] = [
  'Solar',
  'Astral',
  'Velvet',
  'Prism',
  'Cinder',
  'Nebula',
  'Lumen',
  'Aether',
  'Mirage',
  'Radiant',
  'Obsidian',
  'Chroma',
  'Silk',
  'Ember',
  'Nova',
  'Opal',
];

const ARCHETYPE_NOUNS: Record<FlameArchetype, readonly string[]> = {
  'julian-lace': ['Filigree', 'Lace', 'Bloom', 'Rosette'],
  'spherical-orbit': ['Orbit', 'Halo', 'Lens', 'Ring'],
  'organic-gnarl': ['Gnarl', 'Current', 'Drift', 'Tendril'],
  'spiral-vortex': ['Vortex', 'Spiral', 'Eddy', 'Swirl'],
  'kleinian-lattice': ['Lattice', 'Prism', 'Vault', 'Mosaic'],
  'glynnia-bloom': ['Petal', 'Corona', 'Veil', 'Plume'],
  'hyperbolic-tiling': ['Poincare', 'Tessera', 'Escher', 'Elliptic'],
  'wedge-petal': ['Wedge', 'Whorl', 'Blossom', 'Flux'],
  'classic-ifs': ['Attractor', 'Weave', 'Spire', 'Fold'],
};

const SAFE_CLASSIC_VARIATIONS: readonly VariationId[] = [
  'linear',
  'sinusoidal',
  'spherical',
  'swirl',
  'julia',
  'bubble',
  'eyefish',
  'horseshoe',
  'spiral',
  'diamond',
  'disc',
  'handkerchief',
  'fisheye',
  'polar',
  'loonie',
  'scry',
  'bent',
  'popcorn',
  'elliptic',
  'boarders',
];

const ALL_RANDOM_VARIATIONS: readonly VariationId[] = [
  'sinusoidal',
  'spherical',
  'swirl',
  'julia',
  'bubble',
  'eyefish',
  'horseshoe',
  'spiral',
  'diamond',
  'polar',
  'handkerchief',
  'heart',
  'disc',
  'hyperbolic',
  'ex',
  'fisheye',
  'exponential',
  'cosine',
  'cross',
  'tangent',
  'blur',
  'gaussian',
  'glynnia',
  'loonie',
  'scry',
  'bent',
  'square',
  'blade',
  'rays',
  'twintrian',
  'popcorn',
  'julian',
  'juliascope',
  'curl',
  'waves2',
  'ngon',
  'mobius',
  'splits',
  'pie',
  'rectangles',
  'fan2',
  'rings2',
  'perspective',
  'bwraps',
  'hypertile1',
  'hypertile2',
  'elliptic',
  'crop',
  'lazysusan',
  'boarders',
  'wedge',
  'wedge_julia',
  'whorl',
  'auger',
  'flower',
  'escher',
  'secant',
  'arch',
  'flux',
];

const FINAL_TRANSFORM_VARIATIONS: readonly VariationId[] = [
  'sinusoidal',
  'spherical',
  'swirl',
  'julia',
  'bubble',
  'eyefish',
  'horseshoe',
  'spiral',
  'diamond',
  'polar',
  'handkerchief',
  'heart',
  'disc',
  'hyperbolic',
  'ex',
  'fisheye',
  'exponential',
  'glynnia',
  'loonie',
  'scry',
  'bent',
  'popcorn',
  'julian',
  'juliascope',
  'curl',
  'waves2',
  'ngon',
  'mobius',
  'splits',
  'pie',
  'rectangles',
  'fan2',
  'rings2',
  'perspective',
  'bwraps',
  'hypertile1',
  'hypertile2',
  'elliptic',
  'crop',
  'lazysusan',
  'boarders',
  'wedge',
  'wedge_julia',
  'whorl',
  'auger',
  'flower',
  'escher',
  'flux',
];

const FINAL_TRANSFORM_3D_VARIATIONS: readonly VariationId[] = [
  'hemisphere',
  'spherical3d',
  'curl3d',
  'bubble3d',
  'torus3d',
  'julian3d',
  'juliascope3d',
  'julia3dz',
  'waves2_3d',
  'splits3d',
  'zcone',
  'zblur',
  'swirl',
  'curl',
  'escher',
  'whorl',
  'elliptic',
  'spherical',
  'eyefish',
  'bubble',
  'julian',
  'juliascope',
  'bwraps',
  'flux',
];

const GENTLE_BLEND_VARIATIONS: ReadonlySet<VariationId> = new Set([
  'blur',
  'gaussian',
  'tangent',
  'cosine',
  'cross',
  'hyperbolic',
  'rays',
  'twintrian',
  'square',
  'blade',
  'secant',
  'arch',
  'crop',
  'zblur',
  'zcone',
]);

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
  return Math.round(value * 1000) / 1000;
}

function createRandomAffine(
  minScale: number,
  maxScale: number,
  maxOffset: number,
  allowMirror = true
) {
  const angle = randRange(0, Math.PI * 2);
  const scaleX = randRange(minScale, maxScale);
  const scaleY = randRange(minScale, maxScale) * (allowMirror && Math.random() < 0.28 ? -1 : 1);
  const shear = randRange(-0.18, 0.18);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return {
    a: round3(cos * scaleX),
    b: round3(-sin * scaleY + cos * shear),
    c: round3(randRange(-maxOffset, maxOffset)),
    d: round3(sin * scaleX),
    e: round3(cos * scaleY + sin * shear),
    f: round3(randRange(-maxOffset, maxOffset)),
  };
}

function pickHyperbolicPair(): { p: number; q: number } {
  const p = randInt(3, 5);
  const minQ = p === 3 ? 7 : 5;
  const q = randInt(minQ, 8);
  return { p, q };
}

export function createRandomVariationParams(): VariationParams {
  const power = pickOne([2, 3, 4, 5, 6, -3, -4, -5]);
  const dist = round3(randRange(0.7, 1.35) * (Math.random() < 0.25 ? -1 : 1));
  const wedgeJuliaPower = pickOne([3, 4, 5, 6, -3, -4]);
  const hyper1 = pickHyperbolicPair();
  const hyper2 = pickHyperbolicPair();
  const cropSpanX = round3(randRange(0.65, 1.35));
  const cropSpanY = round3(randRange(0.65, 1.35));

  return createDefaultVariationParams({
    julian: { power, dist },
    juliascope: { power, dist },
    curl: {
      c1: round3(randRange(-0.55, 0.55)),
      c2: round3(randRange(-0.24, 0.24)),
    },
    curl3d: {
      c1: round3(randRange(-0.32, 0.32)),
      c2: round3(randRange(-0.22, 0.22)),
      c3: round3(randRange(-0.22, 0.22)),
    },
    waves2: {
      freqx: round3(randRange(1.5, 4.2)),
      freqy: round3(randRange(1.5, 4.2)),
      scalex: round3(randRange(0.08, 0.25)),
      scaley: round3(randRange(0.08, 0.25)),
    },
    ngon: {
      power: round3(randRange(1.5, 2.8)),
      sides: randInt(3, 8),
      corners: round3(randRange(0.6, 1.5)),
      circle: round3(randRange(0.6, 1.3)),
    },
    mobius: {
      re_a: round3(randRange(0.65, 1.15) * (Math.random() < 0.25 ? -1 : 1)),
      im_a: round3(randRange(-0.4, 0.4)),
      re_b: round3(randRange(-0.45, 0.45)),
      im_b: round3(randRange(-0.35, 0.35)),
      re_c: round3(randRange(-0.38, 0.38)),
      im_c: round3(randRange(-0.32, 0.32)),
      re_d: round3(randRange(0.65, 1.15)),
      im_d: round3(randRange(-0.3, 0.3)),
    },
    splits: {
      x: round3(randRange(-0.6, 0.6)),
      y: round3(randRange(-0.6, 0.6)),
    },
    pie: {
      slices: randInt(3, 10),
      rotation: round3(randRange(-Math.PI, Math.PI)),
      thickness: round3(randRange(0.2, 0.85)),
    },
    rectangles: {
      x: round3(randRange(0.12, 0.65)),
      y: round3(randRange(0.12, 0.65)),
    },
    fan2: {
      x: round3(randRange(0.15, 0.85)),
      y: round3(randRange(-1.2, 1.2)),
    },
    rings2: {
      val: round3(randRange(0.18, 0.75)),
    },
    perspective: {
      angle: round3(randRange(-0.55, 0.55)),
      dist: round3(randRange(1.1, 2.6)),
    },
    bwraps: {
      cellsize: round3(randRange(0.5, 1.4)),
      space: round3(randRange(-0.35, 0.45)),
      gain: round3(randRange(1.2, 3.0)),
    },
    hypertile1: hyper1,
    hypertile2: hyper2,
    crop: {
      left: -cropSpanX,
      top: -cropSpanY,
      right: cropSpanX,
      bottom: cropSpanY,
      scatter_area: round3(randRange(0.0, 0.16)),
      zero: 0,
    },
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
    torus3d: {
      majorRadius: round3(randRange(0.85, 1.5)),
      minorRadius: round3(randRange(0.28, 0.58)),
    },
    julian3d: {
      power: pickOne([3, 4, 5, 6, -3, -4]),
      dist: round3(randRange(0.85, 1.3)),
      zpower: round3(randRange(0.7, 1.4)),
    },
    juliascope3d: {
      power: pickOne([3, 4, 5, 6, -3, -4]),
      dist: round3(randRange(0.85, 1.3)),
      zpower: round3(randRange(0.7, 1.4)),
    },
    julia3dz: {
      power: pickOne([2, 3, 4, 5, -2, -3]),
    },
    mandelbulb: {
      power: randInt(4, 8),
      iterations: randInt(1, 2),
    },
    menger_sponge: {
      scale: round3(randRange(0.85, 1.15)),
    },
    sierpinski3d: {
      scale: round3(randRange(0.85, 1.15)),
    },
    supershape3d: {
      m: randInt(4, 9),
      n1: round3(randRange(0.4, 1.6)),
      n2: round3(randRange(1.0, 2.4)),
      n3: round3(randRange(1.0, 2.4)),
      radius: round3(randRange(0.75, 1.2)),
    },
    helix3d: {
      radius: round3(randRange(0.55, 1.1)),
      turns: round3(randRange(1.5, 4.0)),
      pitch: round3(randRange(0.4, 1.05)),
    },
    mobius_strip: {
      radius: round3(randRange(0.8, 1.25)),
      width: round3(randRange(0.3, 0.6)),
      twist: randInt(1, 3),
    },
    primitives3d: {
      shape: randInt(0, 3),
      size: round3(randRange(0.45, 0.9)),
      hollow: round3(randRange(0.65, 0.95)),
    },
    waves2_3d: {
      freqx: round3(randRange(1.8, 3.8)),
      freqy: round3(randRange(1.8, 3.8)),
      freqz: round3(randRange(1.8, 3.8)),
      scalex: round3(randRange(0.12, 0.3)),
      scaley: round3(randRange(0.12, 0.3)),
      scalez: round3(randRange(0.12, 0.3)),
    },
    splits3d: {
      x: round3(randRange(-0.42, 0.42)),
      y: round3(randRange(-0.42, 0.42)),
      z: round3(randRange(-0.42, 0.42)),
    },
  });
}

function buildWeights(entries: Partial<Record<VariationId, number>>) {
  const weights = createZeroVariationWeights();
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      weights[key as VariationId] = round3(value);
    }
  }
  return weights;
}

export function createRandomFinalTransform(
  uid: string,
  fxIndex = 1,
  is3D = false
): Transform {
  const variation = pickOne(
    is3D ? FINAL_TRANSFORM_3D_VARIATIONS : FINAL_TRANSFORM_VARIATIONS
  );
  const primaryWeight = round3(
    GENTLE_BLEND_VARIATIONS.has(variation) ? randRange(0.28, 0.55) : randRange(0.62, 1.02)
  );
  const linearBlend =
    GENTLE_BLEND_VARIATIONS.has(variation) || Math.random() < 0.45
      ? round3(randRange(0.1, 0.32))
      : 0;

  const weightEntries: Partial<Record<VariationId, number>> = {
    [variation]: primaryWeight,
  };
  if (linearBlend > 0) {
    weightEntries.linear = linearBlend;
  }
  if (is3D && Math.random() < 0.45) {
    weightEntries[Math.random() < 0.5 ? 'post_rotate_x' : 'post_rotate_y'] = round3(
      randRange(0.06, 0.2) * (Math.random() < 0.5 ? 1 : -1)
    );
  }

  return {
    id: `${uid}-fx-${fxIndex}`,
    name: `FX ${fxIndex}`,
    ...createRandomAffine(0.72, 1.08, 0.22, true),
    weight: 1.0,
    colorIndex: round3(randRange(0.2, 0.8)),
    variationWeights: buildWeights(weightEntries),
    variationParams: createRandomVariationParams(),
    postTransform: createRandomAffine(0.76, 1.06, 0.16, true),
    postTransformEnabled: !is3D || Math.random() < 0.5,
    enabled: true,
  };
}

export function injectRandomVariation(transforms: readonly Transform[]): Transform[] {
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

  const extraVar = pickOne(ALL_RANDOM_VARIATIONS);
  const blendWeight = GENTLE_BLEND_VARIATIONS.has(extraVar)
    ? round3(randRange(0.08, 0.2))
    : round3(randRange(0.18, 0.45));
  const randomParams = createRandomVariationParams();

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

function createArchetypeTransforms(
  archetype: FlameArchetype,
  uid: string,
  includeRandomVariation = true
): Transform[] {
  const transforms: Transform[] = [];
  const count = archetype === 'classic-ifs' || archetype === 'spherical-orbit' ? randInt(3, 4) : 3;

  const sharedJulianPower = pickOne([2, 3, 4, 5, 6, 7, -3, -4, -5]);
  const sharedNgonSides = randInt(3, 8);
  const guaranteedPostIndex = randInt(0, count - 1);
  const guaranteedRandomVarIndex = includeRandomVariation ? randInt(0, count - 1) : -1;

  for (let i = 0; i < count; i++) {
    const colorIndex = round3(
      Math.max(0.04, Math.min(0.96, (i + 0.5) / count + randRange(-0.1, 0.1)))
    );
    const id = `${uid}-t${i + 1}`;
    const name = `Transform ${i + 1}`;
    let affine = createRandomAffine(0.45, 0.85, 0.55);
    let weight = round3(randRange(0.35, 1.35));
    let variationWeights = buildWeights({ linear: 1 });
    let variationParams: VariationParams = createRandomVariationParams();
    let postTransformEnabled = false;
    let postTransform = createIdentityAffine();

    switch (archetype) {
      case 'julian-lace': {
        const useScope = Math.random() < 0.35;
        const primaryKey: VariationId = useScope ? 'juliascope' : 'julian';
        const dist = round3(randRange(0.7, 1.35) * (Math.random() < 0.25 ? -1 : 1));
        variationParams = {
          ...variationParams,
          julian: { power: sharedJulianPower, dist },
          juliascope: { power: sharedJulianPower, dist },
        };
        if (i === 0) {
          affine = createRandomAffine(0.68, 0.94, 0.35, false);
          weight = round3(randRange(1.1, 1.8));
          variationWeights = buildWeights({
            [primaryKey]: round3(randRange(0.75, 1.15)),
            linear: Math.random() < 0.3 ? round3(randRange(0.05, 0.18)) : 0,
          });
        } else if (i === 1) {
          affine = createRandomAffine(0.42, 0.72, 0.55);
          weight = round3(randRange(0.55, 1.0));
          const companion = pickOne<VariationId>(['glynnia', 'bubble', 'spherical', 'eyefish']);
          variationWeights = buildWeights({
            [companion]: round3(randRange(0.55, 0.95)),
            [primaryKey]: round3(randRange(0.15, 0.45)),
          });
        } else {
          affine = createRandomAffine(0.35, 0.65, 0.5);
          weight = round3(randRange(0.2, 0.55));
          variationWeights = buildWeights({
            [primaryKey]: round3(randRange(0.4, 0.85)),
            blur: Math.random() < 0.5 ? round3(randRange(0.06, 0.16)) : 0,
          });
        }
        break;
      }

      case 'spherical-orbit': {
        affine = createRandomAffine(0.48, 0.82, 0.48);
        weight = round3(randRange(0.35, 1.1));
        const accent = pickOne<VariationId>(['swirl', 'sinusoidal', 'eyefish', 'bubble', 'disc']);
        variationWeights = buildWeights({
          spherical: round3(randRange(0.45, 0.9)),
          linear: round3(randRange(0.08, 0.32)),
          [accent]: round3(randRange(0.08, 0.35)),
        });
        break;
      }

      case 'organic-gnarl': {
        const freqx = round3(randRange(1.6, 4.4));
        const freqy = round3(randRange(1.6, 4.4));
        const scalex = round3(randRange(0.08, 0.24));
        const scaley = round3(randRange(0.08, 0.24));
        const c1 = round3(randRange(-0.55, 0.55));
        const c2 = round3(randRange(-0.22, 0.22));
        variationParams = {
          ...variationParams,
          waves2: { freqx, freqy, scalex, scaley },
          curl: { c1, c2 },
        };
        if (i === 0) {
          affine = createRandomAffine(0.84, 0.95, 0.12, false);
          weight = round3(randRange(1.3, 2.0));
          variationWeights = buildWeights({
            waves2: round3(randRange(0.85, 1.05)),
          });
        } else {
          affine = createRandomAffine(0.5, 0.78, 0.42);
          weight = round3(randRange(0.3, 0.7));
          variationWeights = buildWeights({
            curl: round3(randRange(0.5, 0.9)),
            waves2: round3(randRange(0.15, 0.45)),
          });
        }
        break;
      }

      case 'spiral-vortex': {
        affine = createRandomAffine(0.46, 0.82, 0.42);
        weight = round3(randRange(0.35, 1.0));
        const v1 = pickOne<VariationId>(['spiral', 'swirl', 'eyefish', 'horseshoe', 'heart']);
        const v2 = pickOne<VariationId>(['eyefish', 'bubble', 'fisheye', 'disc', 'linear']);
        variationWeights = buildWeights({
          [v1]: round3(randRange(0.45, 0.85)),
          [v2]: round3(randRange(0.2, 0.55)),
        });
        if (i === 0 && Math.random() < 0.6) {
          postTransformEnabled = true;
          postTransform = createRandomAffine(0.75, 0.96, 0.14, false);
        }
        break;
      }

      case 'kleinian-lattice': {
        affine = createRandomAffine(0.58, 0.88, 0.34, false);
        weight = round3(randRange(0.45, 1.0));
        variationParams = {
          ...variationParams,
          mobius: {
            re_a: round3(randRange(0.65, 1.15) * (Math.random() < 0.3 ? -1 : 1)),
            im_a: round3(randRange(-0.45, 0.45)),
            re_b: round3(randRange(-0.55, 0.55)),
            im_b: round3(randRange(-0.35, 0.35)),
            re_c: round3(randRange(-0.42, 0.42)),
            im_c: round3(randRange(-0.35, 0.35)),
            re_d: round3(randRange(0.65, 1.15)),
            im_d: round3(randRange(-0.3, 0.3)),
          },
          ngon: {
            power: round3(randRange(1.5, 2.8)),
            sides: sharedNgonSides,
            corners: round3(randRange(0.6, 1.6)),
            circle: round3(randRange(0.6, 1.3)),
          },
        };
        if (i < 2) {
          variationWeights = buildWeights({
            mobius: round3(randRange(0.7, 1.0)),
            spherical: Math.random() < 0.45 ? round3(randRange(0.12, 0.32)) : 0,
          });
        } else {
          variationWeights = buildWeights({
            ngon: round3(randRange(0.55, 0.88)),
            spherical: round3(randRange(0.1, 0.3)),
          });
        }
        break;
      }

      case 'glynnia-bloom': {
        affine = createRandomAffine(0.45, 0.86, 0.44);
        weight = round3(randRange(0.35, 1.2));
        if (i === 0) {
          variationWeights = buildWeights({
            glynnia: round3(randRange(0.75, 1.05)),
            linear: round3(randRange(0.0, 0.15)),
          });
        } else {
          const v = pickOne<VariationId>(['julia', 'bubble', 'eyefish', 'spherical', 'swirl']);
          variationWeights = buildWeights({
            [v]: round3(randRange(0.55, 0.92)),
            glynnia: round3(randRange(0.12, 0.38)),
          });
        }
        if (i === 1 && Math.random() < 0.45) {
          postTransformEnabled = true;
          postTransform = createRandomAffine(0.72, 0.95, 0.16, false);
        }
        break;
      }

      case 'hyperbolic-tiling': {
        affine = createRandomAffine(0.55, 0.88, 0.32, false);
        weight = round3(randRange(0.45, 1.25));
        const hyperKey = pickOne<VariationId>(['hypertile1', 'hypertile2', 'elliptic', 'escher']);
        const accentKey = pickOne<VariationId>([
          'boarders',
          'splits',
          'bwraps',
          'mobius',
          'spherical',
        ]);
        if (i === 0) {
          variationWeights = buildWeights({
            [hyperKey]: round3(randRange(0.75, 1.05)),
            linear: Math.random() < 0.35 ? round3(randRange(0.06, 0.16)) : 0,
          });
        } else {
          variationWeights = buildWeights({
            [accentKey]: round3(randRange(0.52, 0.9)),
            [hyperKey]: round3(randRange(0.14, 0.4)),
          });
        }
        break;
      }

      case 'wedge-petal': {
        affine = createRandomAffine(0.48, 0.84, 0.42);
        weight = round3(randRange(0.4, 1.3));
        const primaryKey = pickOne<VariationId>([
          'wedge',
          'wedge_julia',
          'flower',
          'whorl',
          'auger',
          'lazysusan',
          'flux',
        ]);
        const companionKey = pickOne<VariationId>([
          'curl',
          'elliptic',
          'eyefish',
          'swirl',
          'bubble',
          'escher',
        ]);
        if (i === 0) {
          variationWeights = buildWeights({
            [primaryKey]: round3(randRange(0.72, 1.04)),
            linear: Math.random() < 0.3 ? round3(randRange(0.06, 0.18)) : 0,
          });
        } else {
          variationWeights = buildWeights({
            [companionKey]: round3(randRange(0.48, 0.86)),
            [primaryKey]: round3(randRange(0.16, 0.42)),
          });
        }
        break;
      }

      case 'classic-ifs': {
        affine = createRandomAffine(0.42, 0.78, 0.58);
        weight = round3(randRange(0.3, 1.1));
        const primary = pickOne(SAFE_CLASSIC_VARIATIONS);
        const secondary = pickOne(SAFE_CLASSIC_VARIATIONS);
        const w1 = round3(randRange(0.55, 0.95));
        const w2 = round3(randRange(0.15, 0.5));
        variationWeights =
          primary === secondary
            ? buildWeights({ [primary]: round3(Math.min(1.2, w1 + 0.15)) })
            : buildWeights({ [primary]: w1, [secondary]: w2 });
        break;
      }
    }

    if (i === guaranteedPostIndex || (!postTransformEnabled && Math.random() < 0.35)) {
      postTransformEnabled = true;
      postTransform = createRandomAffine(0.72, 0.98, 0.18, true);
    }

    if (i === guaranteedRandomVarIndex) {
      const extraVar = pickOne(ALL_RANDOM_VARIATIONS);
      const blendWeight = GENTLE_BLEND_VARIATIONS.has(extraVar)
        ? round3(randRange(0.08, 0.2))
        : round3(randRange(0.18, 0.45));
      variationWeights[extraVar] = round3(Math.max(variationWeights[extraVar], blendWeight));
    }

    transforms.push({
      id,
      name,
      ...affine,
      weight,
      colorIndex,
      variationWeights,
      variationParams,
      postTransform,
      postTransformEnabled,
    });
  }

  return transforms;
}

function compileProbeTransform(t: Transform, cumulativeWeight: number) {
  const activeVariations = Object.entries(t.variationWeights)
    .filter(([, w]) => w !== 0 && Number.isFinite(w))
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
  };
}

function autoFrameTransforms(
  transforms: readonly Transform[],
  finalTransforms: readonly Transform[] = []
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
  const nextRand = () => {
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
      Math.abs(nx) > 500 ||
      Math.abs(ny) > 500 ||
      Math.abs(nz) > 500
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
            Math.abs(fx) > 500 ||
            Math.abs(fy) > 500 ||
            Math.abs(fz) > 500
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

      xs.push(plotX);
      ys.push(plotY);
    }
  }

  if (xs.length < 550) {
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

  if (Math.max(spanX, spanY) < 0.12 || Math.max(iqrX, iqrY) < 0.04) {
    return null;
  }

  const centerX = (xs[p04] + xs[p96]) * 0.5;
  const centerY = (ys[p04] + ys[p96]) * 0.5;
  const halfSpan = Math.max(spanX, spanY) * 0.5;
  const zoom = Math.max(0.14, Math.min(2.8, 0.86 / Math.max(halfSpan, 0.14)));

  return {
    x: round3(centerX),
    y: round3(centerY),
    zoom: round3(zoom),
    rotation: 0,
  };
}

function pickRandomGradientStops(randomizePalette = true) {
  if (randomizePalette) {
    return generateRandomGradient();
  }
  const preset = cloneGradientStops(pickOne(GRADIENT_PRESETS).stops);
  return Math.random() < 0.35 ? reverseGradientStops(preset) : preset;
}

export function generateRandomFlame(
  seedIndex = 0,
  options?: Partial<RandomBatchOptions>
): FlamePreset {
  const includeFinalTransform =
    options?.includeFinalTransform ?? DEFAULT_RANDOM_BATCH_OPTIONS.includeFinalTransform;
  const includeRandomVariation =
    options?.includeRandomVariation ?? DEFAULT_RANDOM_BATCH_OPTIONS.includeRandomVariation;
  const randomizePalette =
    options?.randomizePalette ?? DEFAULT_RANDOM_BATCH_OPTIONS.randomizePalette;

  const uid = `rnd-${Date.now().toString(36)}-${seedIndex}-${Math.random().toString(36).slice(2, 6)}`;

  for (let attempt = 0; attempt < 14; attempt++) {
    const archetype =
      attempt === 0
        ? ARCHETYPES[(seedIndex + randInt(0, ARCHETYPES.length - 1)) % ARCHETYPES.length]
        : pickOne(ARCHETYPES);

    const transforms = createArchetypeTransforms(
      archetype,
      `${uid}-${attempt}`,
      includeRandomVariation
    );
    const finalTransforms = includeFinalTransform
      ? [createRandomFinalTransform(`${uid}-${attempt}`)]
      : [];
    const camera = autoFrameTransforms(transforms, finalTransforms);
    if (!camera) continue;

    const adjective = pickOne(NAME_ADJECTIVES);
    const noun = pickOne(ARCHETYPE_NOUNS[archetype]);

    return {
      id: uid,
      name: `${adjective} ${noun}`,
      transforms,
      finalTransforms,
      camera,
      toneMapping: {
        gamma: round3(randRange(2.15, 2.55)),
        brightness: round3(randRange(4.8, 6.6)),
        vibrancy: round3(randRange(0.72, 0.86)),
      },
      gradientStops: pickRandomGradientStops(randomizePalette),
      transparentBackground: false,
    };
  }

  const fallbackTransforms = createArchetypeTransforms(
    'spherical-orbit',
    `${uid}-fb`,
    includeRandomVariation
  );
  const fallbackFinals = includeFinalTransform
    ? [createRandomFinalTransform(`${uid}-fb`)]
    : [];
  return {
    id: uid,
    name: `${pickOne(NAME_ADJECTIVES)} Orbit`,
    transforms: fallbackTransforms,
    finalTransforms: fallbackFinals,
    camera: { x: 0, y: 0, zoom: 0.52, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.5, vibrancy: 0.78 },
    gradientStops: pickRandomGradientStops(randomizePalette),
    transparentBackground: false,
  };
}

export function renderFlamePreview(
  preset: FlamePreset,
  renderer: FlameRenderer,
  canvas: HTMLCanvasElement,
  samples = 115_000
): string {
  const effectiveCamera: Camera = {
    ...preset.camera,
    camPitch: preset.camera.camPitch ?? preset.camPitch ?? 0,
    camYaw: preset.camera.camYaw ?? preset.camYaw ?? 0,
    camBank: preset.camera.camBank ?? preset.camBank ?? 0,
    camZ: preset.camera.camZ ?? preset.camZ ?? 0,
    camPerspective: preset.camera.camPerspective ?? preset.camPerspective ?? 0,
    camDOF: preset.camera.camDOF ?? preset.camDOF ?? 0,
    camZFocus: preset.camera.camZFocus ?? preset.camZFocus ?? 0,
    camDOFShape: preset.camera.camDOFShape ?? preset.camDOFShape ?? 'circle',
    camDOFSides: preset.camera.camDOFSides ?? preset.camDOFSides ?? 6,
    camDOFExponent: preset.camera.camDOFExponent ?? preset.camDOFExponent ?? 2,
  };
  renderer.setTransforms(preset.transforms);
  renderer.setFinalTransforms(preset.finalTransforms);
  renderer.setCamera(effectiveCamera);
  renderer.setColoringMode(preset.coloringMode ?? 'ifs');
  renderer.setColorScale(preset.colorScale ?? 1);
  renderer.setGradientLUT(buildGradientLUT(preset.gradientStops));
  renderer.setToneMapping(preset.toneMapping);
  renderer.setTransparentBackground(false);
  renderer.setSolidShading(
    preset.shading3D
      ? cloneSolidShadingSettings(preset.shading3D)
      : DEFAULT_SOLID_SHADING_SETTINGS
  );
  renderer.setPostProcess(clonePostProcessSettings(preset.postProcess));
  renderer.accumulatePass(samples);
  renderer.renderToCanvas();
  return canvas.toDataURL('image/png');
}
