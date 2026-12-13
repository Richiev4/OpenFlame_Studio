import type {
  AffineMatrix,
  Camera,
  FlamePreset,
  GradientStop,
  ParameterizedVariationId,
  ToneMapping,
  Transform,
  VariationId,
  VariationParams,
  VariationWeights,
} from '../types/flame';
import {
  buildGradientLUT,
  clamp01,
  GRADIENT_PRESETS,
  normalizeGradientStops,
  rgbToHex,
} from './gradient';
import {
  cloneVariationParams,
  createDefaultVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  VARIATION_DEFINITIONS,
  VARIATION_PARAM_SPECS,
} from './variations';

const DEFAULT_XML_WIDTH = 800;
const DEFAULT_XML_HEIGHT = 600;
const DEFAULT_XML_HALF_MIN_DIM = Math.min(DEFAULT_XML_WIDTH, DEFAULT_XML_HEIGHT) * 0.5;

const VARIATION_ATTR_ALIASES: Readonly<Record<string, VariationId>> = {
  linear: 'linear',
  linear3d: 'linear',
  sinusoidal: 'sinusoidal',
  spherical: 'spherical',
  swirl: 'swirl',
  julia: 'julia',
  bubble: 'bubble',
  eyefish: 'eyefish',
  horseshoe: 'horseshoe',
  spiral: 'spiral',
  diamond: 'diamond',
  polar: 'polar',
  handkerchief: 'handkerchief',
  heart: 'heart',
  disc: 'disc',
  hyperbolic: 'hyperbolic',
  ex: 'ex',
  fisheye: 'fisheye',
  exponential: 'exponential',
  cosine: 'cosine',
  cross: 'cross',
  tangent: 'tangent',
  blur: 'blur',
  gaussian: 'gaussian',
  gaussian_blur: 'gaussian',
  glynnia: 'glynnia',
  loonie: 'loonie',
  scry: 'scry',
  bent: 'bent',
  square: 'square',
  blade: 'blade',
  rays: 'rays',
  twintrian: 'twintrian',
  popcorn: 'popcorn',
  julian: 'julian',
  juliascope: 'juliascope',
  curl: 'curl',
  waves2: 'waves2',
  ngon: 'ngon',
  mobius: 'mobius',
  splits: 'splits',
  pie: 'pie',
  rectangles: 'rectangles',
  fan2: 'fan2',
  rings2: 'rings2',
  perspective: 'perspective',
  bwraps: 'bwraps',
  bwraps7: 'bwraps',
  hypertile1: 'hypertile1',
  hypertile2: 'hypertile2',
  elliptic: 'elliptic',
  crop: 'crop',
  lazysusan: 'lazysusan',
  boarders: 'boarders',
  wedge: 'wedge',
  wedge_julia: 'wedge_julia',
  whorl: 'whorl',
  auger: 'auger',
  flower: 'flower',
  escher: 'escher',
  secant: 'secant',
  secant2: 'secant',
  arch: 'arch',
  flux: 'flux',
  ztranslate: 'ztranslate',
  zscale: 'zscale',
  zcone: 'zcone',
  zblur: 'zblur',
  flatten: 'flatten',
  hemisphere: 'hemisphere',
  spherical3d: 'spherical3d',
  curl3d: 'curl3d',
  bubble3d: 'bubble3d',
  torus3d: 'torus3d',
  julian3d: 'julian3d',
  juliascope3d: 'juliascope3d',
  juliascope3dc: 'juliascope3d',
  julia3dz: 'julia3dz',
  julia3d: 'julia3dz',
  mandelbulb: 'mandelbulb',
  menger_sponge: 'menger_sponge',
  menger: 'menger_sponge',
  sierpinski3d: 'sierpinski3d',
  sierpinski_3d: 'sierpinski3d',
  supershape3d: 'supershape3d',
  supershape: 'supershape3d',
  helix3d: 'helix3d',
  helix: 'helix3d',
  mobius_strip: 'mobius_strip',
  mobiusstrip: 'mobius_strip',
  primitives3d: 'primitives3d',
  primitives_wf: 'primitives3d',
  waves2_3d: 'waves2_3d',
  splits3d: 'splits3d',
  pre_rotate_x: 'pre_rotate_x',
  pre_rotate_y: 'pre_rotate_y',
  pre_ztranslate: 'pre_ztranslate',
  pre_zscale: 'pre_zscale',
  pre_flatten: 'pre_flatten',
  post_rotate_x: 'post_rotate_x',
  post_rotate_y: 'post_rotate_y',
  post_ztranslate: 'post_ztranslate',
  post_zscale: 'post_zscale',
  post_flatten: 'post_flatten',
};

const SERIALIZE_VARIATION_ATTR_NAMES: Partial<Record<VariationId, string>> = {
  gaussian: 'gaussian_blur',
};

const SERIALIZE_PARAM_ATTR_NAMES: Partial<Record<string, string>> = {
  torus3d_majorRadius: 'torus3d_major_radius',
  torus3d_minorRadius: 'torus3d_minor_radius',
};

