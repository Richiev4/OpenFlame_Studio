import type { FlamePreset, SubFlameConfig, Transform } from '../types/flame';
import { cloneGradientStops, GRADIENT_PRESETS } from './gradient';
import {
  cloneVariationParams,
  createDefaultVariationParams,
  createDefaultVariationWeights,
  createIdentityAffine,
  createZeroVariationWeights,
} from './variations';

export const TRANSFORM_OVERLAY_COLORS: readonly string[] = [
  '#f43f5e',
  '#f59e0b',
  '#10b981',
  '#38bdf8',
  '#a855f7',
  '#fb7185',
  '#2dd4bf',
  '#eab308',
];

export function getTransformOverlayColor(index: number): string {
  return TRANSFORM_OVERLAY_COLORS[index % TRANSFORM_OVERLAY_COLORS.length];
}

export const FLAME_PRESETS: readonly FlamePreset[] = [
  {
    id: 'sierpinski-gasket',
    name: 'Sierpinski Gasket',
    camera: { x: 0, y: 0.12, zoom: 0.72, rotation: 0 },
    toneMapping: { gamma: 2.2, brightness: 4.5, vibrancy: 0.8 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[1].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'sg-1',
        name: 'Apex',
        a: 0.5,
        b: 0.0,
        c: 0.0,
        d: 0.0,
        e: 0.5,
        f: 0.5,
        weight: 1.0,
        colorIndex: 0.14,
        variationWeights: createDefaultVariationWeights({ linear: 1 }),
        postTransformEnabled: false,
      },
      {
        id: 'sg-2',
        name: 'Left Base',
        a: 0.5,
        b: 0.0,
        c: -0.5,
        d: 0.0,
        e: 0.5,
        f: -0.366,
        weight: 1.0,
        colorIndex: 0.52,
        variationWeights: createDefaultVariationWeights({ linear: 1 }),
        postTransformEnabled: false,
      },
      {
        id: 'sg-3',
        name: 'Right Base',
        a: 0.5,
        b: 0.0,
        c: 0.5,
        d: 0.0,
        e: 0.5,
        f: -0.366,
        weight: 1.0,
        colorIndex: 0.84,
        variationWeights: createDefaultVariationWeights({ linear: 1 }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'swirling-fern',
    name: 'Swirling Fern',
    camera: { x: 0.25, y: 0.42, zoom: 0.52, rotation: 0 },
    toneMapping: { gamma: 2.4, brightness: 5.5, vibrancy: 0.72 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[3].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'sf-1',
        name: 'Spiral Spine',
        a: 0.82,
        b: 0.09,
        c: 0.0,
        d: -0.09,
        e: 0.82,
        f: 0.34,
        weight: 0.78,
        colorIndex: 0.36,
        variationWeights: createDefaultVariationWeights({
          linear: 0.86,
          sinusoidal: 0.06,
          spherical: 0,
          swirl: 0.12,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'sf-2',
        name: 'Left Frond',
        a: 0.22,
        b: -0.28,
        c: 0.0,
        d: 0.26,
        e: 0.24,
        f: 0.22,
        weight: 0.12,
        colorIndex: 0.16,
        variationWeights: createDefaultVariationWeights({
          linear: 0.72,
          sinusoidal: 0.16,
          spherical: 0,
          swirl: 0.16,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'sf-3',
        name: 'Right Frond',
        a: -0.18,
        b: 0.3,
        c: 0.0,
        d: 0.28,
        e: 0.22,
        f: 0.12,
        weight: 0.12,
        colorIndex: 0.68,
        variationWeights: createDefaultVariationWeights({
          linear: 0.72,
          sinusoidal: 0.16,
          spherical: 0,
          swirl: 0.16,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'sf-4',
        name: 'Root Stem',
        a: 0.04,
        b: 0.0,
        c: 0.0,
        d: 0.0,
        e: 0.22,
        f: -0.52,
        weight: 0.06,
        colorIndex: 0.52,
        variationWeights: createDefaultVariationWeights({
          linear: 0.8,
          sinusoidal: 0.2,
          spherical: 0,
          swirl: 0,
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'spherical-orbit',
    name: 'Spherical Orbit',
    camera: { x: 0, y: 0, zoom: 0.44, rotation: 0 },
    toneMapping: { gamma: 2.5, brightness: 6.2, vibrancy: 0.76 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[0].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'so-1',
        name: 'Orbital Lens',
        a: 0.65,
        b: -0.35,
        c: 0.35,
        d: 0.35,
        e: 0.65,
        f: -0.15,
        weight: 0.55,
        colorIndex: 0.18,
        variationWeights: createDefaultVariationWeights({
          linear: 0.15,
          sinusoidal: 0,
          spherical: 0.85,
          swirl: 0.05,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'so-2',
        name: 'Counter Arc',
        a: 0.58,
        b: 0.42,
        c: -0.38,
        d: -0.42,
        e: 0.58,
        f: 0.22,
        weight: 0.45,
        colorIndex: 0.76,
        variationWeights: createDefaultVariationWeights({
          linear: 0.25,
          sinusoidal: 0.1,
          spherical: 0.65,
          swirl: 0.1,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'so-3',
        name: 'Harmonic Core',
        a: -0.52,
        b: 0.18,
        c: 0.05,
        d: -0.18,
        e: -0.52,
        f: -0.05,
        weight: 0.25,
        colorIndex: 0.48,
        variationWeights: createDefaultVariationWeights({
          linear: 0.3,
          sinusoidal: 0.35,
          spherical: 0.25,
          swirl: 0.15,
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'julian-lace',
    name: 'Julian Lace',
    camera: { x: 0, y: 0, zoom: 0.58, rotation: 0 },
    toneMapping: { gamma: 2.3, brightness: 5.4, vibrancy: 0.78 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[2].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'jl-1',
        name: 'Julian Ring',
        a: 0.78,
        b: -0.32,
        c: 0.28,
        d: 0.32,
        e: 0.78,
        f: -0.18,
        weight: 0.62,
        colorIndex: 0.15,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julia: 0.92,
          bubble: 0.12,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'jl-2',
        name: 'Bubble Core',
        a: 0.56,
        b: 0.42,
        c: -0.34,
        d: -0.42,
        e: 0.56,
        f: 0.24,
        weight: 0.38,
        colorIndex: 0.78,
        variationWeights: createDefaultVariationWeights({
          linear: 0.08,
          julia: 0.45,
          bubble: 0.65,
        }),
        postTransformEnabled: false,
      },
      {
        id: 'jl-3',
        name: 'Lace Bridge',
        a: -0.48,
        b: 0.22,
        c: 0.06,
        d: -0.22,
        e: -0.48,
        f: 0.14,
        weight: 0.24,
        colorIndex: 0.52,
        variationWeights: createDefaultVariationWeights({
          linear: 0.15,
          julia: 0.72,
          bubble: 0.18,
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'cosmic-eye',
    name: 'Cosmic Eye',
    camera: { x: 0, y: 0, zoom: 0.52, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.8, vibrancy: 0.8 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[4].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'ce-1',
        name: 'Iris Spiral',
        a: 0.74,
        b: -0.36,
        c: 0.18,
        d: 0.36,
        e: 0.74,
        f: -0.12,
        weight: 0.55,
        colorIndex: 0.18,
        variationWeights: createDefaultVariationWeights({
          linear: 0.1,
          eyefish: 0.55,
          spiral: 0.48,
        }),
        postTransformEnabled: true,
        postTransform: {
          a: 0.86,
          b: -0.24,
          c: 0.08,
          d: 0.24,
          e: 0.86,
          f: -0.05,
        },
      },
      {
        id: 'ce-2',
        name: 'Pupil Lens',
        a: 0.46,
        b: 0.34,
        c: -0.26,
        d: -0.34,
        e: 0.46,
        f: 0.22,
        weight: 0.42,
        colorIndex: 0.62,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          eyefish: 0.92,
          spiral: 0.16,
        }),
        postTransformEnabled: false,
        postTransform: createIdentityAffine(),
      },
      {
        id: 'ce-3',
        name: 'Corona Halo',
        a: -0.62,
        b: -0.18,
        c: 0.04,
        d: 0.18,
        e: -0.62,
        f: 0.08,
        weight: 0.26,
        colorIndex: 0.86,
        variationWeights: createDefaultVariationWeights({
          linear: 0.18,
          eyefish: 0.35,
          spiral: 0.52,
        }),
        postTransformEnabled: true,
        postTransform: {
          a: 0.92,
          b: 0.15,
          c: -0.06,
          d: -0.15,
          e: 0.92,
          f: 0.04,
        },
      },
    ],
  },
  {
    id: 'julian-filigree',
    name: 'Julian Filigree',
    camera: { x: 0, y: 0, zoom: 0.62, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.8, vibrancy: 0.8 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[5].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'jf-1',
        name: 'Julian Loom',
        a: 0.94,
        b: -0.24,
        c: 0.16,
        d: 0.24,
        e: 0.94,
        f: -0.1,
        weight: 1.5,
        colorIndex: 0.18,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julian: 1.0,
        }),
        variationParams: createDefaultVariationParams({
          julian: { power: 5, dist: 1.0 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'jf-2',
        name: 'Glynnia Lace',
        a: 0.58,
        b: 0.34,
        c: -0.44,
        d: -0.34,
        e: 0.58,
        f: 0.24,
        weight: 0.75,
        colorIndex: 0.62,
        variationWeights: createDefaultVariationWeights({
          linear: 0.08,
          glynnia: 0.88,
        }),
        variationParams: createDefaultVariationParams(),
        postTransformEnabled: false,
      },
      {
        id: 'jf-3',
        name: 'Halo Mist',
        a: 0.44,
        b: -0.22,
        c: 0.38,
        d: 0.22,
        e: 0.44,
        f: 0.22,
        weight: 0.25,
        colorIndex: 0.88,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julian: 0.48,
          blur: 0.12,
        }),
        variationParams: createDefaultVariationParams({
          julian: { power: 5, dist: -1.0 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'organic-gnarl',
    name: 'Organic Gnarl',
    camera: { x: 0, y: 0, zoom: 0.48, rotation: 0 },
    toneMapping: { gamma: 2.4, brightness: 5.6, vibrancy: 0.78 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[1].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'og-1',
        name: 'Gnarl Stream',
        a: 0.93,
        b: -0.14,
        c: 0.04,
        d: 0.14,
        e: 0.93,
        f: -0.02,
        weight: 1.8,
        colorIndex: 0.22,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          waves2: 1.0,
        }),
        variationParams: createDefaultVariationParams({
          waves2: { freqx: 2.8, freqy: 2.6, scalex: 0.14, scaley: 0.14 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'og-2',
        name: 'Curl Vortex',
        a: 0.72,
        b: 0.28,
        c: -0.32,
        d: -0.28,
        e: 0.72,
        f: 0.18,
        weight: 0.55,
        colorIndex: 0.64,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          curl: 0.85,
          waves2: 0.15,
        }),
        variationParams: createDefaultVariationParams({
          curl: { c1: 0.48, c2: 0.12 },
          waves2: { freqx: 2.2, freqy: 2.2, scalex: 0.18, scaley: 0.18 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'og-3',
        name: 'Counter Tendril',
        a: -0.62,
        b: -0.22,
        c: 0.34,
        d: 0.22,
        e: -0.62,
        f: -0.26,
        weight: 0.32,
        colorIndex: 0.88,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          curl: 0.55,
          waves2: 0.45,
        }),
        variationParams: createDefaultVariationParams({
          curl: { c1: -0.35, c2: 0.08 },
          waves2: { freqx: 3.1, freqy: 2.9, scalex: 0.16, scaley: 0.16 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'kleinian-mobius',
    name: 'Kleinian Mobius',
    camera: { x: 0, y: 0, zoom: 0.46, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.5, vibrancy: 0.8 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[0].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'km-1',
        name: 'Mobius Arc A',
        a: 0.86,
        b: -0.18,
        c: 0.18,
        d: 0.18,
        e: 0.86,
        f: -0.12,
        weight: 0.95,
        colorIndex: 0.18,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          mobius: 0.95,
        }),
        variationParams: createDefaultVariationParams({
          mobius: {
            re_a: 0.92,
            im_a: 0.28,
            re_b: 0.42,
            im_b: -0.15,
            re_c: -0.32,
            im_c: 0.18,
            re_d: 0.95,
            im_d: -0.12,
          },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'km-2',
        name: 'Mobius Arc B',
        a: 0.82,
        b: 0.22,
        c: -0.22,
        d: -0.22,
        e: 0.82,
        f: 0.14,
        weight: 0.85,
        colorIndex: 0.56,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          mobius: 0.78,
          spherical: 0.24,
        }),
        variationParams: createDefaultVariationParams({
          mobius: {
            re_a: 0.88,
            im_a: -0.26,
            re_b: -0.44,
            im_b: 0.18,
            re_c: 0.28,
            im_c: -0.22,
            re_d: 0.92,
            im_d: 0.16,
          },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'km-3',
        name: 'Ngon Lattice',
        a: 0.64,
        b: 0.0,
        c: 0.0,
        d: 0.0,
        e: 0.64,
        f: 0.0,
        weight: 0.48,
        colorIndex: 0.86,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          ngon: 0.72,
          spherical: 0.18,
        }),
        variationParams: createDefaultVariationParams({
          ngon: { power: 2.0, sides: 6.0, corners: 1.15, circle: 0.95 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'bubble-grid',
    name: 'Bubble Grid',
    camera: { x: 0, y: 0, zoom: 0.56, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.8, vibrancy: 0.8 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[2].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'bg-1',
        name: 'Julian Lattice',
        a: 0.86,
        b: -0.22,
        c: 0.14,
        d: 0.22,
        e: 0.86,
        f: -0.14,
        weight: 1.35,
        colorIndex: 0.18,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julian: 1.0,
        }),
        variationParams: createDefaultVariationParams({
          julian: { power: 4, dist: 1.0 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'bg-2',
        name: 'BWraps Cells',
        a: 0.72,
        b: 0.18,
        c: -0.28,
        d: -0.18,
        e: 0.72,
        f: 0.24,
        weight: 0.95,
        colorIndex: 0.62,
        variationWeights: createDefaultVariationWeights({
          linear: 0.08,
          bwraps: 0.92,
        }),
        variationParams: createDefaultVariationParams({
          bwraps: { cellsize: 0.85, space: 0.12, gain: 2.2 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'bg-3',
        name: 'Orb Spark',
        a: -0.52,
        b: 0.16,
        c: 0.32,
        d: -0.16,
        e: -0.52,
        f: 0.18,
        weight: 0.38,
        colorIndex: 0.88,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          bwraps: 0.45,
          julian: 0.42,
          blur: 0.04,
        }),
        variationParams: createDefaultVariationParams({
          bwraps: { cellsize: 0.6, space: 0.05, gain: 2.4 },
          julian: { power: 4, dist: -1.0 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'split-horizon',
    name: 'Split Horizon',
    camera: { x: 0, y: 0.06, zoom: 0.46, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.6, vibrancy: 0.78 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[4].stops),
    transparentBackground: false,
    finalTransforms: [
      {
        id: 'sh-fx-1',
        name: 'Perspective Horizon',
        ...createIdentityAffine(),
        weight: 1.0,
        colorIndex: 0.5,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          perspective: 1.0,
        }),
        variationParams: createDefaultVariationParams({
          perspective: { angle: 0.38, dist: 1.85 },
        }),
        postTransform: createIdentityAffine(),
        postTransformEnabled: false,
        enabled: true,
      },
    ],
    transforms: [
      {
        id: 'sh-1',
        name: 'Split Rift',
        a: 0.78,
        b: -0.16,
        c: 0.12,
        d: 0.16,
        e: 0.78,
        f: -0.08,
        weight: 1.2,
        colorIndex: 0.2,
        variationWeights: createDefaultVariationWeights({
          linear: 0.08,
          splits: 0.92,
        }),
        variationParams: createDefaultVariationParams({
          splits: { x: 0.28, y: 0.22 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'sh-2',
        name: 'Curl Stream',
        a: 0.64,
        b: 0.28,
        c: -0.34,
        d: -0.28,
        e: 0.64,
        f: 0.22,
        weight: 0.78,
        colorIndex: 0.64,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          curl: 0.84,
          splits: 0.16,
        }),
        variationParams: createDefaultVariationParams({
          curl: { c1: 0.45, c2: 0.14 },
          splits: { x: 0.18, y: 0.12 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'sh-3',
        name: 'Horizon Counter',
        a: -0.56,
        b: -0.18,
        c: 0.28,
        d: 0.18,
        e: -0.56,
        f: -0.22,
        weight: 0.42,
        colorIndex: 0.88,
        variationWeights: createDefaultVariationWeights({
          linear: 0.34,
          curl: 0.56,
        }),
        variationParams: createDefaultVariationParams({
          curl: { c1: -0.32, c2: 0.08 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'poincare-escher',
    name: 'Poincaré Escher',
    camera: { x: 0, y: 0, zoom: 0.78, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.8, vibrancy: 0.82 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[5].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'pe-1',
        name: 'Hypertile {3,7}',
        a: 0.78,
        b: -0.18,
        c: 0.08,
        d: 0.18,
        e: 0.78,
        f: -0.06,
        weight: 1.25,
        colorIndex: 0.16,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          hypertile1: 1.0,
        }),
        variationParams: createDefaultVariationParams({
          hypertile1: { p: 3, q: 7 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'pe-2',
        name: 'Mobius Arch',
        a: 0.72,
        b: 0.24,
        c: -0.16,
        d: -0.24,
        e: 0.72,
        f: 0.14,
        weight: 0.85,
        colorIndex: 0.58,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          mobius: 0.85,
          hypertile1: 0.18,
        }),
        variationParams: createDefaultVariationParams({
          hypertile1: { p: 3, q: 7 },
          mobius: {
            re_a: 0.94,
            im_a: 0.24,
            re_b: 0.34,
            im_b: -0.14,
            re_c: 0.34,
            im_c: 0.14,
            re_d: 0.94,
            im_d: -0.24,
          },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'pe-3',
        name: 'Disk Filigree',
        a: -0.58,
        b: 0.14,
        c: 0.22,
        d: -0.14,
        e: -0.58,
        f: 0.18,
        weight: 0.42,
        colorIndex: 0.88,
        variationWeights: createDefaultVariationWeights({
          linear: 0.25,
          hypertile1: 0.65,
        }),
        variationParams: createDefaultVariationParams({
          hypertile1: { p: 3, q: 7 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: 'elliptic-vault',
    name: 'Elliptic Vault',
    camera: { x: 0, y: 0, zoom: 0.56, rotation: 0 },
    toneMapping: { gamma: 2.35, brightness: 5.8, vibrancy: 0.8 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[0].stops),
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'ev-1',
        name: 'Elliptic Core',
        a: 0.82,
        b: -0.28,
        c: 0.0,
        d: 0.28,
        e: 0.82,
        f: 0.0,
        weight: 1.15,
        colorIndex: 0.2,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          elliptic: 1.0,
        }),
        variationParams: createDefaultVariationParams(),
        postTransformEnabled: false,
      },
      {
        id: 'ev-2',
        name: 'Splits Vault',
        a: 0.68,
        b: 0.0,
        c: 0.0,
        d: 0.0,
        e: 0.68,
        f: 0.0,
        weight: 1.05,
        colorIndex: 0.56,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          splits: 1.0,
        }),
        variationParams: createDefaultVariationParams({
          splits: { x: 0.65, y: 0.0 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'ev-3',
        name: 'Julian Rib',
        a: 0.64,
        b: 0.26,
        c: 0.24,
        d: -0.26,
        e: 0.64,
        f: -0.18,
        weight: 0.65,
        colorIndex: 0.86,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julian: 0.92,
          elliptic: 0.12,
        }),
        variationParams: createDefaultVariationParams({
          julian: { power: 4, dist: 1.0 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
  {
    id: '3d-torus-lotus',
    name: '3D Torus Lotus',
    camera: {
      x: 0,
      y: 0,
      zoom: 0.44,
      rotation: 0,
      camPitch: 54,
      camYaw: 28,
      camPerspective: 0.36,
      camDOF: 0.12,
      camZFocus: 0,
    },
    toneMapping: { gamma: 2.35, brightness: 5.8, vibrancy: 0.82 },
    gradientStops: cloneGradientStops(GRADIENT_PRESETS[2].stops),
    coloringMode: 'z-depth',
    transparentBackground: false,
    finalTransforms: [],
    transforms: [
      {
        id: 'tl-1',
        name: 'Julian3D Petals',
        a: 0.8,
        b: -0.18,
        c: 0.08,
        d: 0.18,
        e: 0.8,
        f: -0.06,
        weight: 1.35,
        colorIndex: 0.18,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julian3d: 1.0,
          post_rotate_x: 0.22,
        }),
        variationParams: createDefaultVariationParams({
          julian3d: { power: 6, dist: 1.0, zpower: 1.0 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'tl-2',
        name: 'Torus3D Ring',
        a: 0.52,
        b: 0.2,
        c: -0.18,
        d: -0.2,
        e: 0.52,
        f: 0.15,
        weight: 0.85,
        colorIndex: 0.62,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          torus3d: 0.88,
          bubble3d: 0.12,
        }),
        variationParams: createDefaultVariationParams({
          torus3d: { majorRadius: 1.15, minorRadius: 0.42 },
        }),
        postTransformEnabled: false,
      },
      {
        id: 'tl-3',
        name: 'Lotus Crown',
        a: -0.48,
        b: 0.16,
        c: 0.14,
        d: -0.16,
        e: -0.48,
        f: 0.12,
        weight: 0.42,
        colorIndex: 0.88,
        variationWeights: createDefaultVariationWeights({
          linear: 0,
          julian3d: 0.72,
          torus3d: 0.28,
          post_rotate_x: 0.14,
        }),
        variationParams: createDefaultVariationParams({
          julian3d: { power: 6, dist: -1.0, zpower: 1.15 },
          torus3d: { majorRadius: 0.9, minorRadius: 0.35 },
        }),
        postTransformEnabled: false,
      },
    ],
  },
];

function cloneSingleTransform(
  t: Transform,
  isFinal = false,
  stripSubflame = false
): Transform {
  const weights = {
    ...createZeroVariationWeights(),
    ...t.variationWeights,
  };

  if (stripSubflame) {
    weights.subflame = 0;
    const hasActive = Object.values(weights).some(
      (value) => Number.isFinite(value) && value !== 0
    );
    if (!hasActive) {
      weights.linear = 1;
    }
  }

  return {
    ...t,
    variationWeights: weights,
    variationParams: cloneVariationParams(t.variationParams),
    subflameConfig:
      !stripSubflame && t.subflameConfig
        ? cloneSubFlameConfig(t.subflameConfig)
        : undefined,
    postTransform: t.postTransform ? { ...t.postTransform } : undefined,
    postTransformEnabled: Boolean(t.postTransformEnabled),
    ...(isFinal ? { enabled: t.enabled !== false } : {}),
  };
}

interface LegacyFinalPresetFields {
  finalTransform?: Transform;
  finalTransformEnabled?: boolean;
}

export function sanitizeSubFlamePreset(preset: FlamePreset): FlamePreset {
  const legacy = preset as FlamePreset & LegacyFinalPresetFields;
  let sourceFinals: Transform[];
  if (Array.isArray(preset.finalTransforms)) {
    sourceFinals = preset.finalTransforms.map((fx) =>
      cloneSingleTransform(fx, true, true)
    );
  } else if (legacy.finalTransform) {
    sourceFinals = [
      {
        ...cloneSingleTransform(legacy.finalTransform, true, true),
        enabled: legacy.finalTransformEnabled !== false,
      },
    ];
  } else {
    sourceFinals = [];
  }

  return {
    ...preset,
    camera: { ...preset.camera },
    toneMapping: { ...preset.toneMapping },
    gradientStops: cloneGradientStops(preset.gradientStops),
    transparentBackground: Boolean(preset.transparentBackground),
    transforms: preset.transforms.map((t) => cloneSingleTransform(t, false, true)),
    finalTransforms: sourceFinals,
  };
}

export function cloneSubFlameConfig(config: SubFlameConfig): SubFlameConfig {
  const colorMode =
    config.colorMode === 'parent' ||
    config.colorMode === 'subflame' ||
    config.colorMode === 'blend'
      ? config.colorMode
      : 'blend';
  const scale = Number.isFinite(config.scale)
    ? Math.max(0.1, Math.min(3.0, config.scale))
    : 1.0;
  const offsetX = Number.isFinite(config.offsetX) ? config.offsetX : 0.0;
  const offsetY = Number.isFinite(config.offsetY) ? config.offsetY : 0.0;

  return {
    preset: sanitizeSubFlamePreset(config.preset),
    colorMode,
    scale,
    offsetX,
    offsetY,
  };
}

export function createDefaultSubFlameConfig(preset?: FlamePreset): SubFlameConfig {
  return {
    preset: sanitizeSubFlamePreset(preset ?? FLAME_PRESETS[0]),
    colorMode: 'blend',
    scale: 1.0,
    offsetX: 0.0,
    offsetY: 0.0,
  };
}

export function clonePreset(preset: FlamePreset): FlamePreset {
  const legacy = preset as FlamePreset & LegacyFinalPresetFields;
  let sourceFinals: Transform[];
  if (Array.isArray(preset.finalTransforms)) {
    sourceFinals = preset.finalTransforms.map((fx) => cloneSingleTransform(fx, true, false));
  } else if (legacy.finalTransform) {
    sourceFinals = [
      {
        ...cloneSingleTransform(legacy.finalTransform, true, false),
        enabled: legacy.finalTransformEnabled !== false,
      },
    ];
  } else {
    sourceFinals = [];
  }

  return {
    ...preset,
    camera: { ...preset.camera },
    toneMapping: { ...preset.toneMapping },
    gradientStops: cloneGradientStops(preset.gradientStops),
    transparentBackground: Boolean(preset.transparentBackground),
    transforms: preset.transforms.map((t) => cloneSingleTransform(t, false, false)),
    finalTransforms: sourceFinals,
  };
}

export function createDefaultFinalTransform(index = 0): Transform {
  return {
    id: `fx-${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 6)}`,
    name: `FX ${index + 1}`,
    ...createIdentityAffine(),
    weight: 1.0,
    colorIndex: 0.5,
    variationWeights: createDefaultVariationWeights({ linear: 1 }),
    variationParams: createDefaultVariationParams(),
    postTransform: createIdentityAffine(),
    postTransformEnabled: false,
    enabled: true,
  };
}

export function createNewTransform(index: number): Transform {
  const angle = (index * 1.15) % (Math.PI * 2);
  const cos = Math.cos(angle) * 0.55;
  const sin = Math.sin(angle) * 0.55;
  return {
    id: `tx-${Date.now()}-${index}`,
    name: `Transform ${index + 1}`,
    a: Number(cos.toFixed(3)),
    b: Number((-sin).toFixed(3)),
    c: Number((Math.cos(angle) * 0.25).toFixed(3)),
    d: Number(sin.toFixed(3)),
    e: Number(cos.toFixed(3)),
    f: Number((Math.sin(angle) * 0.25).toFixed(3)),
    weight: 0.5,
    colorIndex: Number(((index * 0.27) % 1).toFixed(2)),
    variationWeights: createDefaultVariationWeights({ linear: 0.8, swirl: 0.2 }),
    variationParams: createDefaultVariationParams(),
    postTransform: createIdentityAffine(),
    postTransformEnabled: false,
  };
}
