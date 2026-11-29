import type {
  AffineMatrix,
  AugerParams,
  BwrapsParams,
  CropParams,
  Curl3dParams,
  CurlParams,
  EscherParams,
  Fan2Params,
  FlowerParams,
  FluxParams,
  Hypertile1Params,
  Hypertile2Params,
  Julian3dParams,
  JulianParams,
  JuliascopeParams,
  LazysusanParams,
  MobiusParams,
  NgonParams,
  ParameterizedVariationId,
  PerspectiveParams,
  PieParams,
  Point3D,
  RectanglesParams,
  Rings2Params,
  Splits3dParams,
  SplitsParams,
  Torus3dParams,
  VariationId,
  VariationParams,
  VariationWeights,
  Waves2_3dParams,
  Waves2Params,
  WedgeJuliaParams,
  WedgeParams,
  WhorlParams,
} from '../types/flame';

export interface VariationContext {
  x: number;
  y: number;
  z: number;
  r: number;
  r2: number;
  theta: number;
  c: number;
  f: number;
}

export type VariationFn = (
  ctx: VariationContext,
  out: Point3D,
  params: VariationParams,
  rand: () => number
) => void;

export type VariationCategory =
  | 'Classic'
  | 'Polar & Radial'
  | 'Trig & Wave'
  | 'Blur & Fractal'
  | '3D'
  | 'Parameterized';

export interface VariationDefinition {
  id: VariationId;
  label: string;
  category: VariationCategory;
  parameterized: boolean;
  fn: VariationFn;
}

export interface VariationParamSpec<
  K extends ParameterizedVariationId = ParameterizedVariationId,
> {
  key: keyof VariationParams[K] & string;
  label: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
}

const EPSILON = 1e-10;
const TWO_PI = Math.PI * 2;
const INV_PI = 1 / Math.PI;
const SQRT1_2 = Math.SQRT1_2;

export const DEFAULT_VARIATION_PARAMS: VariationParams = {
  julian: { power: 3, dist: 1.0 },
  juliascope: { power: 3, dist: 1.0 },
  curl: { c1: 0.5, c2: 0.0 },
  curl3d: { c1: 0.2, c2: 0.0, c3: 0.0 },
  waves2: { freqx: 2.0, freqy: 2.0, scalex: 0.25, scaley: 0.25 },
  ngon: { power: 2.0, sides: 5.0, corners: 1.0, circle: 1.0 },
  mobius: {
    re_a: 1.0,
    im_a: 0.0,
    re_b: 0.0,
    im_b: 0.0,
    re_c: 0.0,
    im_c: 0.0,
    re_d: 1.0,
    im_d: 0.0,
  },
  splits: { x: 0.25, y: 0.25 },
  pie: { slices: 6, rotation: 0.0, thickness: 0.5 },
  rectangles: { x: 0.25, y: 0.25 },
  fan2: { x: 0.25, y: 0.5 },
  rings2: { val: 0.35 },
  perspective: { angle: 0.35, dist: 1.5 },
  bwraps: { cellsize: 1.0, space: 0.0, gain: 2.0 },
  hypertile1: { p: 3, q: 7 },
  hypertile2: { p: 3, q: 7 },
  crop: { left: -1.0, top: -1.0, right: 1.0, bottom: 1.0, scatter_area: 0.0, zero: 0 },
  lazysusan: { space: 0.0, twist: 0.5, spin: 0.0, x: 0.0, y: 0.0 },
  wedge: { angle: 0.5, hole: 0.0, count: 4, swirl: 0.0 },
  wedge_julia: { angle: 0.5, hole: 0.0, count: 4, swirl: 0.0, power: 3, dist: 1.0 },
  whorl: { inside: 0.5, outside: -0.5 },
  auger: { sym: 0.0, weight: 0.5, freq: 4.0, scale: 0.25 },
  flower: { petals: 5.0, holes: 0.2 },
  escher: { beta: 0.3 },
  flux: { spread: 0.5 },
  torus3d: { majorRadius: 1.2, minorRadius: 0.45 },
  julian3d: { power: 4, dist: 1.0, zpower: 1.0 },
  waves2_3d: { freqx: 2.5, freqy: 2.5, freqz: 2.5, scalex: 0.3, scaley: 0.3, scalez: 0.3 },
  splits3d: { x: 0.25, y: 0.25, z: 0.25 },
};