interface ParamAttrBinding {
  variationId: ParameterizedVariationId;
  paramKey: string;
}

const PARAM_ATTR_BINDINGS: Readonly<Record<string, ParamAttrBinding>> = {
  julian_power: { variationId: 'julian', paramKey: 'power' },
  julian_dist: { variationId: 'julian', paramKey: 'dist' },
  juliascope_power: { variationId: 'juliascope', paramKey: 'power' },
  juliascope_dist: { variationId: 'juliascope', paramKey: 'dist' },
  curl_c1: { variationId: 'curl', paramKey: 'c1' },
  curl_c2: { variationId: 'curl', paramKey: 'c2' },
  curl3d_c1: { variationId: 'curl3d', paramKey: 'c1' },
  curl3d_c2: { variationId: 'curl3d', paramKey: 'c2' },
  curl3d_c3: { variationId: 'curl3d', paramKey: 'c3' },
  curl3d_cx: { variationId: 'curl3d', paramKey: 'c1' },
  curl3d_cy: { variationId: 'curl3d', paramKey: 'c2' },
  curl3d_cz: { variationId: 'curl3d', paramKey: 'c3' },
  waves2_freqx: { variationId: 'waves2', paramKey: 'freqx' },
  waves2_freqy: { variationId: 'waves2', paramKey: 'freqy' },
  waves2_scalex: { variationId: 'waves2', paramKey: 'scalex' },
  waves2_scaley: { variationId: 'waves2', paramKey: 'scaley' },
  ngon_power: { variationId: 'ngon', paramKey: 'power' },
  ngon_sides: { variationId: 'ngon', paramKey: 'sides' },
  ngon_corners: { variationId: 'ngon', paramKey: 'corners' },
  ngon_circle: { variationId: 'ngon', paramKey: 'circle' },
  mobius_re_a: { variationId: 'mobius', paramKey: 're_a' },
  mobius_im_a: { variationId: 'mobius', paramKey: 'im_a' },
  mobius_re_b: { variationId: 'mobius', paramKey: 're_b' },
  mobius_im_b: { variationId: 'mobius', paramKey: 'im_b' },
  mobius_re_c: { variationId: 'mobius', paramKey: 're_c' },
  mobius_im_c: { variationId: 'mobius', paramKey: 'im_c' },
  mobius_re_d: { variationId: 'mobius', paramKey: 're_d' },
  mobius_im_d: { variationId: 'mobius', paramKey: 'im_d' },
  splits_x: { variationId: 'splits', paramKey: 'x' },
  splits_y: { variationId: 'splits', paramKey: 'y' },
  pie_slices: { variationId: 'pie', paramKey: 'slices' },
  pie_rotation: { variationId: 'pie', paramKey: 'rotation' },
  pie_thickness: { variationId: 'pie', paramKey: 'thickness' },
  rectangles_x: { variationId: 'rectangles', paramKey: 'x' },
  rectangles_y: { variationId: 'rectangles', paramKey: 'y' },
  fan2_x: { variationId: 'fan2', paramKey: 'x' },
  fan2_y: { variationId: 'fan2', paramKey: 'y' },
  rings2_val: { variationId: 'rings2', paramKey: 'val' },
  perspective_angle: { variationId: 'perspective', paramKey: 'angle' },
  perspective_dist: { variationId: 'perspective', paramKey: 'dist' },
  bwraps_cellsize: { variationId: 'bwraps', paramKey: 'cellsize' },
  bwraps_space: { variationId: 'bwraps', paramKey: 'space' },
  bwraps_gain: { variationId: 'bwraps', paramKey: 'gain' },
  bwraps7_cellsize: { variationId: 'bwraps', paramKey: 'cellsize' },
  bwraps7_space: { variationId: 'bwraps', paramKey: 'space' },
  bwraps7_gain: { variationId: 'bwraps', paramKey: 'gain' },
  hypertile1_p: { variationId: 'hypertile1', paramKey: 'p' },
  hypertile1_q: { variationId: 'hypertile1', paramKey: 'q' },
  hypertile2_p: { variationId: 'hypertile2', paramKey: 'p' },
  hypertile2_q: { variationId: 'hypertile2', paramKey: 'q' },
  crop_left: { variationId: 'crop', paramKey: 'left' },
  crop_top: { variationId: 'crop', paramKey: 'top' },
  crop_right: { variationId: 'crop', paramKey: 'right' },
  crop_bottom: { variationId: 'crop', paramKey: 'bottom' },
  crop_scatter_area: { variationId: 'crop', paramKey: 'scatter_area' },
  crop_zero: { variationId: 'crop', paramKey: 'zero' },
  lazysusan_space: { variationId: 'lazysusan', paramKey: 'space' },
  lazysusan_twist: { variationId: 'lazysusan', paramKey: 'twist' },
  lazysusan_spin: { variationId: 'lazysusan', paramKey: 'spin' },
  lazysusan_x: { variationId: 'lazysusan', paramKey: 'x' },
  lazysusan_y: { variationId: 'lazysusan', paramKey: 'y' },
  wedge_angle: { variationId: 'wedge', paramKey: 'angle' },
  wedge_hole: { variationId: 'wedge', paramKey: 'hole' },
  wedge_count: { variationId: 'wedge', paramKey: 'count' },
  wedge_swirl: { variationId: 'wedge', paramKey: 'swirl' },
  wedge_julia_angle: { variationId: 'wedge_julia', paramKey: 'angle' },
  wedge_julia_hole: { variationId: 'wedge_julia', paramKey: 'hole' },
  wedge_julia_count: { variationId: 'wedge_julia', paramKey: 'count' },
  wedge_julia_swirl: { variationId: 'wedge_julia', paramKey: 'swirl' },
  wedge_julia_power: { variationId: 'wedge_julia', paramKey: 'power' },
  wedge_julia_dist: { variationId: 'wedge_julia', paramKey: 'dist' },
  whorl_inside: { variationId: 'whorl', paramKey: 'inside' },
  whorl_outside: { variationId: 'whorl', paramKey: 'outside' },
  auger_sym: { variationId: 'auger', paramKey: 'sym' },
  auger_weight: { variationId: 'auger', paramKey: 'weight' },
  auger_freq: { variationId: 'auger', paramKey: 'freq' },
  auger_scale: { variationId: 'auger', paramKey: 'scale' },
  flower_petals: { variationId: 'flower', paramKey: 'petals' },
  flower_holes: { variationId: 'flower', paramKey: 'holes' },
  escher_beta: { variationId: 'escher', paramKey: 'beta' },
  flux_spread: { variationId: 'flux', paramKey: 'spread' },
  torus3d_major_radius: { variationId: 'torus3d', paramKey: 'majorRadius' },
  torus3d_minor_radius: { variationId: 'torus3d', paramKey: 'minorRadius' },
  torus3d_majorradius: { variationId: 'torus3d', paramKey: 'majorRadius' },
  torus3d_minorradius: { variationId: 'torus3d', paramKey: 'minorRadius' },
  julian3d_power: { variationId: 'julian3d', paramKey: 'power' },
  julian3d_dist: { variationId: 'julian3d', paramKey: 'dist' },
  julian3d_zpower: { variationId: 'julian3d', paramKey: 'zpower' },
  juliascope3d_power: { variationId: 'juliascope3d', paramKey: 'power' },
  juliascope3d_dist: { variationId: 'juliascope3d', paramKey: 'dist' },
  juliascope3d_zpower: { variationId: 'juliascope3d', paramKey: 'zpower' },
  juliascope3dc_power: { variationId: 'juliascope3d', paramKey: 'power' },
  juliascope3dc_dist: { variationId: 'juliascope3d', paramKey: 'dist' },
  juliascope3dc_zpower: { variationId: 'juliascope3d', paramKey: 'zpower' },
  julia3dz_power: { variationId: 'julia3dz', paramKey: 'power' },
  julia3d_power: { variationId: 'julia3dz', paramKey: 'power' },
  mandelbulb_power: { variationId: 'mandelbulb', paramKey: 'power' },
  mandelbulb_iterations: { variationId: 'mandelbulb', paramKey: 'iterations' },
  menger_sponge_scale: { variationId: 'menger_sponge', paramKey: 'scale' },
  menger_scale: { variationId: 'menger_sponge', paramKey: 'scale' },
  sierpinski3d_scale: { variationId: 'sierpinski3d', paramKey: 'scale' },
  sierpinski_3d_scale: { variationId: 'sierpinski3d', paramKey: 'scale' },
  supershape3d_m: { variationId: 'supershape3d', paramKey: 'm' },
  supershape3d_n1: { variationId: 'supershape3d', paramKey: 'n1' },
  supershape3d_n2: { variationId: 'supershape3d', paramKey: 'n2' },
  supershape3d_n3: { variationId: 'supershape3d', paramKey: 'n3' },
  supershape3d_radius: { variationId: 'supershape3d', paramKey: 'radius' },
  supershape_m: { variationId: 'supershape3d', paramKey: 'm' },
  supershape_n1: { variationId: 'supershape3d', paramKey: 'n1' },
  supershape_n2: { variationId: 'supershape3d', paramKey: 'n2' },
  supershape_n3: { variationId: 'supershape3d', paramKey: 'n3' },
  supershape_radius: { variationId: 'supershape3d', paramKey: 'radius' },
  helix3d_radius: { variationId: 'helix3d', paramKey: 'radius' },
  helix3d_turns: { variationId: 'helix3d', paramKey: 'turns' },
  helix3d_pitch: { variationId: 'helix3d', paramKey: 'pitch' },
  helix_radius: { variationId: 'helix3d', paramKey: 'radius' },
  helix_turns: { variationId: 'helix3d', paramKey: 'turns' },
  helix_pitch: { variationId: 'helix3d', paramKey: 'pitch' },
  mobius_strip_radius: { variationId: 'mobius_strip', paramKey: 'radius' },
  mobius_strip_width: { variationId: 'mobius_strip', paramKey: 'width' },
  mobius_strip_twist: { variationId: 'mobius_strip', paramKey: 'twist' },
  primitives3d_shape: { variationId: 'primitives3d', paramKey: 'shape' },
  primitives3d_size: { variationId: 'primitives3d', paramKey: 'size' },
  primitives3d_hollow: { variationId: 'primitives3d', paramKey: 'hollow' },
  primitives_wf_shape: { variationId: 'primitives3d', paramKey: 'shape' },
  primitives_wf_size: { variationId: 'primitives3d', paramKey: 'size' },
  waves2_3d_freqx: { variationId: 'waves2_3d', paramKey: 'freqx' },
  waves2_3d_freqy: { variationId: 'waves2_3d', paramKey: 'freqy' },
  waves2_3d_freqz: { variationId: 'waves2_3d', paramKey: 'freqz' },
  waves2_3d_scalex: { variationId: 'waves2_3d', paramKey: 'scalex' },
  waves2_3d_scaley: { variationId: 'waves2_3d', paramKey: 'scaley' },
  waves2_3d_scalez: { variationId: 'waves2_3d', paramKey: 'scalez' },
  splits3d_x: { variationId: 'splits3d', paramKey: 'x' },
  splits3d_y: { variationId: 'splits3d', paramKey: 'y' },
  splits3d_z: { variationId: 'splits3d', paramKey: 'z' },
};