export const VARIATION_PARAM_SPECS: {
  [K in ParameterizedVariationId]: readonly VariationParamSpec<K>[];
} = {
  julian: [
    { key: 'power', label: 'Power', min: -10, max: 10, step: 1, decimals: 0 },
    { key: 'dist', label: 'Dist', min: -3, max: 3, step: 0.05, decimals: 2 },
  ],
  juliascope: [
    { key: 'power', label: 'Power', min: -10, max: 10, step: 1, decimals: 0 },
    { key: 'dist', label: 'Dist', min: -3, max: 3, step: 0.05, decimals: 2 },
  ],
  curl: [
    { key: 'c1', label: 'C1', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'c2', label: 'C2', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  curl3d: [
    { key: 'c1', label: 'C1', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'c2', label: 'C2', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'c3', label: 'C3', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  waves2: [
    { key: 'freqx', label: 'Freq X', min: -10, max: 10, step: 0.1, decimals: 1 },
    { key: 'freqy', label: 'Freq Y', min: -10, max: 10, step: 0.1, decimals: 1 },
    { key: 'scalex', label: 'Scale X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'scaley', label: 'Scale Y', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  ngon: [
    { key: 'power', label: 'Power', min: -4, max: 4, step: 0.1, decimals: 1 },
    { key: 'sides', label: 'Sides', min: 1, max: 16, step: 1, decimals: 0 },
    { key: 'corners', label: 'Corners', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'circle', label: 'Circle', min: -3, max: 3, step: 0.05, decimals: 2 },
  ],
  mobius: [
    { key: 're_a', label: 'Re A', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 'im_a', label: 'Im A', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 're_b', label: 'Re B', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 'im_b', label: 'Im B', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 're_c', label: 'Re C', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 'im_c', label: 'Im C', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 're_d', label: 'Re D', min: -3, max: 3, step: 0.01, decimals: 2 },
    { key: 'im_d', label: 'Im D', min: -3, max: 3, step: 0.01, decimals: 2 },
  ],
  splits: [
    { key: 'x', label: 'X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'y', label: 'Y', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  pie: [
    { key: 'slices', label: 'Slices', min: 1, max: 24, step: 1, decimals: 0 },
    { key: 'rotation', label: 'Rotation', min: -3.14, max: 3.14, step: 0.01, decimals: 2 },
    { key: 'thickness', label: 'Thickness', min: 0, max: 1, step: 0.01, decimals: 2 },
  ],
  rectangles: [
    { key: 'x', label: 'X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'y', label: 'Y', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  fan2: [
    { key: 'x', label: 'X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'y', label: 'Y', min: -3.14, max: 3.14, step: 0.01, decimals: 2 },
  ],
  rings2: [
    { key: 'val', label: 'Val', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  perspective: [
    { key: 'angle', label: 'Angle', min: -1, max: 1, step: 0.01, decimals: 2 },
    { key: 'dist', label: 'Dist', min: 0.2, max: 5, step: 0.05, decimals: 2 },
  ],
  bwraps: [
    { key: 'cellsize', label: 'Cell Size', min: 0.1, max: 3, step: 0.01, decimals: 2 },
    { key: 'space', label: 'Space', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'gain', label: 'Gain', min: 0.1, max: 5, step: 0.05, decimals: 2 },
  ],
  hypertile1: [
    { key: 'p', label: 'P', min: 3, max: 12, step: 1, decimals: 0 },
    { key: 'q', label: 'Q', min: 3, max: 12, step: 1, decimals: 0 },
  ],
  hypertile2: [
    { key: 'p', label: 'P', min: 3, max: 12, step: 1, decimals: 0 },
    { key: 'q', label: 'Q', min: 3, max: 12, step: 1, decimals: 0 },
  ],
  crop: [
    { key: 'left', label: 'Left', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'top', label: 'Top', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'right', label: 'Right', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'bottom', label: 'Bottom', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'scatter_area', label: 'Scatter', min: -1, max: 1, step: 0.01, decimals: 2 },
    { key: 'zero', label: 'Zero Clip', min: 0, max: 1, step: 1, decimals: 0 },
  ],
  lazysusan: [
    { key: 'space', label: 'Space', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'twist', label: 'Twist', min: -6.28, max: 6.28, step: 0.05, decimals: 2 },
    { key: 'spin', label: 'Spin', min: -6.28, max: 6.28, step: 0.05, decimals: 2 },
    { key: 'x', label: 'X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'y', label: 'Y', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  wedge: [
    { key: 'angle', label: 'Angle', min: -3.14, max: 3.14, step: 0.01, decimals: 2 },
    { key: 'hole', label: 'Hole', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'count', label: 'Count', min: 1, max: 16, step: 1, decimals: 0 },
    { key: 'swirl', label: 'Swirl', min: -3, max: 3, step: 0.05, decimals: 2 },
  ],
  wedge_julia: [
    { key: 'angle', label: 'Angle', min: -3.14, max: 3.14, step: 0.01, decimals: 2 },
    { key: 'hole', label: 'Hole', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'count', label: 'Count', min: 1, max: 16, step: 1, decimals: 0 },
    { key: 'swirl', label: 'Swirl', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'power', label: 'Power', min: -10, max: 10, step: 1, decimals: 0 },
    { key: 'dist', label: 'Dist', min: -3, max: 3, step: 0.05, decimals: 2 },
  ],
  whorl: [
    { key: 'inside', label: 'Inside', min: -4, max: 4, step: 0.05, decimals: 2 },
    { key: 'outside', label: 'Outside', min: -4, max: 4, step: 0.05, decimals: 2 },
  ],
  auger: [
    { key: 'sym', label: 'Symmetry', min: -2, max: 2, step: 0.05, decimals: 2 },
    { key: 'weight', label: 'Weight', min: -2, max: 2, step: 0.05, decimals: 2 },
    { key: 'freq', label: 'Freq', min: -12, max: 12, step: 0.1, decimals: 1 },
    { key: 'scale', label: 'Scale', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  flower: [
    { key: 'petals', label: 'Petals', min: -16, max: 16, step: 0.5, decimals: 1 },
    { key: 'holes', label: 'Holes', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  escher: [
    { key: 'beta', label: 'Beta', min: -3.14, max: 3.14, step: 0.01, decimals: 2 },
  ],
  flux: [
    { key: 'spread', label: 'Spread', min: -2, max: 4, step: 0.05, decimals: 2 },
  ],
  torus3d: [
    { key: 'majorRadius', label: 'Major Radius', min: 0.1, max: 4.0, step: 0.05, decimals: 2 },
    { key: 'minorRadius', label: 'Minor Radius', min: 0.05, max: 2.0, step: 0.05, decimals: 2 },
  ],
  julian3d: [
    { key: 'power', label: 'Power', min: -10, max: 10, step: 1, decimals: 0 },
    { key: 'dist', label: 'Dist', min: -3, max: 3, step: 0.05, decimals: 2 },
    { key: 'zpower', label: 'Z Power', min: -3, max: 3, step: 0.05, decimals: 2 },
  ],
  waves2_3d: [
    { key: 'freqx', label: 'Freq X', min: -10, max: 10, step: 0.1, decimals: 1 },
    { key: 'freqy', label: 'Freq Y', min: -10, max: 10, step: 0.1, decimals: 1 },
    { key: 'freqz', label: 'Freq Z', min: -10, max: 10, step: 0.1, decimals: 1 },
    { key: 'scalex', label: 'Scale X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'scaley', label: 'Scale Y', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'scalez', label: 'Scale Z', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
  splits3d: [
    { key: 'x', label: 'X', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'y', label: 'Y', min: -2, max: 2, step: 0.01, decimals: 2 },
    { key: 'z', label: 'Z', min: -2, max: 2, step: 0.01, decimals: 2 },
  ],
};

export function isParameterizedVariation(
  id: VariationId
): id is ParameterizedVariationId {
  return (
    id === 'julian' ||
    id === 'juliascope' ||
    id === 'curl' ||
    id === 'curl3d' ||
    id === 'waves2' ||
    id === 'ngon' ||
    id === 'mobius' ||
    id === 'splits' ||
    id === 'pie' ||
    id === 'rectangles' ||
    id === 'fan2' ||
    id === 'rings2' ||
    id === 'perspective' ||
    id === 'bwraps' ||
    id === 'hypertile1' ||
    id === 'hypertile2' ||
    id === 'crop' ||
    id === 'lazysusan' ||
    id === 'wedge' ||
    id === 'wedge_julia' ||
    id === 'whorl' ||
    id === 'auger' ||
    id === 'flower' ||
    id === 'escher' ||
    id === 'flux' ||
    id === 'torus3d' ||
    id === 'julian3d' ||
    id === 'waves2_3d' ||
    id === 'splits3d'
  );
}

export function createDefaultVariationParams(
  overrides?: {
    julian?: Partial<JulianParams>;
    juliascope?: Partial<JuliascopeParams>;
    curl?: Partial<CurlParams>;
    curl3d?: Partial<Curl3dParams>;
    waves2?: Partial<Waves2Params>;
    ngon?: Partial<NgonParams>;
    mobius?: Partial<MobiusParams>;
    splits?: Partial<SplitsParams>;
    pie?: Partial<PieParams>;
    rectangles?: Partial<RectanglesParams>;
    fan2?: Partial<Fan2Params>;
    rings2?: Partial<Rings2Params>;
    perspective?: Partial<PerspectiveParams>;
    bwraps?: Partial<BwrapsParams>;
    hypertile1?: Partial<Hypertile1Params>;
    hypertile2?: Partial<Hypertile2Params>;
    crop?: Partial<CropParams>;
    lazysusan?: Partial<LazysusanParams>;
    wedge?: Partial<WedgeParams>;
    wedge_julia?: Partial<WedgeJuliaParams>;
    whorl?: Partial<WhorlParams>;
    auger?: Partial<AugerParams>;
    flower?: Partial<FlowerParams>;
    escher?: Partial<EscherParams>;
    flux?: Partial<FluxParams>;
    torus3d?: Partial<Torus3dParams>;
    julian3d?: Partial<Julian3dParams>;
    waves2_3d?: Partial<Waves2_3dParams>;
    splits3d?: Partial<Splits3dParams>;
  }
): VariationParams {
  return {
    julian: { ...DEFAULT_VARIATION_PARAMS.julian, ...overrides?.julian },
    juliascope: { ...DEFAULT_VARIATION_PARAMS.juliascope, ...overrides?.juliascope },
    curl: { ...DEFAULT_VARIATION_PARAMS.curl, ...overrides?.curl },
    curl3d: { ...DEFAULT_VARIATION_PARAMS.curl3d, ...overrides?.curl3d },
    waves2: { ...DEFAULT_VARIATION_PARAMS.waves2, ...overrides?.waves2 },
    ngon: { ...DEFAULT_VARIATION_PARAMS.ngon, ...overrides?.ngon },
    mobius: { ...DEFAULT_VARIATION_PARAMS.mobius, ...overrides?.mobius },
    splits: { ...DEFAULT_VARIATION_PARAMS.splits, ...overrides?.splits },
    pie: { ...DEFAULT_VARIATION_PARAMS.pie, ...overrides?.pie },
    rectangles: { ...DEFAULT_VARIATION_PARAMS.rectangles, ...overrides?.rectangles },
    fan2: { ...DEFAULT_VARIATION_PARAMS.fan2, ...overrides?.fan2 },
    rings2: { ...DEFAULT_VARIATION_PARAMS.rings2, ...overrides?.rings2 },
    perspective: { ...DEFAULT_VARIATION_PARAMS.perspective, ...overrides?.perspective },
    bwraps: { ...DEFAULT_VARIATION_PARAMS.bwraps, ...overrides?.bwraps },
    hypertile1: { ...DEFAULT_VARIATION_PARAMS.hypertile1, ...overrides?.hypertile1 },
    hypertile2: { ...DEFAULT_VARIATION_PARAMS.hypertile2, ...overrides?.hypertile2 },
    crop: { ...DEFAULT_VARIATION_PARAMS.crop, ...overrides?.crop },
    lazysusan: { ...DEFAULT_VARIATION_PARAMS.lazysusan, ...overrides?.lazysusan },
    wedge: { ...DEFAULT_VARIATION_PARAMS.wedge, ...overrides?.wedge },
    wedge_julia: { ...DEFAULT_VARIATION_PARAMS.wedge_julia, ...overrides?.wedge_julia },
    whorl: { ...DEFAULT_VARIATION_PARAMS.whorl, ...overrides?.whorl },
    auger: { ...DEFAULT_VARIATION_PARAMS.auger, ...overrides?.auger },
    flower: { ...DEFAULT_VARIATION_PARAMS.flower, ...overrides?.flower },
    escher: { ...DEFAULT_VARIATION_PARAMS.escher, ...overrides?.escher },
    flux: { ...DEFAULT_VARIATION_PARAMS.flux, ...overrides?.flux },
    torus3d: { ...DEFAULT_VARIATION_PARAMS.torus3d, ...overrides?.torus3d },
    julian3d: { ...DEFAULT_VARIATION_PARAMS.julian3d, ...overrides?.julian3d },
    waves2_3d: { ...DEFAULT_VARIATION_PARAMS.waves2_3d, ...overrides?.waves2_3d },
    splits3d: { ...DEFAULT_VARIATION_PARAMS.splits3d, ...overrides?.splits3d },
  };
}

export function cloneVariationParams(params?: VariationParams): VariationParams {
  if (!params) {
    return createDefaultVariationParams();
  }
  return createDefaultVariationParams(params);
}

export const variationLinear: VariationFn = (ctx, out) => {
  out.x = ctx.x;
  out.y = ctx.y;
};

export const variationSinusoidal: VariationFn = (ctx, out) => {
  out.x = Math.sin(ctx.x);
  out.y = Math.sin(ctx.y);
};

export const variationSpherical: VariationFn = (ctx, out) => {
  const invR2 = 1 / (ctx.r2 + EPSILON);
  out.x = ctx.x * invR2;
  out.y = ctx.y * invR2;
};

export const variationSwirl: VariationFn = (ctx, out) => {
  const sinR2 = Math.sin(ctx.r2);
  const cosR2 = Math.cos(ctx.r2);
  out.x = ctx.x * sinR2 - ctx.y * cosR2;
  out.y = ctx.x * cosR2 + ctx.y * sinR2;
};

export const variationJulia: VariationFn = (ctx, out, _params, rand) => {
  const sqrtR = Math.sqrt(ctx.r);
  const omega = rand() < 0.5 ? 0 : Math.PI;
  const angle = ctx.theta * 0.5 + omega;
  out.x = sqrtR * Math.cos(angle);
  out.y = sqrtR * Math.sin(angle);
};

export const variationBubble: VariationFn = (ctx, out) => {
  const scale = 4 / (ctx.r2 + 4);
  out.x = ctx.x * scale;
  out.y = ctx.y * scale;
};

export const variationEyefish: VariationFn = (ctx, out) => {
  const scale = 2 / (ctx.r + 1);
  out.x = ctx.x * scale;
  out.y = ctx.y * scale;
};

export const variationHorseshoe: VariationFn = (ctx, out) => {
  if (ctx.r < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const invR = 1 / ctx.r;
  out.x = invR * (ctx.x - ctx.y) * (ctx.x + ctx.y);
  out.y = invR * 2 * ctx.x * ctx.y;
};

export const variationSpiral: VariationFn = (ctx, out) => {
  if (ctx.r < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const invR = 1 / ctx.r;
  out.x = invR * (Math.cos(ctx.theta) + Math.sin(ctx.r));
  out.y = invR * (Math.sin(ctx.theta) - Math.cos(ctx.r));
};

export const variationDiamond: VariationFn = (ctx, out) => {
  out.x = Math.sin(ctx.theta) * Math.cos(ctx.r);
  out.y = Math.cos(ctx.theta) * Math.sin(ctx.r);
};

export const variationPolar: VariationFn = (ctx, out) => {
  out.x = ctx.theta * INV_PI;
  out.y = ctx.r - 1;
};

export const variationHandkerchief: VariationFn = (ctx, out) => {
  out.x = ctx.r * Math.sin(ctx.theta + ctx.r);
  out.y = ctx.r * Math.cos(ctx.theta - ctx.r);
};

export const variationHeart: VariationFn = (ctx, out) => {
  const angle = ctx.theta * ctx.r;
  out.x = ctx.r * Math.sin(angle);
  out.y = -ctx.r * Math.cos(angle);
};

export const variationDisc: VariationFn = (ctx, out) => {
  const k = ctx.theta * INV_PI;
  const pr = Math.PI * ctx.r;
  out.x = k * Math.sin(pr);
  out.y = k * Math.cos(pr);
};

export const variationHyperbolic: VariationFn = (ctx, out) => {
  if (ctx.r < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  out.x = Math.sin(ctx.theta) / ctx.r;
  out.y = ctx.r * Math.cos(ctx.theta);
};

export const variationEx: VariationFn = (ctx, out) => {
  const p0 = Math.sin(ctx.theta + ctx.r);
  const p1 = Math.cos(ctx.theta - ctx.r);
  const p0Cubed = p0 * p0 * p0;
  const p1Cubed = p1 * p1 * p1;
  out.x = ctx.r * (p0Cubed + p1Cubed);
  out.y = ctx.r * (p0Cubed - p1Cubed);
};

export const variationFisheye: VariationFn = (ctx, out) => {
  const scale = 2 / (ctx.r + 1);
  out.x = scale * ctx.y;
  out.y = scale * ctx.x;
};

export const variationExponential: VariationFn = (ctx, out) => {
  const factor = Math.exp(ctx.x - 1);
  const py = Math.PI * ctx.y;
  out.x = factor * Math.cos(py);
  out.y = factor * Math.sin(py);
};

export const variationCosine: VariationFn = (ctx, out) => {
  const px = Math.PI * ctx.x;
  out.x = Math.cos(px) * Math.cosh(ctx.y);
  out.y = -Math.sin(px) * Math.sinh(ctx.y);
};

export const variationCross: VariationFn = (ctx, out) => {
  const absDiff = Math.abs(ctx.x * ctx.x - ctx.y * ctx.y);
  if (absDiff < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const scale = 1 / absDiff;
  out.x = ctx.x * scale;
  out.y = ctx.y * scale;
};

export const variationTangent: VariationFn = (ctx, out) => {
  const cosY = Math.cos(ctx.y);
  if (Math.abs(cosY) < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  out.x = Math.sin(ctx.x) / cosY;
  out.y = Math.sin(ctx.y) / cosY;
};

export const variationBlur: VariationFn = (_ctx, out, _params, rand) => {
  const r1 = rand();
  const angle = TWO_PI * rand();
  out.x = r1 * Math.cos(angle);
  out.y = r1 * Math.sin(angle);
};

export const variationGaussian: VariationFn = (_ctx, out, _params, rand) => {
  const g = rand() + rand() + rand() + rand() - 2;
  const angle = TWO_PI * rand();
  out.x = g * Math.cos(angle);
  out.y = g * Math.sin(angle);
};

export const variationGlynnia: VariationFn = (ctx, out, _params, rand) => {
  const r = ctx.r;
  if (r >= 1.0) {
    if (rand() > 0.5) {
      const sum = r + ctx.x;
      if (sum < EPSILON) {
        out.x = 0;
        out.y = 0;
        return;
      }
      const d = Math.sqrt(sum);
      out.x = SQRT1_2 * d;
      out.y = -(SQRT1_2 / d) * ctx.y;
    } else {
      const d = r + ctx.x;
      const dx = Math.sqrt(r * (ctx.y * ctx.y + d * d));
      if (dx < EPSILON) {
        out.x = 0;
        out.y = 0;
        return;
      }
      const invDx = 1 / dx;
      out.x = invDx * d;
      out.y = invDx * ctx.y;
    }
  } else {
    if (rand() > 0.5) {
      const sum = r + ctx.x;
      if (sum < EPSILON) {
        out.x = 0;
        out.y = 0;
        return;
      }
      const d = Math.sqrt(sum);
      out.x = -SQRT1_2 * d;
      out.y = -(SQRT1_2 / d) * ctx.y;
    } else {
      const d = r + ctx.x;
      const dx = Math.sqrt(r * (ctx.y * ctx.y + d * d));
      if (dx < EPSILON) {
        out.x = 0;
        out.y = 0;
        return;
      }
      const invDx = 1 / dx;
      out.x = -invDx * d;
      out.y = invDx * ctx.y;
    }
  }
};

export const variationLoonie: VariationFn = (ctx, out) => {
  if (ctx.r2 < 1.0 && ctx.r2 > EPSILON) {
    const scale = Math.sqrt(1.0 / ctx.r2 - 1.0);
    out.x = ctx.x * scale;
    out.y = ctx.y * scale;
    return;
  }
  out.x = ctx.x;
  out.y = ctx.y;
};

export const variationScry: VariationFn = (ctx, out) => {
  const denom = ctx.r * (ctx.r2 + 1.0);
  if (denom < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const invDenom = 1.0 / denom;
  out.x = ctx.x * invDenom;
  out.y = ctx.y * invDenom;
};

export const variationBent: VariationFn = (ctx, out) => {
  out.x = ctx.x >= 0 ? ctx.x : 2.0 * ctx.x;
  out.y = ctx.y >= 0 ? ctx.y : 0.5 * ctx.y;
};

export const variationSquare: VariationFn = (_ctx, out, _params, rand) => {
  out.x = rand() - 0.5;
  out.y = rand() - 0.5;
};

export const variationBlade: VariationFn = (ctx, out, _params, rand) => {
  const r = rand() * ctx.r;
  const sinR = Math.sin(r);
  const cosR = Math.cos(r);
  out.x = ctx.x * (cosR + sinR);
  out.y = ctx.x * (cosR - sinR);
};

export const variationRays: VariationFn = (ctx, out, _params, rand) => {
  if (ctx.r2 < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const angle = rand() * Math.PI;
  const cosA = Math.cos(angle);
  if (Math.abs(cosA) < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const scale = Math.sin(angle) / (cosA * ctx.r2);
  out.x = scale * Math.cos(ctx.x);
  out.y = scale * Math.sin(ctx.y);
};

export const variationTwintrian: VariationFn = (ctx, out, _params, rand) => {
  const r = rand() * ctx.r;
  const sinR = Math.sin(r);
  const cosR = Math.cos(r);
  const sinR2 = sinR * sinR;
  const diff = sinR2 > EPSILON ? Math.log10(sinR2) + cosR : -30.0;
  out.x = ctx.x * diff;
  out.y = ctx.x * (diff - sinR * Math.PI);
};

export const variationPopcorn: VariationFn = (ctx, out) => {
  const y3 = 3.0 * ctx.y;
  const x3 = 3.0 * ctx.x;
  const cos3y = Math.cos(y3);
  const cos3x = Math.cos(x3);
  const dx = Math.abs(cos3y) < EPSILON ? 0 : ctx.c * Math.sin(Math.sin(y3) / cos3y);
  const dy = Math.abs(cos3x) < EPSILON ? 0 : ctx.f * Math.sin(Math.sin(x3) / cos3x);
  out.x = ctx.x + dx;
  out.y = ctx.y + dy;
};

export const variationElliptic: VariationFn = (ctx, out) => {
  const tmp = ctx.r2 + 1.0;
  const x2 = 2.0 * ctx.x;
  const xmax =
    0.5 * (Math.sqrt(Math.max(0.0, tmp + x2)) + Math.sqrt(Math.max(0.0, tmp - x2)));
  const a = xmax > EPSILON ? Math.max(-1.0, Math.min(1.0, ctx.x / xmax)) : 0.0;
  const b = Math.sqrt(Math.max(0.0, 1.0 - a * a));
  const twoOverPi = 2.0 * INV_PI;
  out.x = twoOverPi * Math.atan2(a, b);
  const ssx = Math.max(0.0, xmax - 1.0);
  const logTerm = Math.log(Math.max(EPSILON, xmax + Math.sqrt(ssx)));
  out.y = ctx.y >= 0.0 ? twoOverPi * logTerm : -twoOverPi * logTerm;
};

export const variationBoarders: VariationFn = (ctx, out, _params, rand) => {
  const roundX = Math.round(ctx.x);
  const roundY = Math.round(ctx.y);
  const offsetX = ctx.x - roundX;
  const offsetY = ctx.y - roundY;

  if (rand() >= 0.75) {
    out.x = offsetX * 0.5 + roundX;
    out.y = offsetY * 0.5 + roundY;
    return;
  }

  if (Math.abs(offsetX) >= Math.abs(offsetY)) {
    if (offsetX >= 0.0) {
      out.x = offsetX * 0.5 + roundX + 0.25;
      out.y = offsetY * 0.5 + roundY + 0.25 * (offsetY / (offsetX + EPSILON));
    } else {
      out.x = offsetX * 0.5 + roundX - 0.25;
      out.y = offsetY * 0.5 + roundY - 0.25 * (offsetY / (offsetX - EPSILON));
    }
  } else if (offsetY >= 0.0) {
    out.y = offsetY * 0.5 + roundY + 0.25;
    out.x = offsetX * 0.5 + roundX + 0.25 * (offsetX / (offsetY + EPSILON));
  } else {
    out.y = offsetY * 0.5 + roundY - 0.25;
    out.x = offsetX * 0.5 + roundX - 0.25 * (offsetX / (offsetY - EPSILON));
  }
};

export const variationSecant: VariationFn = (ctx, out) => {
  const cr = Math.cos(ctx.r);
  if (Math.abs(cr) < EPSILON) {
    out.x = ctx.x;
    out.y = 0.0;
    return;
  }
  const icr = 1.0 / cr;
  out.x = ctx.x;
  out.y = cr < 0.0 ? icr + 1.0 : icr - 1.0;
};

export const variationArch: VariationFn = (_ctx, out, _params, rand) => {
  const angle = rand() * Math.PI;
  const sinA = Math.sin(angle);
  const cosA = Math.cos(angle);
  if (Math.abs(cosA) < EPSILON) {
    out.x = 0.0;
    out.y = 0.0;
    return;
  }
  out.x = sinA;
  out.y = (sinA * sinA) / cosA;
};

export function julian(
  ctx: VariationContext,
  params: JulianParams,
  out: Point3D,
  rand: () => number
): void {
  const absPower = Math.abs(params.power);
  if (absPower < EPSILON || ctx.r2 < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const cPower = (params.dist / params.power) * 0.5;
  const k = Math.floor(rand() * absPower);
  const t = (ctx.theta + TWO_PI * k) / params.power;
  const rScaled = Math.pow(ctx.r2, cPower);
  out.x = rScaled * Math.cos(t);
  out.y = rScaled * Math.sin(t);
}

export function juliascope(
  ctx: VariationContext,
  params: JuliascopeParams,
  out: Point3D,
  rand: () => number
): void {
  const absPower = Math.abs(params.power);
  if (absPower < EPSILON || ctx.r2 < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const cPower = (params.dist / params.power) * 0.5;
  const rnd = Math.floor(rand() * absPower);
  const t =
    (rnd & 1) === 0
      ? (TWO_PI * rnd + ctx.theta) / params.power
      : (TWO_PI * rnd - ctx.theta) / params.power;
  const rScaled = Math.pow(ctx.r2, cPower);
  out.x = rScaled * Math.cos(t);
  out.y = rScaled * Math.sin(t);
}

export function curl(ctx: VariationContext, params: CurlParams, out: Point3D): void {
  const t1 = 1 + params.c1 * ctx.x + params.c2 * (ctx.x * ctx.x - ctx.y * ctx.y);
  const t2 = params.c1 * ctx.y + 2 * params.c2 * ctx.x * ctx.y;
  const denom = t1 * t1 + t2 * t2;
  if (denom < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const invDenom = 1 / denom;
  out.x = (ctx.x * t1 + ctx.y * t2) * invDenom;
  out.y = (ctx.y * t1 - ctx.x * t2) * invDenom;
}

export function waves2(
  ctx: VariationContext,
  params: Waves2Params,
  out: Point3D
): void {
  out.x = ctx.x + params.scalex * Math.sin(ctx.y * params.freqx);
  out.y = ctx.y + params.scaley * Math.sin(ctx.x * params.freqy);
}

export function ngon(ctx: VariationContext, params: NgonParams, out: Point3D): void {
  const sides = Math.abs(params.sides) < EPSILON ? 1 : params.sides;
  const rFactor = Math.pow(ctx.r2, params.power * 0.5);
  if (rFactor < EPSILON || !Number.isFinite(rFactor)) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const sector = TWO_PI / sides;
  const t3 = ctx.theta - sector * Math.floor(ctx.theta / sector);
  const t4 = t3 > sector * 0.5 ? t3 - sector : t3;
  const cosT4 = Math.cos(t4);
  if (Math.abs(cosT4) < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const k = (params.corners * (1 / cosT4 - 1) + params.circle) / rFactor;
  out.x = ctx.x * k;
  out.y = ctx.y * k;
}

export function mobius(
  ctx: VariationContext,
  params: MobiusParams,
  out: Point3D
): void {
  const reU = params.re_a * ctx.x - params.im_a * ctx.y + params.re_b;
  const imU = params.re_a * ctx.y + params.im_a * ctx.x + params.im_b;
  const reV = params.re_c * ctx.x - params.im_c * ctx.y + params.re_d;
  const imV = params.re_c * ctx.y + params.im_c * ctx.x + params.im_d;
  const denom = reV * reV + imV * imV;
  if (denom < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const invDenom = 1 / denom;
  out.x = (reU * reV + imU * imV) * invDenom;
  out.y = (imU * reV - reU * imV) * invDenom;
}

export function splits(
  ctx: VariationContext,
  params: SplitsParams,
  out: Point3D
): void {
  out.x = ctx.x >= 0 ? ctx.x + params.x : ctx.x - params.x;
  out.y = ctx.y >= 0 ? ctx.y + params.y : ctx.y - params.y;
}

export function pie(
  _ctx: VariationContext,
  params: PieParams,
  out: Point3D,
  rand: () => number
): void {
  const slices = Math.abs(params.slices) < EPSILON ? 1.0 : params.slices;
  const sl = Math.floor(rand() * slices + 0.5);
  const angle =
    params.rotation + (TWO_PI * (sl + rand() * params.thickness)) / slices;
  const r = rand();
  out.x = r * Math.cos(angle);
  out.y = r * Math.sin(angle);
}

export function rectangles(
  ctx: VariationContext,
  params: RectanglesParams,
  out: Point3D
): void {
  if (Math.abs(params.x) < EPSILON) {
    out.x = ctx.x;
  } else {
    out.x = (2.0 * Math.floor(ctx.x / params.x) + 1.0) * params.x - ctx.x;
  }
  if (Math.abs(params.y) < EPSILON) {
    out.y = ctx.y;
  } else {
    out.y = (2.0 * Math.floor(ctx.y / params.y) + 1.0) * params.y - ctx.y;
  }
}

export function fan2(
  ctx: VariationContext,
  params: Fan2Params,
  out: Point3D
): void {
  const dx = Math.PI * params.x * params.x;
  if (dx < EPSILON) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const dx2 = 0.5 * dx;
  const dy = params.y;
  let angle = Math.atan2(ctx.x, ctx.y);
  const t = angle + dy - dx * Math.trunc((angle + dy) / dx);
  angle = t > dx2 ? angle - dx2 : angle + dx2;
  out.x = ctx.r * Math.sin(angle);
  out.y = ctx.r * Math.cos(angle);
}

export function rings2(
  ctx: VariationContext,
  params: Rings2Params,
  out: Point3D
): void {
  const p = params.val * params.val;
  if (p < EPSILON || ctx.r < EPSILON) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const t =
    ctx.r - 2.0 * p * Math.trunc((ctx.r + p) / (2.0 * p)) + ctx.r * (1.0 - p);
  const scale = t / ctx.r;
  out.x = ctx.x * scale;
  out.y = ctx.y * scale;
}

export function perspective(
  ctx: VariationContext,
  params: PerspectiveParams,
  out: Point3D
): void {
  const halfPiAngle = params.angle * (Math.PI * 0.5);
  const vsin = Math.sin(halfPiAngle);
  const vfcos = params.dist * Math.cos(halfPiAngle);
  const denom = params.dist - ctx.y * vsin;
  if (Math.abs(denom) < EPSILON) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const invDenom = 1.0 / denom;
  out.x = params.dist * ctx.x * invDenom;
  out.y = vfcos * ctx.y * invDenom;
}

export function bwraps(
  ctx: VariationContext,
  params: BwrapsParams,
  out: Point3D
): void {
  const cellsize = params.cellsize;
  if (Math.abs(cellsize) < EPSILON) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const radius = 0.5 * (cellsize / (1.0 + params.space * params.space));
  if (Math.abs(radius) < EPSILON) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const g2 = (params.gain * params.gain) / (Math.abs(radius) + EPSILON) + 1e-6;
  let maxBubble = g2 * Math.abs(radius);
  if (maxBubble > 2.0) {
    maxBubble = 1.0;
  } else {
    maxBubble *= 1.0 / (maxBubble * maxBubble * 0.25 + 1.0);
  }
  const r2 = radius * radius;
  const rfactor = Math.abs(radius) / Math.max(EPSILON, maxBubble);

  const cx = (Math.floor(ctx.x / cellsize) + 0.5) * cellsize;
  const cy = (Math.floor(ctx.y / cellsize) + 0.5) * cellsize;
  let lx = ctx.x - cx;
  let ly = ctx.y - cy;

  if (lx * lx + ly * ly > r2) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }

  lx *= g2;
  ly *= g2;
  const scale = rfactor / ((lx * lx + ly * ly) * 0.25 + 1.0);
  out.x = cx + lx * scale;
  out.y = cy + ly * scale;
}

function computeHypertileMetrics(pRaw: number, qRaw: number): {
  p: number;
  pa: number;
  r: number;
} | null {
  const p = Math.max(1, Math.round(pRaw));
  const q = Math.max(1, Math.round(qRaw));
  const pa = TWO_PI / p;
  const qa = TWO_PI / q;
  const denom = Math.cos(pa) + Math.cos(qa);
  if (denom <= EPSILON) {
    return null;
  }
  const r2 = 1.0 - (Math.cos(pa) - 1.0) / denom;
  if (!Number.isFinite(r2) || r2 <= EPSILON) {
    return null;
  }
  return { p, pa, r: 1.0 / Math.sqrt(r2) };
}

export function hypertile1(
  ctx: VariationContext,
  params: Hypertile1Params,
  out: Point3D,
  rand: () => number
): void {
  const metrics = computeHypertileMetrics(params.p, params.q);
  if (!metrics) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const angle = Math.floor(rand() * metrics.p) * metrics.pa;
  const re = metrics.r * Math.cos(angle);
  const im = metrics.r * Math.sin(angle);
  const a = ctx.x + re;
  const b = ctx.y - im;
  const c = re * ctx.x - im * ctx.y + 1.0;
  const d = re * ctx.y + im * ctx.x;
  const denom = c * c + d * d;
  if (denom < EPSILON) {
    out.x = 0.0;
    out.y = 0.0;
    return;
  }
  const invDenom = 1.0 / denom;
  out.x = (a * c + b * d) * invDenom;
  out.y = (b * c - a * d) * invDenom;
}

export function hypertile2(
  ctx: VariationContext,
  params: Hypertile2Params,
  out: Point3D,
  rand: () => number
): void {
  const metrics = computeHypertileMetrics(params.p, params.q);
  if (!metrics) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const a = ctx.x + metrics.r;
  const b = ctx.y;
  const c = metrics.r * ctx.x + 1.0;
  const d = metrics.r * ctx.y;
  const denom = c * c + d * d;
  if (denom < EPSILON) {
    out.x = 0.0;
    out.y = 0.0;
    return;
  }
  const invDenom = 1.0 / denom;
  const tx = (a * c + b * d) * invDenom;
  const ty = (b * c - a * d) * invDenom;
  const angle = Math.floor(rand() * metrics.p) * metrics.pa;
  const sina = Math.sin(angle);
  const cosa = Math.cos(angle);
  out.x = tx * cosa + ty * sina;
  out.y = ty * cosa - tx * sina;
}

export function crop(
  ctx: VariationContext,
  params: CropParams,
  out: Point3D,
  rand: () => number
): void {
  const xmin = Math.min(params.left, params.right);
  const xmax = Math.max(params.left, params.right);
  const ymin = Math.min(params.top, params.bottom);
  const ymax = Math.max(params.top, params.bottom);
  const w = (xmax - xmin) * 0.5 * params.scatter_area;
  const h = (ymax - ymin) * 0.5 * params.scatter_area;

  let x = ctx.x;
  let y = ctx.y;

  if (x < xmin || x > xmax || y < ymin || y > ymax) {
    if (Math.round(params.zero) !== 0) {
      out.x = 0.0;
      out.y = 0.0;
      return;
    }
    if (x < xmin) {
      x = xmin + rand() * w;
    } else if (x > xmax) {
      x = xmax - rand() * w;
    }
    if (y < ymin) {
      y = ymin + rand() * h;
    } else if (y > ymax) {
      y = ymax - rand() * h;
    }
  }

  out.x = x;
  out.y = y;
}

export function lazysusan(
  ctx: VariationContext,
  params: LazysusanParams,
  out: Point3D
): void {
  const xx = ctx.x - params.x;
  const yy = ctx.y + params.y;
  const rr = Math.sqrt(xx * xx + yy * yy);

  if (rr < 1.0) {
    const a = Math.atan2(yy, xx) + params.spin + params.twist * (1.0 - rr);
    out.x = rr * Math.cos(a) + params.x;
    out.y = rr * Math.sin(a) - params.y;
  } else {
    const scale = 1.0 + params.space / Math.max(rr, EPSILON);
    out.x = scale * xx + params.x;
    out.y = scale * yy - params.y;
  }
}

export function wedge(
  ctx: VariationContext,
  params: WedgeParams,
  out: Point3D
): void {
  const r = ctx.r;
  let a = ctx.theta + params.swirl * r;
  const c = Math.floor((params.count * a + Math.PI) / TWO_PI);
  const compFac = 1.0 - params.angle * params.count * (0.5 * INV_PI);
  a = a * compFac + c * params.angle;
  const rOut = r + params.hole;
  out.x = rOut * Math.cos(a);
  out.y = rOut * Math.sin(a);
}

export function wedgeJulia(
  ctx: VariationContext,
  params: WedgeJuliaParams,
  out: Point3D,
  rand: () => number
): void {
  const absPower = Math.abs(params.power);
  if (absPower < EPSILON || ctx.r2 < EPSILON) {
    out.x = 0.0;
    out.y = 0.0;
    return;
  }
  const cPower = (params.dist / params.power) * 0.5;
  const r = Math.pow(ctx.r2, cPower);
  if (!Number.isFinite(r)) {
    out.x = 0.0;
    out.y = 0.0;
    return;
  }
  const tRnd = Math.floor(rand() * absPower);
  let a = (ctx.theta + TWO_PI * tRnd) / params.power + params.swirl * r;
  const c = Math.floor((params.count * a + Math.PI) / TWO_PI);
  const compFac = 1.0 - params.angle * params.count * (0.5 * INV_PI);
  a = a * compFac + c * params.angle;
  const rOut = r + params.hole;
  out.x = rOut * Math.cos(a);
  out.y = rOut * Math.sin(a);
}

export function whorl(
  ctx: VariationContext,
  params: WhorlParams,
  out: Point3D
): void {
  const diff = 1.0 - ctx.r;
  if (Math.abs(diff) < EPSILON) {
    out.x = ctx.x;
    out.y = ctx.y;
    return;
  }
  const angle = ctx.theta + (ctx.r < 1.0 ? params.inside : params.outside) / diff;
  out.x = ctx.r * Math.cos(angle);
  out.y = ctx.r * Math.sin(angle);
}

export function auger(
  ctx: VariationContext,
  params: AugerParams,
  out: Point3D
): void {
  const s = Math.sin(params.freq * ctx.x);
  const t = Math.sin(params.freq * ctx.y);
  const dy = ctx.y + params.weight * (params.scale * s * 0.5 + Math.abs(ctx.y) * s);
  const dx = ctx.x + params.weight * (params.scale * t * 0.5 + Math.abs(ctx.x) * t);
  out.x = ctx.x + params.sym * (dx - ctx.x);
  out.y = dy;
}

export function flower(
  ctx: VariationContext,
  params: FlowerParams,
  out: Point3D,
  rand: () => number
): void {
  const theta = ctx.theta;
  const r = (rand() - params.holes) * Math.cos(params.petals * theta);
  out.x = r * Math.cos(theta);
  out.y = r * Math.sin(theta);
}

export function escher(
  ctx: VariationContext,
  params: EscherParams,
  out: Point3D
): void {
  const lnr = 0.5 * Math.log(ctx.r2 + EPSILON);
  const seb = Math.sin(params.beta);
  const ceb = Math.cos(params.beta);
  const vc = 0.5 * (1.0 + ceb);
  const vd = 0.5 * seb;
  const m = Math.exp(vc * lnr - vd * ctx.theta);
  if (!Number.isFinite(m)) {
    out.x = 0.0;
    out.y = 0.0;
    return;
  }
  const n = vc * ctx.theta + vd * lnr;
  out.x = m * Math.cos(n);
  out.y = m * Math.sin(n);
}

export function flux(
  ctx: VariationContext,
  params: FluxParams,
  out: Point3D
): void {
  const xpw = ctx.x + 1.0;
  const xmw = ctx.x - 1.0;
  const num = Math.sqrt(ctx.y * ctx.y + xpw * xpw);
  const den = Math.max(EPSILON, Math.sqrt(ctx.y * ctx.y + xmw * xmw));
  const avgr = (2.0 + params.spread) * Math.sqrt(num / den);
  const avga = (Math.atan2(ctx.y, xmw) - Math.atan2(ctx.y, xpw)) * 0.5;
  out.x = avgr * Math.cos(avga);
  out.y = avgr * Math.sin(avga);
}

export const variationJulian: VariationFn = (ctx, out, params, rand) => {
  julian(ctx, params.julian, out, rand);
};

export const variationJuliascope: VariationFn = (ctx, out, params, rand) => {
  juliascope(ctx, params.juliascope, out, rand);
};

export const variationCurl: VariationFn = (ctx, out, params) => {
  curl(ctx, params.curl, out);
};

export const variationWaves2: VariationFn = (ctx, out, params) => {
  waves2(ctx, params.waves2, out);
};

export const variationNgon: VariationFn = (ctx, out, params) => {
  ngon(ctx, params.ngon, out);
};

export const variationMobius: VariationFn = (ctx, out, params) => {
  mobius(ctx, params.mobius, out);
};

export const variationSplits: VariationFn = (ctx, out, params) => {
  splits(ctx, params.splits, out);
};

export const variationPie: VariationFn = (ctx, out, params, rand) => {
  pie(ctx, params.pie, out, rand);
};

export const variationRectangles: VariationFn = (ctx, out, params) => {
  rectangles(ctx, params.rectangles, out);
};

export const variationFan2: VariationFn = (ctx, out, params) => {
  fan2(ctx, params.fan2, out);
};

export const variationRings2: VariationFn = (ctx, out, params) => {
  rings2(ctx, params.rings2, out);
};

export const variationPerspective: VariationFn = (ctx, out, params) => {
  perspective(ctx, params.perspective, out);
};

export const variationBwraps: VariationFn = (ctx, out, params) => {
  bwraps(ctx, params.bwraps, out);
};

export const variationHypertile1: VariationFn = (ctx, out, params, rand) => {
  hypertile1(ctx, params.hypertile1, out, rand);
};

export const variationHypertile2: VariationFn = (ctx, out, params, rand) => {
  hypertile2(ctx, params.hypertile2, out, rand);
};

export const variationCrop: VariationFn = (ctx, out, params, rand) => {
  crop(ctx, params.crop, out, rand);
};

export const variationLazysusan: VariationFn = (ctx, out, params) => {
  lazysusan(ctx, params.lazysusan, out);
};

export const variationWedge: VariationFn = (ctx, out, params) => {
  wedge(ctx, params.wedge, out);
};

export const variationWedgeJulia: VariationFn = (ctx, out, params, rand) => {
  wedgeJulia(ctx, params.wedge_julia, out, rand);
};

export const variationWhorl: VariationFn = (ctx, out, params) => {
  whorl(ctx, params.whorl, out);
};

export const variationAuger: VariationFn = (ctx, out, params) => {
  auger(ctx, params.auger, out);
};

export const variationFlower: VariationFn = (ctx, out, params, rand) => {
  flower(ctx, params.flower, out, rand);
};

export const variationEscher: VariationFn = (ctx, out, params) => {
  escher(ctx, params.escher, out);
};

export const variationFlux: VariationFn = (ctx, out, params) => {
  flux(ctx, params.flux, out);
};

export function curl3d(ctx: VariationContext, params: Curl3dParams, out: Point3D): void {
  const cx = params.c1;
  const cy = params.c2;
  const cz = params.c3;
  const r2 = ctx.r2 + ctx.z * ctx.z;
  const c2 = cx * cx + cy * cy + cz * cz;
  const denom = r2 * c2 + 2.0 * (cx * ctx.x - cy * ctx.y + cz * ctx.z) + 1.0;
  if (denom < EPSILON) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return;
  }
  const invDenom = 1.0 / denom;
  out.x = (ctx.x + cx * r2) * invDenom;
  out.y = (ctx.y - cy * r2) * invDenom;
  out.z = (ctx.z + cz * r2) * invDenom;
}

export const variationZTranslate: VariationFn = (_ctx, out) => {
  out.x = 0;
  out.y = 0;
  out.z = 1;
};

export const variationZScale: VariationFn = (ctx, out) => {
  out.x = 0;
  out.y = 0;
  out.z = ctx.z;
};

export const variationZCone: VariationFn = (ctx, out) => {
  out.x = 0;
  out.y = 0;
  out.z = ctx.r;
};

export const variationFlatten: VariationFn = (_ctx, out) => {
  out.x = 0;
  out.y = 0;
  out.z = 0;
};

export const variationHemisphere: VariationFn = (ctx, out) => {
  const inv = 1 / Math.sqrt(ctx.r2 + 1);
  out.x = ctx.x * inv;
  out.y = ctx.y * inv;
  out.z = inv;
};

export const variationCurl3d: VariationFn = (ctx, out, params) => {
  curl3d(ctx, params.curl3d, out);
};

export function bubble3d(ctx: VariationContext, out: Point3D): void {
  const r2 = ctx.r2 + ctx.z * ctx.z;
  const t = 1.0 / (r2 * 0.25 + 1.0);
  out.x = t * ctx.x;
  out.y = t * ctx.y;
  out.z = t * ctx.z - 0.5;
}

export function torus3d(ctx: VariationContext, params: Torus3dParams, out: Point3D): void {
  const phi = ctx.theta;
  const theta = ctx.r * Math.PI;
  const ring = params.majorRadius + params.minorRadius * Math.cos(theta);
  out.x = ring * Math.cos(phi);
  out.y = ring * Math.sin(phi);
  out.z = params.minorRadius * Math.sin(theta);
}

export function julian3d(
  ctx: VariationContext,
  params: Julian3dParams,
  out: Point3D,
  rand: () => number
): void {
  const absPower = Math.abs(params.power);
  const r3d2 = ctx.r2 + ctx.z * ctx.z;
  if (absPower < EPSILON || r3d2 < EPSILON) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return;
  }
  const cPower = (params.dist / params.power) * 0.5;
  const k = Math.floor(rand() * absPower);
  const t = (ctx.theta + TWO_PI * k) / params.power;
  const rScaled = Math.pow(r3d2, cPower);
  const r3d = Math.sqrt(r3d2);
  out.x = rScaled * Math.cos(t);
  out.y = rScaled * Math.sin(t);
  out.z = params.zpower * (ctx.z / r3d) * rScaled;
}

export function waves2_3d(
  ctx: VariationContext,
  params: Waves2_3dParams,
  out: Point3D
): void {
  out.x = ctx.x + params.scalex * Math.sin(ctx.y * params.freqx);
  out.y = ctx.y + params.scaley * Math.sin(ctx.z * params.freqy);
  out.z = ctx.z + params.scalez * Math.sin(ctx.x * params.freqz);
}

export function splits3d(
  ctx: VariationContext,
  params: Splits3dParams,
  out: Point3D
): void {
  out.x = ctx.x >= 0 ? ctx.x + params.x : ctx.x - params.x;
  out.y = ctx.y >= 0 ? ctx.y + params.y : ctx.y - params.y;
  out.z = ctx.z >= 0 ? ctx.z + params.z : ctx.z - params.z;
}

export function rotateX3d(point: Point3D, weight: number): void {
  const angle = weight * Math.PI;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const ry = point.y * cosA - point.z * sinA;
  const rz = point.y * sinA + point.z * cosA;
  point.y = ry;
  point.z = rz;
}

export function rotateY3d(point: Point3D, weight: number): void {
  const angle = weight * Math.PI;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const rx = point.x * cosA + point.z * sinA;
  const rz = -point.x * sinA + point.z * cosA;
  point.x = rx;
  point.z = rz;
}

export const variationBubble3d: VariationFn = (ctx, out) => {
  bubble3d(ctx, out);
};

export const variationTorus3d: VariationFn = (ctx, out, params) => {
  torus3d(ctx, params.torus3d, out);
};

export const variationJulian3d: VariationFn = (ctx, out, params, rand) => {
  julian3d(ctx, params.julian3d, out, rand);
};

export const variationWaves2_3d: VariationFn = (ctx, out, params) => {
  waves2_3d(ctx, params.waves2_3d, out);
};

export const variationSplits3d: VariationFn = (ctx, out, params) => {
  splits3d(ctx, params.splits3d, out);
};

export const variationPostRotateX: VariationFn = (ctx, out) => {
  out.x = ctx.x;
  out.y = ctx.y;
  out.z = ctx.z;
};

export const variationPostRotateY: VariationFn = (ctx, out) => {
  out.x = ctx.x;
  out.y = ctx.y;
  out.z = ctx.z;
};

export const variationSubflame: VariationFn = (ctx, out) => {
  out.x = ctx.x;
  out.y = ctx.y;
  out.z = ctx.z;
};

export const VARIATION_CATEGORIES: readonly VariationCategory[] = [
  'Classic',
  'Polar & Radial',
  'Trig & Wave',
  'Blur & Fractal',
  '3D',
  'Parameterized',
];

export const VARIATION_DEFINITIONS: readonly VariationDefinition[] = [
  { id: 'linear', label: 'Linear', category: 'Classic', parameterized: false, fn: variationLinear },
  { id: 'sinusoidal', label: 'Sinusoidal', category: 'Trig & Wave', parameterized: false, fn: variationSinusoidal },
  { id: 'spherical', label: 'Spherical', category: 'Classic', parameterized: false, fn: variationSpherical },
  { id: 'swirl', label: 'Swirl', category: 'Classic', parameterized: false, fn: variationSwirl },
  { id: 'julia', label: 'Julia', category: 'Blur & Fractal', parameterized: false, fn: variationJulia },
  { id: 'bubble', label: 'Bubble', category: 'Classic', parameterized: false, fn: variationBubble },
  { id: 'eyefish', label: 'Eyefish', category: 'Classic', parameterized: false, fn: variationEyefish },
  { id: 'horseshoe', label: 'Horseshoe', category: 'Classic', parameterized: false, fn: variationHorseshoe },
  { id: 'spiral', label: 'Spiral', category: 'Polar & Radial', parameterized: false, fn: variationSpiral },
  { id: 'diamond', label: 'Diamond', category: 'Polar & Radial', parameterized: false, fn: variationDiamond },
  { id: 'polar', label: 'Polar', category: 'Polar & Radial', parameterized: false, fn: variationPolar },
  { id: 'handkerchief', label: 'Handkerchief', category: 'Polar & Radial', parameterized: false, fn: variationHandkerchief },
  { id: 'heart', label: 'Heart', category: 'Polar & Radial', parameterized: false, fn: variationHeart },
  { id: 'disc', label: 'Disc', category: 'Polar & Radial', parameterized: false, fn: variationDisc },
  { id: 'hyperbolic', label: 'Hyperbolic', category: 'Polar & Radial', parameterized: false, fn: variationHyperbolic },
  { id: 'ex', label: 'Ex', category: 'Polar & Radial', parameterized: false, fn: variationEx },
  { id: 'fisheye', label: 'Fisheye', category: 'Classic', parameterized: false, fn: variationFisheye },
  { id: 'exponential', label: 'Exponential', category: 'Trig & Wave', parameterized: false, fn: variationExponential },
  { id: 'cosine', label: 'Cosine', category: 'Trig & Wave', parameterized: false, fn: variationCosine },
  { id: 'cross', label: 'Cross', category: 'Classic', parameterized: false, fn: variationCross },
  { id: 'tangent', label: 'Tangent', category: 'Trig & Wave', parameterized: false, fn: variationTangent },
  { id: 'blur', label: 'Blur', category: 'Blur & Fractal', parameterized: false, fn: variationBlur },
  { id: 'gaussian', label: 'Gaussian', category: 'Blur & Fractal', parameterized: false, fn: variationGaussian },
  { id: 'glynnia', label: 'Glynnia', category: 'Blur & Fractal', parameterized: false, fn: variationGlynnia },
  { id: 'loonie', label: 'Loonie', category: 'Polar & Radial', parameterized: false, fn: variationLoonie },
  { id: 'scry', label: 'Scry', category: 'Polar & Radial', parameterized: false, fn: variationScry },
  { id: 'bent', label: 'Bent', category: 'Classic', parameterized: false, fn: variationBent },
  { id: 'square', label: 'Square', category: 'Blur & Fractal', parameterized: false, fn: variationSquare },
  { id: 'blade', label: 'Blade', category: 'Polar & Radial', parameterized: false, fn: variationBlade },
  { id: 'rays', label: 'Rays', category: 'Trig & Wave', parameterized: false, fn: variationRays },
  { id: 'twintrian', label: 'Twintrian', category: 'Blur & Fractal', parameterized: false, fn: variationTwintrian },
  { id: 'popcorn', label: 'Popcorn', category: 'Trig & Wave', parameterized: false, fn: variationPopcorn },
  { id: 'elliptic', label: 'Elliptic', category: 'Polar & Radial', parameterized: false, fn: variationElliptic },
  { id: 'boarders', label: 'Boarders', category: 'Blur & Fractal', parameterized: false, fn: variationBoarders },
  { id: 'secant', label: 'Secant', category: 'Trig & Wave', parameterized: false, fn: variationSecant },
  { id: 'arch', label: 'Arch', category: 'Trig & Wave', parameterized: false, fn: variationArch },
  { id: 'julian', label: 'Julian', category: 'Parameterized', parameterized: true, fn: variationJulian },
  { id: 'juliascope', label: 'Juliascope', category: 'Parameterized', parameterized: true, fn: variationJuliascope },
  { id: 'curl', label: 'Curl', category: 'Parameterized', parameterized: true, fn: variationCurl },
  { id: 'waves2', label: 'Waves2', category: 'Parameterized', parameterized: true, fn: variationWaves2 },
  { id: 'ngon', label: 'Ngon', category: 'Parameterized', parameterized: true, fn: variationNgon },
  { id: 'mobius', label: 'Mobius', category: 'Parameterized', parameterized: true, fn: variationMobius },
  { id: 'splits', label: 'Splits', category: 'Parameterized', parameterized: true, fn: variationSplits },
  { id: 'pie', label: 'Pie', category: 'Parameterized', parameterized: true, fn: variationPie },
  { id: 'rectangles', label: 'Rectangles', category: 'Parameterized', parameterized: true, fn: variationRectangles },
  { id: 'fan2', label: 'Fan2', category: 'Parameterized', parameterized: true, fn: variationFan2 },
  { id: 'rings2', label: 'Rings2', category: 'Parameterized', parameterized: true, fn: variationRings2 },
  { id: 'perspective', label: 'Perspective', category: 'Parameterized', parameterized: true, fn: variationPerspective },
  { id: 'bwraps', label: 'BWraps', category: 'Parameterized', parameterized: true, fn: variationBwraps },
  { id: 'hypertile1', label: 'Hypertile 1', category: 'Parameterized', parameterized: true, fn: variationHypertile1 },
  { id: 'hypertile2', label: 'Hypertile 2', category: 'Parameterized', parameterized: true, fn: variationHypertile2 },
  { id: 'crop', label: 'Crop', category: 'Parameterized', parameterized: true, fn: variationCrop },
  { id: 'lazysusan', label: 'LazySusan', category: 'Parameterized', parameterized: true, fn: variationLazysusan },
  { id: 'wedge', label: 'Wedge', category: 'Parameterized', parameterized: true, fn: variationWedge },
  { id: 'wedge_julia', label: 'Wedge Julia', category: 'Parameterized', parameterized: true, fn: variationWedgeJulia },
  { id: 'whorl', label: 'Whorl', category: 'Parameterized', parameterized: true, fn: variationWhorl },
  { id: 'auger', label: 'Auger', category: 'Parameterized', parameterized: true, fn: variationAuger },
  { id: 'flower', label: 'Flower', category: 'Parameterized', parameterized: true, fn: variationFlower },
  { id: 'escher', label: 'Escher', category: 'Parameterized', parameterized: true, fn: variationEscher },
  { id: 'flux', label: 'Flux', category: 'Parameterized', parameterized: true, fn: variationFlux },
  { id: 'ztranslate', label: 'ZTranslate', category: '3D', parameterized: false, fn: variationZTranslate },
  { id: 'zscale', label: 'ZScale', category: '3D', parameterized: false, fn: variationZScale },
  { id: 'zcone', label: 'ZCone', category: '3D', parameterized: false, fn: variationZCone },
  { id: 'flatten', label: 'Flatten', category: '3D', parameterized: false, fn: variationFlatten },
  { id: 'hemisphere', label: 'Hemisphere', category: '3D', parameterized: false, fn: variationHemisphere },
  { id: 'curl3d', label: 'Curl3D', category: '3D', parameterized: true, fn: variationCurl3d },
  { id: 'bubble3d', label: 'Bubble3D', category: '3D', parameterized: false, fn: variationBubble3d },
  { id: 'torus3d', label: 'Torus3D', category: '3D', parameterized: true, fn: variationTorus3d },
  { id: 'julian3d', label: 'Julian3D', category: '3D', parameterized: true, fn: variationJulian3d },
  { id: 'waves2_3d', label: 'Waves2 3D', category: '3D', parameterized: true, fn: variationWaves2_3d },
  { id: 'splits3d', label: 'Splits3D', category: '3D', parameterized: true, fn: variationSplits3d },
  { id: 'post_rotate_x', label: 'Post Rotate X', category: '3D', parameterized: false, fn: variationPostRotateX },
  { id: 'post_rotate_y', label: 'Post Rotate Y', category: '3D', parameterized: false, fn: variationPostRotateY },
  { id: 'subflame', label: 'SubFlame', category: 'Blur & Fractal', parameterized: false, fn: variationSubflame },
] as const;

export const VARIATION_MAP: Record<VariationId, VariationFn> = {
  linear: variationLinear,
  sinusoidal: variationSinusoidal,
  spherical: variationSpherical,
  swirl: variationSwirl,
  julia: variationJulia,
  bubble: variationBubble,
  eyefish: variationEyefish,
  horseshoe: variationHorseshoe,
  spiral: variationSpiral,
  diamond: variationDiamond,
  polar: variationPolar,
  handkerchief: variationHandkerchief,
  heart: variationHeart,
  disc: variationDisc,
  hyperbolic: variationHyperbolic,
  ex: variationEx,
  fisheye: variationFisheye,
  exponential: variationExponential,
  cosine: variationCosine,
  cross: variationCross,
  tangent: variationTangent,
  blur: variationBlur,
  gaussian: variationGaussian,
  glynnia: variationGlynnia,
  loonie: variationLoonie,
  scry: variationScry,
  bent: variationBent,
  square: variationSquare,
  blade: variationBlade,
  rays: variationRays,
  twintrian: variationTwintrian,
  popcorn: variationPopcorn,
  elliptic: variationElliptic,
  boarders: variationBoarders,
  secant: variationSecant,
  arch: variationArch,
  julian: variationJulian,
  juliascope: variationJuliascope,
  curl: variationCurl,
  waves2: variationWaves2,
  ngon: variationNgon,
  mobius: variationMobius,
  splits: variationSplits,
  pie: variationPie,
  rectangles: variationRectangles,
  fan2: variationFan2,
  rings2: variationRings2,
  perspective: variationPerspective,
  bwraps: variationBwraps,
  hypertile1: variationHypertile1,
  hypertile2: variationHypertile2,
  crop: variationCrop,
  lazysusan: variationLazysusan,
  wedge: variationWedge,
  wedge_julia: variationWedgeJulia,
  whorl: variationWhorl,
  auger: variationAuger,
  flower: variationFlower,
  escher: variationEscher,
  flux: variationFlux,
  ztranslate: variationZTranslate,
  zscale: variationZScale,
  zcone: variationZCone,
  flatten: variationFlatten,
  hemisphere: variationHemisphere,
  curl3d: variationCurl3d,
  bubble3d: variationBubble3d,
  torus3d: variationTorus3d,
  julian3d: variationJulian3d,
  waves2_3d: variationWaves2_3d,
  splits3d: variationSplits3d,
  post_rotate_x: variationPostRotateX,
  post_rotate_y: variationPostRotateY,
  subflame: variationSubflame,
};

export function createZeroVariationWeights(): VariationWeights {
  return {
    linear: 0,
    sinusoidal: 0,
    spherical: 0,
    swirl: 0,
    julia: 0,
    bubble: 0,
    eyefish: 0,
    horseshoe: 0,
    spiral: 0,
    diamond: 0,
    polar: 0,
    handkerchief: 0,
    heart: 0,
    disc: 0,
    hyperbolic: 0,
    ex: 0,
    fisheye: 0,
    exponential: 0,
    cosine: 0,
    cross: 0,
    tangent: 0,
    blur: 0,
    gaussian: 0,
    glynnia: 0,
    loonie: 0,
    scry: 0,
    bent: 0,
    square: 0,
    blade: 0,
    rays: 0,
    twintrian: 0,
    popcorn: 0,
    elliptic: 0,
    boarders: 0,
    secant: 0,
    arch: 0,
    julian: 0,
    juliascope: 0,
    curl: 0,
    waves2: 0,
    ngon: 0,
    mobius: 0,
    splits: 0,
    pie: 0,
    rectangles: 0,
    fan2: 0,
    rings2: 0,
    perspective: 0,
    bwraps: 0,
    hypertile1: 0,
    hypertile2: 0,
    crop: 0,
    lazysusan: 0,
    wedge: 0,
    wedge_julia: 0,
    whorl: 0,
    auger: 0,
    flower: 0,
    escher: 0,
    flux: 0,
    ztranslate: 0,
    zscale: 0,
    zcone: 0,
    flatten: 0,
    hemisphere: 0,
    curl3d: 0,
    bubble3d: 0,
    torus3d: 0,
    julian3d: 0,
    waves2_3d: 0,
    splits3d: 0,
    post_rotate_x: 0,
    post_rotate_y: 0,
    subflame: 0,
  };
}

export function createDefaultVariationWeights(
  overrides?: Partial<VariationWeights>
): VariationWeights {
  return {
    ...createZeroVariationWeights(),
    linear: 1,
    ...overrides,
  };
}

export function createIdentityAffine(): AffineMatrix {
  return {
    a: 1,
    b: 0,
    c: 0,
    d: 0,
    e: 1,
    f: 0,
  };
}