function parseFiniteFloat(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const parsed = Number.parseFloat(raw.trim());
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseNumberList(raw: string | null): number[] {
  if (!raw) return [];
  return raw
    .trim()
    .split(/[\s,]+/)
    .filter((token) => token.length > 0)
    .map((token) => Number.parseFloat(token));
}

function parseAffineAttribute(raw: string | null): AffineMatrix | null {
  const nums = parseNumberList(raw);
  if (nums.length < 6 || nums.slice(0, 6).some((n) => !Number.isFinite(n))) {
    return null;
  }
  return {
    a: nums[0],
    d: nums[1],
    b: nums[2],
    e: nums[3],
    c: nums[4],
    f: nums[5],
  };
}

function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function parseCamera(flameEl: Element): Camera {
  const centerNums = parseNumberList(flameEl.getAttribute('center'));
  const x = centerNums.length >= 1 && Number.isFinite(centerNums[0]) ? centerNums[0] : 0;
  const y = centerNums.length >= 2 && Number.isFinite(centerNums[1]) ? centerNums[1] : 0;

  const sizeNums = parseNumberList(flameEl.getAttribute('size'));
  const hasValidSize =
    sizeNums.length >= 2 &&
    Number.isFinite(sizeNums[0]) &&
    Number.isFinite(sizeNums[1]) &&
    sizeNums[0] > 0 &&
    sizeNums[1] > 0;

  const rawScale = parseFiniteFloat(flameEl.getAttribute('scale'), NaN);
  let zoom = 0.65;
  if (Number.isFinite(rawScale) && rawScale > 0) {
    if (hasValidSize) {
      const halfMinDim = Math.min(sizeNums[0], sizeNums[1]) * 0.5;
      zoom = rawScale / halfMinDim;
    } else if (rawScale > 10) {
      zoom = rawScale / DEFAULT_XML_HALF_MIN_DIM;
    } else {
      zoom = rawScale;
    }
  }

  const rotateDegrees = parseFiniteFloat(flameEl.getAttribute('rotate'), 0);
  const rotation = (rotateDegrees * Math.PI) / 180;
  const camPitchRad = parseFiniteFloat(flameEl.getAttribute('cam_pitch'), 0);
  const camYawRad = parseFiniteFloat(flameEl.getAttribute('cam_yaw'), 0);
  const camBankRad = parseFiniteFloat(flameEl.getAttribute('cam_bank'), 0);
  const camPitch = clampRange((camPitchRad * 180) / Math.PI, -180, 180);
  const camYaw = clampRange((camYawRad * 180) / Math.PI, -180, 180);
  const camBank = clampRange((camBankRad * 180) / Math.PI, -180, 180);
  const camZ = clampRange(parseFiniteFloat(flameEl.getAttribute('cam_z'), 0), -3, 3);
  const camPerspective = clampRange(
    parseFiniteFloat(flameEl.getAttribute('cam_perspective'), 0),
    0,
    1
  );
  const camDOF = clampRange(parseFiniteFloat(flameEl.getAttribute('cam_dof'), 0), 0, 1);
  const camZFocus = clampRange(parseFiniteFloat(flameEl.getAttribute('cam_zpos'), 0), -3, 3);
  const rawShape = flameEl.getAttribute('cam_dof_shape')?.trim().toLowerCase();
  const camDOFShape =
    rawShape === 'polygon' ||
    rawShape === 'ring' ||
    rawShape === 'star' ||
    rawShape === 'heart'
      ? rawShape
      : 'circle';
  const camDOFSides = Math.round(
    clampRange(parseFiniteFloat(flameEl.getAttribute('cam_dof_sides'), 6), 3, 12)
  );
  const camDOFExponent = clampRange(
    parseFiniteFloat(flameEl.getAttribute('cam_dof_exponent'), 2),
    0.5,
    4
  );

  return {
    x,
    y,
    zoom: clampRange(zoom, 0.05, 40),
    rotation,
    camPitch,
    camYaw,
    camBank,
    camZ,
    camPerspective,
    camDOF,
    camZFocus,
    camDOFShape,
    camDOFSides,
    camDOFExponent,
  };
}

function parseToneMapping(flameEl: Element): ToneMapping {
  const gamma = clampRange(parseFiniteFloat(flameEl.getAttribute('gamma'), 2.2), 0.5, 5);
  const brightness = clampRange(
    parseFiniteFloat(flameEl.getAttribute('brightness'), 4.5),
    0.5,
    20
  );
  const vibrancy = clamp01(parseFiniteFloat(flameEl.getAttribute('vibrancy'), 0.75));
  return { gamma, brightness, vibrancy };
}

function parseXform(xformEl: Element, index: number, seedPrefix: string): Transform {
  const coefs = parseAffineAttribute(xformEl.getAttribute('coefs')) ?? createIdentityAffine();
  const postAttr = xformEl.getAttribute('post');
  const parsedPost = parseAffineAttribute(postAttr);
  const postTransformEnabled = parsedPost !== null;

  const weight = Math.max(0.01, parseFiniteFloat(xformEl.getAttribute('weight'), 0.5));
  const colorIndex = clamp01(parseFiniteFloat(xformEl.getAttribute('color'), 0.5));
  const colorSpeed = clampRange(parseFiniteFloat(xformEl.getAttribute('symmetry'), 0), -1, 1);

  const variationWeights: VariationWeights = createZeroVariationWeights();
  const variationParams: VariationParams = createDefaultVariationParams();
  let linearExplicitlySet = false;
  let hasAnyVariation = false;

  for (const attr of Array.from(xformEl.attributes)) {
    const key = attr.name.trim().toLowerCase();
    const numeric = Number.parseFloat(attr.value.trim());
    if (!Number.isFinite(numeric)) continue;

    const paramBinding = PARAM_ATTR_BINDINGS[key];
    if (paramBinding) {
      const group = variationParams[paramBinding.variationId] as unknown as Record<string, number>;
      group[paramBinding.paramKey] = numeric;
      continue;
    }

    const mappedVariation = VARIATION_ATTR_ALIASES[key];
    if (mappedVariation) {
      if (key === 'linear') {
        linearExplicitlySet = true;
        variationWeights.linear = numeric;
      } else if (key === 'linear3d') {
        if (!linearExplicitlySet) {
          variationWeights.linear = numeric;
        }
      } else {
        variationWeights[mappedVariation] = numeric;
      }
      if (numeric !== 0) {
        hasAnyVariation = true;
      }
    }
  }

  if (!hasAnyVariation) {
    variationWeights.linear = 1;
  }

  const rawName = xformEl.getAttribute('name')?.trim();
  const name = rawName && rawName.length > 0 ? rawName.slice(0, 60) : undefined;

  return {
    id: `${seedPrefix}-tx-${index + 1}`,
    name,
    ...coefs,
    weight,
    colorIndex,
    colorSpeed,
    variationWeights,
    variationParams,
    postTransform: parsedPost ?? undefined,
    postTransformEnabled,
  };
}

function reducePaletteToStops(palette: ReadonlyArray<[number, number, number]>): GradientStop[] {
  const count = palette.length;
  if (count === 0) {
    return normalizeGradientStops(GRADIENT_PRESETS[0].stops);
  }
  if (count === 1) {
    const hex = rgbToHex(palette[0][0], palette[0][1], palette[0][2]);
    return [
      { position: 0, color: hex },
      { position: 1, color: hex },
    ];
  }

  const maxStops = 10;
  const minIndexGap = Math.max(1, Math.floor(count / 24));
  const selectedIndices: number[] = [0, count - 1];

  while (selectedIndices.length < maxStops) {
    let bestIdx = -1;
    let bestErr = -1;

    for (let s = 0; s < selectedIndices.length - 1; s++) {
      const leftIdx = selectedIndices[s];
      const rightIdx = selectedIndices[s + 1];
      const span = rightIdx - leftIdx;
      if (span < minIndexGap * 2) continue;

      const leftRgb = palette[leftIdx];
      const rightRgb = palette[rightIdx];

      for (let i = leftIdx + minIndexGap; i <= rightIdx - minIndexGap; i++) {
        const t = (i - leftIdx) / span;
        const expR = leftRgb[0] + (rightRgb[0] - leftRgb[0]) * t;
        const expG = leftRgb[1] + (rightRgb[1] - leftRgb[1]) * t;
        const expB = leftRgb[2] + (rightRgb[2] - leftRgb[2]) * t;
        const cur = palette[i];
        const dr = cur[0] - expR;
        const dg = cur[1] - expG;
        const db = cur[2] - expB;
        const err = Math.sqrt(dr * dr + dg * dg + db * db);
        if (err > bestErr) {
          bestErr = err;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1 || bestErr < 10) {
      break;
    }

    selectedIndices.push(bestIdx);
    selectedIndices.sort((a, b) => a - b);
  }

  const denom = count - 1;
  return normalizeGradientStops(
    selectedIndices.map((idx) => {
      const [r, g, b] = palette[idx];
      return {
        position: Number((idx / denom).toFixed(4)),
        color: rgbToHex(r, g, b),
      };
    })
  );
}

function parsePaletteFromFlame(flameEl: Element): GradientStop[] {
  const directChildren = Array.from(flameEl.children);
  const colorEls = directChildren.filter((el) => el.tagName.toLowerCase() === 'color');

  if (colorEls.length > 0) {
    const entries: Array<{ index: number; rgb: [number, number, number] }> = [];
    for (const colorEl of colorEls) {
      const idx = Math.round(parseFiniteFloat(colorEl.getAttribute('index'), NaN));
      const rgbNums = parseNumberList(colorEl.getAttribute('rgb'));
      if (
        !Number.isFinite(idx) ||
        idx < 0 ||
        idx > 255 ||
        rgbNums.length < 3 ||
        rgbNums.slice(0, 3).some((n) => !Number.isFinite(n))
      ) {
        continue;
      }
      entries.push({
        index: idx,
        rgb: [
          clampRange(Math.round(rgbNums[0]), 0, 255),
          clampRange(Math.round(rgbNums[1]), 0, 255),
          clampRange(Math.round(rgbNums[2]), 0, 255),
        ],
      });
    }

    if (entries.length > 0) {
      entries.sort((a, b) => a.index - b.index);
      if (entries.length <= 12) {
        const stops = entries.map((entry) => ({
          position: Number((entry.index / 255).toFixed(4)),
          color: rgbToHex(entry.rgb[0], entry.rgb[1], entry.rgb[2]),
        }));
        return normalizeGradientStops(stops);
      }

      const palette: Array<[number, number, number]> = new Array(256);
      for (let i = 0; i < 256; i++) {
        if (i <= entries[0].index) {
          palette[i] = entries[0].rgb;
          continue;
        }
        const last = entries[entries.length - 1];
        if (i >= last.index) {
          palette[i] = last.rgb;
          continue;
        }
        let left = entries[0];
        let right = last;
        for (let j = 0; j < entries.length - 1; j++) {
          if (i >= entries[j].index && i <= entries[j + 1].index) {
            left = entries[j];
            right = entries[j + 1];
            break;
          }
        }
        const span = right.index - left.index;
        const t = span > 0 ? (i - left.index) / span : 0;
        palette[i] = [
          Math.round(left.rgb[0] + (right.rgb[0] - left.rgb[0]) * t),
          Math.round(left.rgb[1] + (right.rgb[1] - left.rgb[1]) * t),
          Math.round(left.rgb[2] + (right.rgb[2] - left.rgb[2]) * t),
        ];
      }

      return reducePaletteToStops(palette);
    }
  }

  const paletteEl = directChildren.find((el) => el.tagName.toLowerCase() === 'palette');
  if (paletteEl) {
    const rawHex = (paletteEl.textContent ?? '').replace(/[^0-9a-fA-F]/g, '');
    const entryCount = Math.floor(rawHex.length / 6);
    if (entryCount > 0) {
      const palette: Array<[number, number, number]> = [];
      for (let i = 0; i < entryCount; i++) {
        const offset = i * 6;
        const r = Number.parseInt(rawHex.slice(offset, offset + 2), 16);
        const g = Number.parseInt(rawHex.slice(offset + 2, offset + 4), 16);
        const b = Number.parseInt(rawHex.slice(offset + 4, offset + 6), 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          palette.push([r, g, b]);
        }
      }
      if (palette.length > 0) {
        return reducePaletteToStops(palette);
      }
    }
  }

  return normalizeGradientStops(GRADIENT_PRESETS[0].stops);
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatXmlNumber(value: number, maxDecimals = 6): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(maxDecimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function parseFlameXml(xmlString: string): FlamePreset[] {
  const trimmed = xmlString.trim();
  if (trimmed.length === 0) {
    throw new Error('XML input is empty. Paste a <flame> block or select a .flame file.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'text/xml');
  const parserError = doc.getElementsByTagName('parsererror')[0];
  if (parserError) {
    const detail = parserError.textContent?.replace(/\s+/g, ' ').trim();
    throw new Error(
      detail ? `Malformed XML: ${detail}` : 'Malformed XML. Check for unclosed tags or invalid syntax.'
    );
  }

  const root = doc.documentElement;
  if (!root) {
    throw new Error('XML document does not contain a root element.');
  }

  let flameElements: Element[] = [];
  if (root.tagName.toLowerCase() === 'flame') {
    flameElements = [root];
  } else {
    flameElements = Array.from(doc.getElementsByTagName('*')).filter(
      (el) => el.tagName.toLowerCase() === 'flame'
    );
  }

  if (flameElements.length === 0) {
    throw new Error('No <flame> element found in XML.');
  }

  const timestamp = Date.now();
  const presets: FlamePreset[] = [];

  flameElements.forEach((flameEl, flameIndex) => {
    const xformEls = Array.from(flameEl.children).filter(
      (el) => el.tagName.toLowerCase() === 'xform'
    );
    if (xformEls.length === 0) {
      return;
    }

    const seedPrefix = `xml-${timestamp}-${flameIndex}`;
    const rawName = flameEl.getAttribute('name')?.trim();
    const name =
      rawName && rawName.length > 0
        ? rawName.slice(0, 64)
        : flameElements.length > 1
          ? `Imported Flame ${flameIndex + 1}`
          : 'Imported Flame';

    const transforms = xformEls.map((xformEl, txIndex) =>
      parseXform(xformEl, txIndex, seedPrefix)
    );
    const finalXformEls = Array.from(flameEl.children).filter(
      (el) => el.tagName.toLowerCase() === 'finalxform'
    );
    const finalTransforms: Transform[] = finalXformEls.map((finalXformEl, fxIndex) => {
      const enabledAttr = finalXformEl.getAttribute('enabled')?.trim().toLowerCase();
      const enabled = enabledAttr !== '0' && enabledAttr !== 'false';
      const rawFxName = finalXformEl.getAttribute('name')?.trim();
      return {
        ...parseXform(finalXformEl, fxIndex, `${seedPrefix}-fx`),
        id: `${seedPrefix}-fx-${fxIndex + 1}`,
        name: rawFxName && rawFxName.length > 0 ? rawFxName.slice(0, 60) : undefined,
        enabled,
      };
    });

    presets.push({
      id: seedPrefix,
      name,
      transforms,
      finalTransforms,
      camera: parseCamera(flameEl),
      toneMapping: parseToneMapping(flameEl),
      gradientStops: parsePaletteFromFlame(flameEl),
      transparentBackground: false,
    });
  });

  if (presets.length === 0) {
    throw new Error('Found <flame> element(s), but none contained valid <xform> transforms.');
  }

  return presets;
}

export function serializeFlameXml(preset: FlamePreset): string {
  const safeName = escapeXmlAttr(preset.name.trim() || 'Untitled Flame');
  const scale = preset.camera.zoom * DEFAULT_XML_HALF_MIN_DIM;
  const rotateDeg = (preset.camera.rotation * 180) / Math.PI;
  const camPitchDeg = preset.camera.camPitch ?? preset.camPitch ?? 0;
  const camYawDeg = preset.camera.camYaw ?? preset.camYaw ?? 0;
  const camBankDeg = preset.camera.camBank ?? preset.camBank ?? 0;
  const camZ = preset.camera.camZ ?? preset.camZ ?? 0;
  const camPerspective = preset.camera.camPerspective ?? preset.camPerspective ?? 0;
  const camDOF = preset.camera.camDOF ?? preset.camDOF ?? 0;
  const camZFocus = preset.camera.camZFocus ?? preset.camZFocus ?? 0;
  const camDOFShape = preset.camera.camDOFShape ?? preset.camDOFShape ?? 'circle';
  const camDOFSides = preset.camera.camDOFSides ?? preset.camDOFSides ?? 6;
  const camDOFExponent = preset.camera.camDOFExponent ?? preset.camDOFExponent ?? 2;

  const flameAttrs = [
    `name="${safeName}"`,
    `version="OpenFlame Studio"`,
    `size="${DEFAULT_XML_WIDTH} ${DEFAULT_XML_HEIGHT}"`,
    `center="${formatXmlNumber(preset.camera.x)} ${formatXmlNumber(preset.camera.y)}"`,
    `scale="${formatXmlNumber(scale, 4)}"`,
    `rotate="${formatXmlNumber(rotateDeg, 4)}"`,
    `cam_pitch="${formatXmlNumber((camPitchDeg * Math.PI) / 180, 6)}"`,
    `cam_yaw="${formatXmlNumber((camYawDeg * Math.PI) / 180, 6)}"`,
    `cam_bank="${formatXmlNumber((camBankDeg * Math.PI) / 180, 6)}"`,
    `cam_z="${formatXmlNumber(camZ, 4)}"`,
    `cam_perspective="${formatXmlNumber(camPerspective, 4)}"`,
    `cam_dof="${formatXmlNumber(camDOF, 4)}"`,
    `cam_zpos="${formatXmlNumber(camZFocus, 4)}"`,
    `cam_dof_shape="${camDOFShape}"`,
    `cam_dof_sides="${Math.round(camDOFSides)}"`,
    `cam_dof_exponent="${formatXmlNumber(camDOFExponent, 2)}"`,
    `oversample="1"`,
    `filter="0.4"`,
    `quality="100"`,
    `background="0 0 0"`,
    `brightness="${formatXmlNumber(preset.toneMapping.brightness, 4)}"`,
    `gamma="${formatXmlNumber(preset.toneMapping.gamma, 4)}"`,
    `vibrancy="${formatXmlNumber(preset.toneMapping.vibrancy, 4)}"`,
  ];

  const lines: string[] = [
    `<flames name="${safeName}">`,
    `  <flame ${flameAttrs.join(' ')}>`,
  ];

  for (const tx of preset.transforms) {
    const xformAttrs: string[] = [
      `weight="${formatXmlNumber(tx.weight)}"`,
      `color="${formatXmlNumber(clamp01(tx.colorIndex))}"`,
      `symmetry="${formatXmlNumber(clampRange(tx.colorSpeed ?? 0.5, -1, 1))}"`,
    ];

    const txName = tx.name?.trim();
    if (txName && txName.length > 0) {
      xformAttrs.push(`name="${escapeXmlAttr(txName)}"`);
    }

    const params = cloneVariationParams(tx.variationParams);
    for (const def of VARIATION_DEFINITIONS) {
      const weight = tx.variationWeights[def.id];
      if (!Number.isFinite(weight) || weight === 0) continue;

      const attrName = SERIALIZE_VARIATION_ATTR_NAMES[def.id] ?? def.id;
      xformAttrs.push(`${attrName}="${formatXmlNumber(weight)}"`);

      if (def.parameterized) {
        const paramId = def.id as ParameterizedVariationId;
        const specs = VARIATION_PARAM_SPECS[paramId];
        const group = params[paramId] as unknown as Record<string, number>;
        for (const spec of specs) {
          const val = group[spec.key];
          if (Number.isFinite(val)) {
            const rawAttr = `${paramId}_${spec.key}`;
            const paramAttrName = SERIALIZE_PARAM_ATTR_NAMES[rawAttr] ?? rawAttr;
            xformAttrs.push(`${paramAttrName}="${formatXmlNumber(val)}"`);
          }
        }
      }
    }

    xformAttrs.push(
      `coefs="${[tx.a, tx.d, tx.b, tx.e, tx.c, tx.f].map((v) => formatXmlNumber(v)).join(' ')}"`
    );

    if (tx.postTransformEnabled && tx.postTransform) {
      const p = tx.postTransform;
      xformAttrs.push(
        `post="${[p.a, p.d, p.b, p.e, p.c, p.f].map((v) => formatXmlNumber(v)).join(' ')}"`
      );
    }

    lines.push(`    <xform ${xformAttrs.join(' ')} />`);
  }

  for (const fx of preset.finalTransforms) {
    if (fx.enabled === false) continue;

    const fxAttrs: string[] = [
      `color="${formatXmlNumber(clamp01(fx.colorIndex))}"`,
      `symmetry="${formatXmlNumber(clampRange(fx.colorSpeed ?? 0.5, -1, 1))}"`,
    ];

    const fxName = fx.name?.trim();
    if (fxName && fxName.length > 0) {
      fxAttrs.push(`name="${escapeXmlAttr(fxName)}"`);
    }

    const fxParams = cloneVariationParams(fx.variationParams);
    for (const def of VARIATION_DEFINITIONS) {
      const weight = fx.variationWeights[def.id];
      if (!Number.isFinite(weight) || weight === 0) continue;

      const attrName = SERIALIZE_VARIATION_ATTR_NAMES[def.id] ?? def.id;
      fxAttrs.push(`${attrName}="${formatXmlNumber(weight)}"`);

      if (def.parameterized) {
        const paramId = def.id as ParameterizedVariationId;
        const specs = VARIATION_PARAM_SPECS[paramId];
        const group = fxParams[paramId] as unknown as Record<string, number>;
        for (const spec of specs) {
          const val = group[spec.key];
          if (Number.isFinite(val)) {
            const rawAttr = `${paramId}_${spec.key}`;
            const paramAttrName = SERIALIZE_PARAM_ATTR_NAMES[rawAttr] ?? rawAttr;
            fxAttrs.push(`${paramAttrName}="${formatXmlNumber(val)}"`);
          }
        }
      }
    }

    fxAttrs.push(
      `coefs="${[fx.a, fx.d, fx.b, fx.e, fx.c, fx.f].map((v) => formatXmlNumber(v)).join(' ')}"`
    );

    if (fx.postTransformEnabled && fx.postTransform) {
      const p = fx.postTransform;
      fxAttrs.push(
        `post="${[p.a, p.d, p.b, p.e, p.c, p.f].map((v) => formatXmlNumber(v)).join(' ')}"`
      );
    }

    lines.push(`    <finalxform ${fxAttrs.join(' ')} />`);
  }

  const lut = buildGradientLUT(preset.gradientStops);
  for (let i = 0; i < 256; i++) {
    const base = i * 3;
    lines.push(`    <color index="${i}" rgb="${lut[base]} ${lut[base + 1]} ${lut[base + 2]}" />`);
  }

  lines.push('  </flame>');
  lines.push('</flames>');

  return lines.join('\n');
}
