import type { SubFlameColorMode, Transform, VariationId, VariationParams } from '../../types/flame';
import { buildGradientLUT } from '../gradient';
import {
  cloneVariationParams,
  createIdentityAffine,
  VARIATION_DEFINITIONS,
} from '../variations';

// Numeric opcodes for all 82 active non-modifier GPU variations
// (the 10 pre_*/post_* 3D modifiers are handled in pre/post stages and
// depth-1 'subflame' is evaluated inline in the GPU chaos compute shader,
// making all 93 variations GPU-supported).
export const GPU_VARIATION_OPCODES: Partial<Record<VariationId, number>> = {
  linear: 0,
  sinusoidal: 1,
  spherical: 2,
  swirl: 3,
  julia: 4,
  bubble: 5,
  eyefish: 6,
  horseshoe: 7,
  spiral: 8,
  diamond: 9,
  polar: 10,
  handkerchief: 11,
  heart: 12,
  disc: 13,
  hyperbolic: 14,
  ex: 15,
  fisheye: 16,
  exponential: 17,
  cosine: 18,
  cross: 19,
  tangent: 20,
  blur: 21,
  gaussian: 22,
  glynnia: 23,
  loonie: 24,
  scry: 25,
  bent: 26,
  square: 27,
  blade: 28,
  rays: 29,
  twintrian: 30,
  popcorn: 31,
  elliptic: 32,
  boarders: 33,
  secant: 34,
  arch: 35,
  julian: 36,
  juliascope: 37,
  curl: 38,
  waves2: 39,
  ngon: 40,
  mobius: 41,
  splits: 42,
  pie: 43,
  rectangles: 44,
  fan2: 45,
  rings2: 46,
  perspective: 47,
  bwraps: 48,
  hypertile1: 49,
  hypertile2: 50,
  crop: 51,
  lazysusan: 52,
  wedge: 53,
  wedge_julia: 54,
  whorl: 55,
  auger: 56,
  flower: 57,
  escher: 58,
  flux: 59,
  ztranslate: 60,
  zscale: 61,
  zcone: 62,
  zblur: 63,
  flatten: 64,
  hemisphere: 65,
  spherical3d: 66,
  curl3d: 67,
  bubble3d: 68,
  torus3d: 69,
  julian3d: 70,
  juliascope3d: 71,
  julia3dz: 72,
  mandelbulb: 73,
  menger_sponge: 74,
  sierpinski3d: 75,
  supershape3d: 76,
  helix3d: 77,
  mobius_strip: 78,
  primitives3d: 79,
  waves2_3d: 80,
  splits3d: 81,
};

export function hasSubflameTransform(
  transforms: readonly Transform[],
  finalTransforms: readonly Transform[]
): boolean {
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    if (t.weight <= 0) continue;
    const sw = t.variationWeights?.subflame ?? 0;
    if (sw !== 0 && Number.isFinite(sw) && t.subflameConfig) {
      return true;
    }
  }
  for (let i = 0; i < finalTransforms.length; i++) {
    const t = finalTransforms[i];
    if (t.enabled === false) continue;
    const sw = t.variationWeights?.subflame ?? 0;
    if (sw !== 0 && Number.isFinite(sw) && t.subflameConfig) {
      return true;
    }
  }
  return false;
}

export interface PackedGPUTransforms {
  transformData: ArrayBuffer;
  varEntryData: ArrayBuffer;
  paramData: Float32Array;
  regularCount: number;
  finalCount: number;
  totalWeight: number;
  activeOpcodes: number[];
  hasSubflame: boolean;
  subflameCount: number;
  useDirectRgb: boolean;
  subflameGradientLUTs: Uint8ClampedArray[];
  signature: string;
}

// 32 floats/u32s = 128 bytes per transform (16-byte aligned)
export const GPU_TRANSFORM_STRIDE_WORDS = 32;
// 4 words = 16 bytes per variation entry
export const GPU_VAR_ENTRY_STRIDE_WORDS = 4;

// Bit flags in TransformGPU.flags
export const TX_FLAG_POST_TRANSFORM = 1 << 0;
export const TX_FLAG_PRE_FLATTEN = 1 << 1;
export const TX_FLAG_PRE_ZSCALE = 1 << 2;
export const TX_FLAG_POST_ZSCALE = 1 << 3;
export const TX_FLAG_FLATTEN = 1 << 4;

function pushVariationParams(
  id: VariationId,
  params: VariationParams,
  out: number[]
): number {
  const offset = out.length;
  switch (id) {
    case 'julian':
      out.push(params.julian.power, params.julian.dist);
      return offset;
    case 'juliascope':
      out.push(params.juliascope.power, params.juliascope.dist);
      return offset;
    case 'curl':
      out.push(params.curl.c1, params.curl.c2);
      return offset;
    case 'waves2':
      out.push(
        params.waves2.freqx,
        params.waves2.freqy,
        params.waves2.scalex,
        params.waves2.scaley
      );
      return offset;
    case 'ngon':
      out.push(
        params.ngon.power,
        params.ngon.sides,
        params.ngon.corners,
        params.ngon.circle
      );
      return offset;
    case 'mobius':
      out.push(
        params.mobius.re_a,
        params.mobius.im_a,
        params.mobius.re_b,
        params.mobius.im_b,
        params.mobius.re_c,
        params.mobius.im_c,
        params.mobius.re_d,
        params.mobius.im_d
      );
      return offset;
    case 'splits':
      out.push(params.splits.x, params.splits.y);
      return offset;
    case 'pie':
      out.push(params.pie.slices, params.pie.rotation, params.pie.thickness);
      return offset;
    case 'rectangles':
      out.push(params.rectangles.x, params.rectangles.y);
      return offset;
    case 'fan2':
      out.push(params.fan2.x, params.fan2.y);
      return offset;
    case 'rings2':
      out.push(params.rings2.val);
      return offset;
    case 'perspective':
      out.push(params.perspective.angle, params.perspective.dist);
      return offset;
    case 'bwraps':
      out.push(params.bwraps.cellsize, params.bwraps.space, params.bwraps.gain);
      return offset;
    case 'hypertile1':
      out.push(params.hypertile1.p, params.hypertile1.q);
      return offset;
    case 'hypertile2':
      out.push(params.hypertile2.p, params.hypertile2.q);
      return offset;
    case 'crop':
      out.push(
        params.crop.left,
        params.crop.top,
        params.crop.right,
        params.crop.bottom,
        params.crop.scatter_area,
        params.crop.zero
      );
      return offset;
    case 'lazysusan':
      out.push(
        params.lazysusan.space,
        params.lazysusan.twist,
        params.lazysusan.spin,
        params.lazysusan.x,
        params.lazysusan.y
      );
      return offset;
    case 'wedge':
      out.push(
        params.wedge.angle,
        params.wedge.hole,
        params.wedge.count,
        params.wedge.swirl
      );
      return offset;
    case 'wedge_julia':
      out.push(
        params.wedge_julia.angle,
        params.wedge_julia.hole,
        params.wedge_julia.count,
        params.wedge_julia.swirl,
        params.wedge_julia.power,
        params.wedge_julia.dist
      );
      return offset;
    case 'whorl':
      out.push(params.whorl.inside, params.whorl.outside);
      return offset;
    case 'auger':
      out.push(
        params.auger.sym,
        params.auger.weight,
        params.auger.freq,
        params.auger.scale
      );
      return offset;
    case 'flower':
      out.push(params.flower.petals, params.flower.holes);
      return offset;
    case 'escher':
      out.push(params.escher.beta);
      return offset;
    case 'flux':
      out.push(params.flux.spread);
      return offset;
    case 'curl3d':
      out.push(params.curl3d.c1, params.curl3d.c2, params.curl3d.c3);
      return offset;
    case 'torus3d':
      out.push(params.torus3d.majorRadius, params.torus3d.minorRadius);
      return offset;
    case 'julian3d':
      out.push(params.julian3d.power, params.julian3d.dist, params.julian3d.zpower);
      return offset;
    case 'juliascope3d':
      out.push(
        params.juliascope3d.power,
        params.juliascope3d.dist,
        params.juliascope3d.zpower
      );
      return offset;
    case 'julia3dz':
      out.push(params.julia3dz.power);
      return offset;
    case 'mandelbulb':
      out.push(params.mandelbulb.power, params.mandelbulb.iterations);
      return offset;
    case 'menger_sponge':
      out.push(params.menger_sponge.scale);
      return offset;
    case 'sierpinski3d':
      out.push(params.sierpinski3d.scale);
      return offset;
    case 'supershape3d':
      out.push(
        params.supershape3d.m,
        params.supershape3d.n1,
        params.supershape3d.n2,
        params.supershape3d.n3,
        params.supershape3d.radius
      );
      return offset;
    case 'helix3d':
      out.push(params.helix3d.radius, params.helix3d.turns, params.helix3d.pitch);
      return offset;
    case 'mobius_strip':
      out.push(
        params.mobius_strip.radius,
        params.mobius_strip.width,
        params.mobius_strip.twist
      );
      return offset;
    case 'primitives3d':
      out.push(
        params.primitives3d.shape,
        params.primitives3d.size,
        params.primitives3d.hollow
      );
      return offset;
    case 'waves2_3d':
      out.push(
        params.waves2_3d.freqx,
        params.waves2_3d.freqy,
        params.waves2_3d.freqz,
        params.waves2_3d.scalex,
        params.waves2_3d.scaley,
        params.waves2_3d.scalez
      );
      return offset;
    case 'splits3d':
      out.push(params.splits3d.x, params.splits3d.y, params.splits3d.z);
      return offset;
    default:
      return 0;
  }
}

export const SUBFLAME_NONE_OFFSET = 0xffffffff;

interface PendingSubFlameChild {
  subIdx: number;
  parentCombinedIndex: number;
  subWeight: number;
  childRegular: Transform[];
  childFinal: Transform[];
  childTotalWeight: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  colorModeCode: number;
  gradientLUT: Uint8ClampedArray;
}

export function packTransformsForGPU(
  transforms: readonly Transform[],
  finalTransforms: readonly Transform[]
): PackedGPUTransforms {
  const regularList: Transform[] = [];
  let totalWeight = 0;
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    if (t.weight > 0 && Number.isFinite(t.weight)) {
      regularList.push(t);
      totalWeight += t.weight;
    }
  }

  const finalList: Transform[] = [];
  for (let i = 0; i < finalTransforms.length; i++) {
    const t = finalTransforms[i];
    if (t.enabled !== false) {
      finalList.push(t);
    }
  }

  const parentCombined = [...regularList, ...finalList];
  const pendingSubs: PendingSubFlameChild[] = [];
  const subflameGradientLUTs: Uint8ClampedArray[] = [];
  let useDirectRgb = false;

  // Discover active depth-1 SubFlame children on parent regular and final transforms
  for (let i = 0; i < parentCombined.length; i++) {
    const t = parentCombined[i];
    const sw = t.variationWeights?.subflame ?? 0;
    if (sw === 0 || !Number.isFinite(sw) || !t.subflameConfig) continue;

    const cfg = t.subflameConfig;
    const preset = cfg.preset;
    const childRegular: Transform[] = [];
    let childTotalWeight = 0;
    for (let j = 0; j < preset.transforms.length; j++) {
      const ct = preset.transforms[j];
      if (ct.weight > 0 && Number.isFinite(ct.weight)) {
        childRegular.push(ct);
        childTotalWeight += ct.weight;
      }
    }
    if (childRegular.length === 0 || childTotalWeight <= 0) continue;

    const childFinal: Transform[] = [];
    const rawFinals = preset.finalTransforms ?? [];
    for (let j = 0; j < rawFinals.length; j++) {
      const fx = rawFinals[j];
      if (fx.enabled !== false) {
        childFinal.push(fx);
      }
    }

    const colorMode: SubFlameColorMode =
      cfg.colorMode === 'parent' ||
      cfg.colorMode === 'subflame' ||
      cfg.colorMode === 'blend'
        ? cfg.colorMode
        : 'blend';
    const colorModeCode =
      colorMode === 'subflame' ? 1 : colorMode === 'blend' ? 2 : 0;
    if (colorModeCode !== 0) {
      useDirectRgb = true;
    }

    const scale = Number.isFinite(cfg.scale)
      ? Math.max(0.1, Math.min(3.0, cfg.scale))
      : 1.0;
    const offsetX = Number.isFinite(cfg.offsetX) ? cfg.offsetX : 0.0;
    const offsetY = Number.isFinite(cfg.offsetY) ? cfg.offsetY : 0.0;
    const gradientLUT = buildGradientLUT(preset.gradientStops);
    const subIdx = pendingSubs.length;

    subflameGradientLUTs.push(gradientLUT);
    pendingSubs.push({
      subIdx,
      parentCombinedIndex: i,
      subWeight: sw,
      childRegular,
      childFinal,
      childTotalWeight,
      scale,
      offsetX,
      offsetY,
      colorModeCode,
      gradientLUT,
    });
  }

  // Build flat transform array: [parentRegular..., parentFinal..., sub0Regular..., sub0Final..., ...]
  interface FlatTransformItem {
    tx: Transform;
    cumulativeWeight: number;
    subflameWeight: number;
    subflameMetaOffset: number;
  }

  const flatItems: FlatTransformItem[] = [];
  const varEntries: Array<{ opcode: number; weight: number; paramOffset: number }> = [];
  const paramsList: number[] = [];
  const opcodeSet = new Set<number>();

  let runningWeight = 0;
  for (let i = 0; i < parentCombined.length; i++) {
    const t = parentCombined[i];
    const isRegular = i < regularList.length;
    if (isRegular) {
      runningWeight += t.weight;
    }
    flatItems.push({
      tx: t,
      cumulativeWeight: isRegular ? runningWeight : 1.0,
      subflameWeight: 0,
      subflameMetaOffset: SUBFLAME_NONE_OFFSET,
    });
  }

  // Append SubFlame child transforms and link metadata back to parent transform
  for (let s = 0; s < pendingSubs.length; s++) {
    const sub = pendingSubs[s];
    const txStart = flatItems.length;
    const metaOffset = paramsList.length;

    // 10-float SubFlame descriptor packed into paramData
    paramsList.push(
      sub.subIdx,
      txStart,
      sub.childRegular.length,
      sub.childFinal.length,
      sub.childTotalWeight,
      sub.scale,
      sub.offsetX,
      sub.offsetY,
      sub.colorModeCode,
      1 + sub.subIdx // lutSlot (slot 0 is parent gradient LUT)
    );

    flatItems[sub.parentCombinedIndex].subflameWeight = sub.subWeight;
    flatItems[sub.parentCombinedIndex].subflameMetaOffset = metaOffset;

    let childRunning = 0;
    for (let j = 0; j < sub.childRegular.length; j++) {
      const ct = sub.childRegular[j];
      childRunning += ct.weight;
      flatItems.push({
        tx: ct,
        cumulativeWeight: childRunning,
        subflameWeight: 0,
        subflameMetaOffset: SUBFLAME_NONE_OFFSET,
      });
    }
    for (let j = 0; j < sub.childFinal.length; j++) {
      flatItems.push({
        tx: sub.childFinal[j],
        cumulativeWeight: 1.0,
        subflameWeight: 0,
        subflameMetaOffset: SUBFLAME_NONE_OFFSET,
      });
    }
  }

  const txCount = Math.max(1, flatItems.length);
  const txBuffer = new ArrayBuffer(txCount * GPU_TRANSFORM_STRIDE_WORDS * 4);
  const txF32 = new Float32Array(txBuffer);
  const txU32 = new Uint32Array(txBuffer);

  for (let i = 0; i < flatItems.length; i++) {
    const item = flatItems[i];
    const t = item.tx;

    const post = t.postTransform ?? createIdentityAffine();
    const vParams = cloneVariationParams(t.variationParams);
    const varOffset = varEntries.length;

    let flags = t.postTransformEnabled ? TX_FLAG_POST_TRANSFORM : 0;
    let preRotateXWeight = 0;
    let preRotateYWeight = 0;
    let preZTranslateWeight = 0;
    let preZScaleWeight = 1;
    let postRotateXWeight = 0;
    let postRotateYWeight = 0;
    let postZTranslateWeight = 0;
    let postZScaleWeight = 1;

    for (let v = 0; v < VARIATION_DEFINITIONS.length; v++) {
      const def = VARIATION_DEFINITIONS[v];
      const w = t.variationWeights[def.id];
      if (w === 0 || !Number.isFinite(w)) continue;

      if (def.id === 'subflame') continue;
      if (def.id === 'pre_flatten') {
        flags |= TX_FLAG_PRE_FLATTEN;
        continue;
      }
      if (def.id === 'pre_rotate_x') {
        preRotateXWeight = w;
        continue;
      }
      if (def.id === 'pre_rotate_y') {
        preRotateYWeight = w;
        continue;
      }
      if (def.id === 'pre_ztranslate') {
        preZTranslateWeight = w;
        continue;
      }
      if (def.id === 'pre_zscale') {
        preZScaleWeight = w;
        flags |= TX_FLAG_PRE_ZSCALE;
        continue;
      }
      if (def.id === 'post_rotate_x') {
        postRotateXWeight = w;
        continue;
      }
      if (def.id === 'post_rotate_y') {
        postRotateYWeight = w;
        continue;
      }
      if (def.id === 'post_ztranslate') {
        postZTranslateWeight = w;
        continue;
      }
      if (def.id === 'post_zscale') {
        postZScaleWeight = w;
        flags |= TX_FLAG_POST_ZSCALE;
        continue;
      }
      if (def.id === 'post_flatten') {
        flags |= TX_FLAG_FLATTEN;
        continue;
      }
      if (def.id === 'flatten') {
        flags |= TX_FLAG_FLATTEN;
      }

      const opcode = GPU_VARIATION_OPCODES[def.id];
      if (opcode === undefined) continue;
      opcodeSet.add(opcode);
      const paramOffset = def.parameterized
        ? pushVariationParams(def.id, vParams, paramsList)
        : 0;
      varEntries.push({ opcode, weight: w, paramOffset });
    }

    const varCount = varEntries.length - varOffset;
    const rawColorSpeed =
      typeof t.colorSpeed === 'number' && Number.isFinite(t.colorSpeed)
        ? t.colorSpeed
        : 0.5;

    const base = i * GPU_TRANSFORM_STRIDE_WORDS;
    // vec4 0: a, b, c, d
    txF32[base + 0] = t.a;
    txF32[base + 1] = t.b;
    txF32[base + 2] = t.c;
    txF32[base + 3] = t.d;
    // vec4 1: e, f, pa, pb
    txF32[base + 4] = t.e;
    txF32[base + 5] = t.f;
    txF32[base + 6] = post.a;
    txF32[base + 7] = post.b;
    // vec4 2: pc, pd, pe, pf
    txF32[base + 8] = post.c;
    txF32[base + 9] = post.d;
    txF32[base + 10] = post.e;
    txF32[base + 11] = post.f;
    // vec4 3: cumulativeWeight, colorIndex, colorSpeed, preRotateXWeight
    txF32[base + 12] = item.cumulativeWeight;
    txF32[base + 13] = Math.max(0, Math.min(1, t.colorIndex));
    txF32[base + 14] = Math.max(-1, Math.min(1, rawColorSpeed));
    txF32[base + 15] = preRotateXWeight;
    // vec4 4: preRotateYWeight, preZTranslateWeight, preZScaleWeight, postRotateXWeight
    txF32[base + 16] = preRotateYWeight;
    txF32[base + 17] = preZTranslateWeight;
    txF32[base + 18] = preZScaleWeight;
    txF32[base + 19] = postRotateXWeight;
    // vec4 5: postRotateYWeight, postZTranslateWeight, postZScaleWeight, subflameWeight
    txF32[base + 20] = postRotateYWeight;
    txF32[base + 21] = postZTranslateWeight;
    txF32[base + 22] = postZScaleWeight;
    txF32[base + 23] = item.subflameWeight;
    // vec4 6 (u32): flags, varOffset, varCount, subflameMetaOffset
    txU32[base + 24] = flags >>> 0;
    txU32[base + 25] = varOffset >>> 0;
    txU32[base + 26] = varCount >>> 0;
    txU32[base + 27] = item.subflameMetaOffset >>> 0;
    // vec4 7: reserved padding
    txU32[base + 28] = 0;
    txU32[base + 29] = 0;
    txU32[base + 30] = 0;
    txU32[base + 31] = 0;
  }

  const varCountTotal = Math.max(1, varEntries.length);
  const varBuffer = new ArrayBuffer(varCountTotal * GPU_VAR_ENTRY_STRIDE_WORDS * 4);
  const varU32 = new Uint32Array(varBuffer);
  const varF32 = new Float32Array(varBuffer);
  for (let i = 0; i < varEntries.length; i++) {
    const entry = varEntries[i];
    const base = i * GPU_VAR_ENTRY_STRIDE_WORDS;
    varU32[base + 0] = entry.opcode >>> 0;
    varF32[base + 1] = entry.weight;
    varU32[base + 2] = entry.paramOffset >>> 0;
    varU32[base + 3] = 0;
  }

  const paramData = new Float32Array(Math.max(4, paramsList.length));
  for (let i = 0; i < paramsList.length; i++) {
    paramData[i] = paramsList[i];
  }

  const activeOpcodes = Array.from(opcodeSet).sort((a, b) => a - b);
  const hasSubflame = pendingSubs.length > 0;
  const baseSig = activeOpcodes.length > 0 ? activeOpcodes.join(',') : 'empty';
  const signature = `${baseSig}|sub:${hasSubflame ? 1 : 0}|rgb:${useDirectRgb ? 1 : 0}`;

  return {
    transformData: txBuffer,
    varEntryData: varBuffer,
    paramData,
    regularCount: regularList.length,
    finalCount: finalList.length,
    totalWeight,
    activeOpcodes,
    hasSubflame,
    subflameCount: pendingSubs.length,
    useDirectRgb,
    subflameGradientLUTs,
    signature,
  };
}

// Individual WGSL variation case bodies.
// Available locals inside evalVariation:
//   ctx: VarCtx (x, y, z, r, r2, theta, c, f)
//   pOff: u32 (offset into paramData)
//   rng: ptr<function, u32>
//   ox, oy, oz: f32 (initialized to 0.0, 0.0, ctx.z)
const WGSL_VARIATION_CASES: Record<number, string> = {
  // 0: linear
  0: `
    ox = ctx.x;
    oy = ctx.y;`,
  // 1: sinusoidal
  1: `
    ox = sin(ctx.x);
    oy = sin(ctx.y);`,
  // 2: spherical
  2: `
    let invR2 = 1.0 / (ctx.r2 + EPS);
    ox = ctx.x * invR2;
    oy = ctx.y * invR2;`,
  // 3: swirl
  3: `
    let s = sin(ctx.r2);
    let c = cos(ctx.r2);
    ox = ctx.x * s - ctx.y * c;
    oy = ctx.x * c + ctx.y * s;`,
  // 4: julia
  4: `
    let sr = sqrt(ctx.r);
    let omega = select(PI, 0.0, rand01(rng) < 0.5);
    let ang = ctx.theta * 0.5 + omega;
    ox = sr * cos(ang);
    oy = sr * sin(ang);`,
  // 5: bubble
  5: `
    let sc = 4.0 / (ctx.r2 + 4.0);
    ox = ctx.x * sc;
    oy = ctx.y * sc;`,
  // 6: eyefish
  6: `
    let sc = 2.0 / (ctx.r + 1.0);
    ox = ctx.x * sc;
    oy = ctx.y * sc;`,
  // 7: horseshoe
  7: `
    if (ctx.r >= EPS) {
      let invR = 1.0 / ctx.r;
      ox = invR * (ctx.x - ctx.y) * (ctx.x + ctx.y);
      oy = invR * 2.0 * ctx.x * ctx.y;
    }`,
  // 8: spiral
  8: `
    if (ctx.r >= EPS) {
      let invR = 1.0 / ctx.r;
      ox = invR * (cos(ctx.theta) + sin(ctx.r));
      oy = invR * (sin(ctx.theta) - cos(ctx.r));
    }`,
  // 9: diamond
  9: `
    ox = sin(ctx.theta) * cos(ctx.r);
    oy = cos(ctx.theta) * sin(ctx.r);`,
  // 10: polar
  10: `
    ox = ctx.theta * INV_PI;
    oy = ctx.r - 1.0;`,
  // 11: handkerchief
  11: `
    ox = ctx.r * sin(ctx.theta + ctx.r);
    oy = ctx.r * cos(ctx.theta - ctx.r);`,
  // 12: heart
  12: `
    let ang = ctx.theta * ctx.r;
    ox = ctx.r * sin(ang);
    oy = -ctx.r * cos(ang);`,
  // 13: disc
  13: `
    let k = ctx.theta * INV_PI;
    let pr = PI * ctx.r;
    ox = k * sin(pr);
    oy = k * cos(pr);`,
  // 14: hyperbolic
  14: `
    if (ctx.r >= EPS) {
      ox = sin(ctx.theta) / ctx.r;
      oy = ctx.r * cos(ctx.theta);
    }`,
  // 15: ex
  15: `
    let p0 = sin(ctx.theta + ctx.r);
    let p1 = cos(ctx.theta - ctx.r);
    let p0c = p0 * p0 * p0;
    let p1c = p1 * p1 * p1;
    ox = ctx.r * (p0c + p1c);
    oy = ctx.r * (p0c - p1c);`,
  // 16: fisheye
  16: `
    let sc = 2.0 / (ctx.r + 1.0);
    ox = sc * ctx.y;
    oy = sc * ctx.x;`,
  // 17: exponential
  17: `
    let fac = exp(clamp(ctx.x - 1.0, -40.0, 40.0));
    let py = PI * ctx.y;
    ox = fac * cos(py);
    oy = fac * sin(py);`,
  // 18: cosine
  18: `
    let px = PI * ctx.x;
    let yc = clamp(ctx.y, -20.0, 20.0);
    ox = cos(px) * cosh(yc);
    oy = -sin(px) * sinh(yc);`,
  // 19: cross
  19: `
    let ad = abs(ctx.x * ctx.x - ctx.y * ctx.y);
    if (ad >= EPS) {
      let sc = 1.0 / ad;
      ox = ctx.x * sc;
      oy = ctx.y * sc;
    }`,
  // 20: tangent
  20: `
    let cy = cos(ctx.y);
    if (abs(cy) >= EPS) {
      ox = sin(ctx.x) / cy;
      oy = sin(ctx.y) / cy;
    }`,
  // 21: blur
  21: `
    let r1 = rand01(rng);
    let ang = TWO_PI * rand01(rng);
    ox = r1 * cos(ang);
    oy = r1 * sin(ang);`,
  // 22: gaussian
  22: `
    let g = rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0;
    let ang = TWO_PI * rand01(rng);
    ox = g * cos(ang);
    oy = g * sin(ang);`,
  // 23: glynnia
  23: `
    let r = ctx.r;
    if (r >= 1.0) {
      if (rand01(rng) > 0.5) {
        let sum = r + ctx.x;
        if (sum >= EPS) {
          let d = sqrt(sum);
          ox = SQRT1_2 * d;
          oy = -(SQRT1_2 / d) * ctx.y;
        }
      } else {
        let d = r + ctx.x;
        let dx = sqrt(max(0.0, r * (ctx.y * ctx.y + d * d)));
        if (dx >= EPS) {
          let invDx = 1.0 / dx;
          ox = invDx * d;
          oy = invDx * ctx.y;
        }
      }
    } else {
      if (rand01(rng) > 0.5) {
        let sum = r + ctx.x;
        if (sum >= EPS) {
          let d = sqrt(sum);
          ox = -SQRT1_2 * d;
          oy = -(SQRT1_2 / d) * ctx.y;
        }
      } else {
        let d = r + ctx.x;
        let dx = sqrt(max(0.0, r * (ctx.y * ctx.y + d * d)));
        if (dx >= EPS) {
          let invDx = 1.0 / dx;
          ox = -invDx * d;
          oy = invDx * ctx.y;
        }
      }
    }`,
  // 24: loonie
  24: `
    if (ctx.r2 < 1.0 && ctx.r2 > EPS) {
      let sc = sqrt(max(0.0, 1.0 / ctx.r2 - 1.0));
      ox = ctx.x * sc;
      oy = ctx.y * sc;
    } else {
      ox = ctx.x;
      oy = ctx.y;
    }`,
  // 25: scry
  25: `
    let denom = ctx.r * (ctx.r2 + 1.0);
    if (denom >= EPS) {
      let invD = 1.0 / denom;
      ox = ctx.x * invD;
      oy = ctx.y * invD;
    }`,
  // 26: bent
  26: `
    ox = select(2.0 * ctx.x, ctx.x, ctx.x >= 0.0);
    oy = select(0.5 * ctx.y, ctx.y, ctx.y >= 0.0);`,
  // 27: square
  27: `
    ox = rand01(rng) - 0.5;
    oy = rand01(rng) - 0.5;`,
  // 28: blade
  28: `
    let r = rand01(rng) * ctx.r;
    let sr = sin(r);
    let cr = cos(r);
    ox = ctx.x * (cr + sr);
    oy = ctx.x * (cr - sr);`,
  // 29: rays
  29: `
    if (ctx.r2 >= EPS) {
      let ang = rand01(rng) * PI;
      let ca = cos(ang);
      if (abs(ca) >= EPS) {
        let sc = sin(ang) / (ca * ctx.r2);
        ox = sc * cos(ctx.x);
        oy = sc * sin(ctx.y);
      }
    }`,
  // 30: twintrian
  30: `
    let r = rand01(rng) * ctx.r;
    let sr = sin(r);
    let cr = cos(r);
    let sr2 = sr * sr;
    let diff = select(-30.0, log(max(sr2, EPS)) * INV_LN10 + cr, sr2 > EPS);
    ox = ctx.x * diff;
    oy = ctx.x * (diff - sr * PI);`,
  // 31: popcorn
  31: `
    let y3 = 3.0 * ctx.y;
    let x3 = 3.0 * ctx.x;
    let c3y = cos(y3);
    let c3x = cos(x3);
    let dx = select(ctx.c * sin(sin(y3) / c3y), 0.0, abs(c3y) < EPS);
    let dy = select(ctx.f * sin(sin(x3) / c3x), 0.0, abs(c3x) < EPS);
    ox = ctx.x + dx;
    oy = ctx.y + dy;`,
  // 32: elliptic
  32: `
    let tmp = ctx.r2 + 1.0;
    let x2 = 2.0 * ctx.x;
    let xmax = 0.5 * (sqrt(max(0.0, tmp + x2)) + sqrt(max(0.0, tmp - x2)));
    let a = select(0.0, clamp(ctx.x / xmax, -1.0, 1.0), xmax > EPS);
    let b = sqrt(max(0.0, 1.0 - a * a));
    let twoOverPi = 2.0 * INV_PI;
    ox = twoOverPi * safeAtan2(a, b);
    let ssx = max(0.0, xmax - 1.0);
    let logTerm = log(max(EPS, xmax + sqrt(ssx)));
    oy = select(-twoOverPi * logTerm, twoOverPi * logTerm, ctx.y >= 0.0);`,
  // 33: boarders
  33: `
    let rx = round(ctx.x);
    let ry = round(ctx.y);
    let offX = ctx.x - rx;
    let offY = ctx.y - ry;
    if (rand01(rng) >= 0.75) {
      ox = offX * 0.5 + rx;
      oy = offY * 0.5 + ry;
    } else if (abs(offX) >= abs(offY)) {
      if (offX >= 0.0) {
        ox = offX * 0.5 + rx + 0.25;
        oy = offY * 0.5 + ry + 0.25 * (offY / (offX + EPS));
      } else {
        ox = offX * 0.5 + rx - 0.25;
        oy = offY * 0.5 + ry - 0.25 * (offY / (offX - EPS));
      }
    } else if (offY >= 0.0) {
      oy = offY * 0.5 + ry + 0.25;
      ox = offX * 0.5 + rx + 0.25 * (offX / (offY + EPS));
    } else {
      oy = offY * 0.5 + ry - 0.25;
      ox = offX * 0.5 + rx - 0.25 * (offX / (offY - EPS));
    }`,
  // 34: secant
  34: `
    let cr = cos(ctx.r);
    ox = ctx.x;
    if (abs(cr) >= EPS) {
      let icr = 1.0 / cr;
      oy = select(icr - 1.0, icr + 1.0, cr < 0.0);
    }`,
  // 35: arch
  35: `
    let ang = rand01(rng) * PI;
    let sa = sin(ang);
    let ca = cos(ang);
    if (abs(ca) >= EPS) {
      ox = sa;
      oy = (sa * sa) / ca;
    }`,
  // 36: julian (power, dist)
  36: `
    let power = paramData[pOff];
    let dist = paramData[pOff + 1u];
    let absP = abs(power);
    if (absP >= EPS && ctx.r2 >= EPS) {
      let cPow = (dist / power) * 0.5;
      let k = floor(rand01(rng) * absP);
      let t = (ctx.theta + TWO_PI * k) / power;
      let rs = safePow(ctx.r2, cPow);
      ox = rs * cos(t);
      oy = rs * sin(t);
    }`,
  // 37: juliascope (power, dist)
  37: `
    let power = paramData[pOff];
    let dist = paramData[pOff + 1u];
    let absP = abs(power);
    if (absP >= EPS && ctx.r2 >= EPS) {
      let cPow = (dist / power) * 0.5;
      let rnd = floor(rand01(rng) * absP);
      let isOdd = (u32(rnd) & 1u) != 0u;
      let t = select((TWO_PI * rnd + ctx.theta) / power, (TWO_PI * rnd - ctx.theta) / power, isOdd);
      let rs = safePow(ctx.r2, cPow);
      ox = rs * cos(t);
      oy = rs * sin(t);
    }`,
  // 38: curl (c1, c2)
  38: `
    let c1 = paramData[pOff];
    let c2 = paramData[pOff + 1u];
    let t1 = 1.0 + c1 * ctx.x + c2 * (ctx.x * ctx.x - ctx.y * ctx.y);
    let t2 = c1 * ctx.y + 2.0 * c2 * ctx.x * ctx.y;
    let denom = t1 * t1 + t2 * t2;
    if (denom >= EPS) {
      let invD = 1.0 / denom;
      ox = (ctx.x * t1 + ctx.y * t2) * invD;
      oy = (ctx.y * t1 - ctx.x * t2) * invD;
    }`,
  // 39: waves2 (freqx, freqy, scalex, scaley)
  39: `
    let fx = paramData[pOff];
    let fy = paramData[pOff + 1u];
    let sx = paramData[pOff + 2u];
    let sy = paramData[pOff + 3u];
    ox = ctx.x + sx * sin(ctx.y * fx);
    oy = ctx.y + sy * sin(ctx.x * fy);`,
  // 40: ngon (power, sides, corners, circle)
  40: `
    let power = paramData[pOff];
    let sidesRaw = paramData[pOff + 1u];
    let corners = paramData[pOff + 2u];
    let circle = paramData[pOff + 3u];
    let sides = select(sidesRaw, 1.0, abs(sidesRaw) < EPS);
    let rFac = safePow(ctx.r2, power * 0.5);
    if (rFac >= EPS && isFiniteF32(rFac)) {
      let sector = TWO_PI / sides;
      let t3 = ctx.theta - sector * floor(ctx.theta / sector);
      let t4 = select(t3, t3 - sector, t3 > sector * 0.5);
      let ct4 = cos(t4);
      if (abs(ct4) >= EPS) {
        let k = (corners * (1.0 / ct4 - 1.0) + circle) / rFac;
        ox = ctx.x * k;
        oy = ctx.y * k;
      }
    }`,
  // 41: mobius (re_a, im_a, re_b, im_b, re_c, im_c, re_d, im_d)
  41: `
    let re_a = paramData[pOff];
    let im_a = paramData[pOff + 1u];
    let re_b = paramData[pOff + 2u];
    let im_b = paramData[pOff + 3u];
    let re_c = paramData[pOff + 4u];
    let im_c = paramData[pOff + 5u];
    let re_d = paramData[pOff + 6u];
    let im_d = paramData[pOff + 7u];
    let reU = re_a * ctx.x - im_a * ctx.y + re_b;
    let imU = re_a * ctx.y + im_a * ctx.x + im_b;
    let reV = re_c * ctx.x - im_c * ctx.y + re_d;
    let imV = re_c * ctx.y + im_c * ctx.x + im_d;
    let denom = reV * reV + imV * imV;
    if (denom >= EPS) {
      let invD = 1.0 / denom;
      ox = (reU * reV + imU * imV) * invD;
      oy = (imU * reV - reU * imV) * invD;
    }`,
  // 42: splits (x, y)
  42: `
    let sx = paramData[pOff];
    let sy = paramData[pOff + 1u];
    ox = select(ctx.x - sx, ctx.x + sx, ctx.x >= 0.0);
    oy = select(ctx.y - sy, ctx.y + sy, ctx.y >= 0.0);`,
  // 43: pie (slices, rotation, thickness)
  43: `
    let slicesRaw = paramData[pOff];
    let rot = paramData[pOff + 1u];
    let thick = paramData[pOff + 2u];
    let slices = select(slicesRaw, 1.0, abs(slicesRaw) < EPS);
    let sl = floor(rand01(rng) * slices + 0.5);
    let ang = rot + (TWO_PI * (sl + rand01(rng) * thick)) / slices;
    let r = rand01(rng);
    ox = r * cos(ang);
    oy = r * sin(ang);`,
  // 44: rectangles (x, y)
  44: `
    let rx = paramData[pOff];
    let ry = paramData[pOff + 1u];
    if (abs(rx) < EPS) { ox = ctx.x; } else { ox = (2.0 * floor(ctx.x / rx) + 1.0) * rx - ctx.x; }
    if (abs(ry) < EPS) { oy = ctx.y; } else { oy = (2.0 * floor(ctx.y / ry) + 1.0) * ry - ctx.y; }`,
  // 45: fan2 (x, y)
  45: `
    let fx = paramData[pOff];
    let dy = paramData[pOff + 1u];
    let dx = PI * fx * fx;
    if (dx < EPS) {
      ox = ctx.x;
      oy = ctx.y;
    } else {
      let dx2 = 0.5 * dx;
      var ang = safeAtan2(ctx.x, ctx.y);
      let t = ang + dy - dx * trunc((ang + dy) / dx);
      ang = select(ang + dx2, ang - dx2, t > dx2);
      ox = ctx.r * sin(ang);
      oy = ctx.r * cos(ang);
    }`,
  // 46: rings2 (val)
  46: `
    let val = paramData[pOff];
    let p = val * val;
    if (p < EPS || ctx.r < EPS) {
      ox = ctx.x;
      oy = ctx.y;
    } else {
      let t = ctx.r - 2.0 * p * trunc((ctx.r + p) / (2.0 * p)) + ctx.r * (1.0 - p);
      let sc = t / ctx.r;
      ox = ctx.x * sc;
      oy = ctx.y * sc;
    }`,
  // 47: perspective (angle, dist)
  47: `
    let angle = paramData[pOff];
    let dist = paramData[pOff + 1u];
    let hpa = angle * (PI * 0.5);
    let vsin = sin(hpa);
    let vfcos = dist * cos(hpa);
    let denom = dist - ctx.y * vsin;
    if (abs(denom) >= EPS) {
      let invD = 1.0 / denom;
      ox = dist * ctx.x * invD;
      oy = vfcos * ctx.y * invD;
    }`,
  // 48: bwraps (cellsize, space, gain)
  48: `
    let cellsize = paramData[pOff];
    let space = paramData[pOff + 1u];
    let gain = paramData[pOff + 2u];
    if (abs(cellsize) < EPS) {
      ox = ctx.x;
      oy = ctx.y;
    } else {
      let radius = 0.5 * (cellsize / (1.0 + space * space));
      if (abs(radius) < EPS) {
        ox = ctx.x;
        oy = ctx.y;
      } else {
        let absR = abs(radius);
        let g2 = (gain * gain) / (absR + EPS) + 1e-6;
        var maxBubble = g2 * absR;
        if (maxBubble > 2.0) {
          maxBubble = 1.0;
        } else {
          maxBubble = maxBubble / (maxBubble * maxBubble * 0.25 + 1.0);
        }
        let r2 = radius * radius;
        let rfactor = absR / max(EPS, maxBubble);
        let cx = (floor(ctx.x / cellsize) + 0.5) * cellsize;
        let cy = (floor(ctx.y / cellsize) + 0.5) * cellsize;
        var lx = ctx.x - cx;
        var ly = ctx.y - cy;
        if (lx * lx + ly * ly > r2) {
          ox = ctx.x;
          oy = ctx.y;
        } else {
          lx = lx * g2;
          ly = ly * g2;
          let sc = rfactor / ((lx * lx + ly * ly) * 0.25 + 1.0);
          ox = cx + lx * sc;
          oy = cy + ly * sc;
        }
      }
    }`,
  // 49: hypertile1 (p, q)
  49: `
    let p = max(1.0, round(paramData[pOff]));
    let q = max(1.0, round(paramData[pOff + 1u]));
    let pa = TWO_PI / p;
    let qa = TWO_PI / q;
    let d0 = cos(pa) + cos(qa);
    let r2 = select(-1.0, 1.0 - (cos(pa) - 1.0) / d0, d0 > EPS);
    if (r2 <= EPS || !isFiniteF32(r2)) {
      ox = ctx.x;
      oy = ctx.y;
    } else {
      let mr = 1.0 / sqrt(r2);
      let ang = floor(rand01(rng) * p) * pa;
      let re = mr * cos(ang);
      let im = mr * sin(ang);
      let a = ctx.x + re;
      let b = ctx.y - im;
      let c = re * ctx.x - im * ctx.y + 1.0;
      let d = re * ctx.y + im * ctx.x;
      let denom = c * c + d * d;
      if (denom >= EPS) {
        let invD = 1.0 / denom;
        ox = (a * c + b * d) * invD;
        oy = (b * c - a * d) * invD;
      }
    }`,
  // 50: hypertile2 (p, q)
  50: `
    let p = max(1.0, round(paramData[pOff]));
    let q = max(1.0, round(paramData[pOff + 1u]));
    let pa = TWO_PI / p;
    let qa = TWO_PI / q;
    let d0 = cos(pa) + cos(qa);
    let r2 = select(-1.0, 1.0 - (cos(pa) - 1.0) / d0, d0 > EPS);
    if (r2 <= EPS || !isFiniteF32(r2)) {
      ox = ctx.x;
      oy = ctx.y;
    } else {
      let mr = 1.0 / sqrt(r2);
      let a = ctx.x + mr;
      let b = ctx.y;
      let c = mr * ctx.x + 1.0;
      let d = mr * ctx.y;
      let denom = c * c + d * d;
      if (denom >= EPS) {
        let invD = 1.0 / denom;
        let tx = (a * c + b * d) * invD;
        let ty = (b * c - a * d) * invD;
        let ang = floor(rand01(rng) * p) * pa;
        let sa = sin(ang);
        let ca = cos(ang);
        ox = tx * ca + ty * sa;
        oy = ty * ca - tx * sa;
      }
    }`,
  // 51: crop (left, top, right, bottom, scatter_area, zero)
  51: `
    let left = paramData[pOff];
    let top = paramData[pOff + 1u];
    let right = paramData[pOff + 2u];
    let bottom = paramData[pOff + 3u];
    let scatter = paramData[pOff + 4u];
    let zeroClip = paramData[pOff + 5u];
    let xmin = min(left, right);
    let xmax = max(left, right);
    let ymin = min(top, bottom);
    let ymax = max(top, bottom);
    let w = (xmax - xmin) * 0.5 * scatter;
    let h = (ymax - ymin) * 0.5 * scatter;
    var cx = ctx.x;
    var cy = ctx.y;
    if (cx < xmin || cx > xmax || cy < ymin || cy > ymax) {
      if (round(zeroClip) != 0.0) {
        cx = 0.0;
        cy = 0.0;
      } else {
        if (cx < xmin) { cx = xmin + rand01(rng) * w; }
        else if (cx > xmax) { cx = xmax - rand01(rng) * w; }
        if (cy < ymin) { cy = ymin + rand01(rng) * h; }
        else if (cy > ymax) { cy = ymax - rand01(rng) * h; }
      }
    }
    ox = cx;
    oy = cy;`,
  // 52: lazysusan (space, twist, spin, x, y)
  52: `
    let space = paramData[pOff];
    let twist = paramData[pOff + 1u];
    let spin = paramData[pOff + 2u];
    let px = paramData[pOff + 3u];
    let py = paramData[pOff + 4u];
    let xx = ctx.x - px;
    let yy = ctx.y + py;
    let rr = sqrt(xx * xx + yy * yy);
    if (rr < 1.0) {
      let a = safeAtan2(yy, xx) + spin + twist * (1.0 - rr);
      ox = rr * cos(a) + px;
      oy = rr * sin(a) - py;
    } else {
      let sc = 1.0 + space / max(rr, EPS);
      ox = sc * xx + px;
      oy = sc * yy - py;
    }`,
  // 53: wedge (angle, hole, count, swirl)
  53: `
    let angle = paramData[pOff];
    let hole = paramData[pOff + 1u];
    let count = paramData[pOff + 2u];
    let swirl = paramData[pOff + 3u];
    let r = ctx.r;
    var a = ctx.theta + swirl * r;
    let c = floor((count * a + PI) / TWO_PI);
    let compFac = 1.0 - angle * count * (0.5 * INV_PI);
    a = a * compFac + c * angle;
    let rOut = r + hole;
    ox = rOut * cos(a);
    oy = rOut * sin(a);`,
  // 54: wedge_julia (angle, hole, count, swirl, power, dist)
  54: `
    let angle = paramData[pOff];
    let hole = paramData[pOff + 1u];
    let count = paramData[pOff + 2u];
    let swirl = paramData[pOff + 3u];
    let power = paramData[pOff + 4u];
    let dist = paramData[pOff + 5u];
    let absP = abs(power);
    if (absP >= EPS && ctx.r2 >= EPS) {
      let cPow = (dist / power) * 0.5;
      let r = safePow(ctx.r2, cPow);
      if (isFiniteF32(r)) {
        let tRnd = floor(rand01(rng) * absP);
        var a = (ctx.theta + TWO_PI * tRnd) / power + swirl * r;
        let c = floor((count * a + PI) / TWO_PI);
        let compFac = 1.0 - angle * count * (0.5 * INV_PI);
        a = a * compFac + c * angle;
        let rOut = r + hole;
        ox = rOut * cos(a);
        oy = rOut * sin(a);
      }
    }`,
  // 55: whorl (inside, outside)
  55: `
    let inside = paramData[pOff];
    let outside = paramData[pOff + 1u];
    let diff = 1.0 - ctx.r;
    if (abs(diff) < EPS) {
      ox = ctx.x;
      oy = ctx.y;
    } else {
      let ang = ctx.theta + select(outside, inside, ctx.r < 1.0) / diff;
      ox = ctx.r * cos(ang);
      oy = ctx.r * sin(ang);
    }`,
  // 56: auger (sym, weight, freq, scale)
  56: `
    let sym = paramData[pOff];
    let w = paramData[pOff + 1u];
    let freq = paramData[pOff + 2u];
    let sc = paramData[pOff + 3u];
    let s = sin(freq * ctx.x);
    let t = sin(freq * ctx.y);
    let dy = ctx.y + w * (sc * s * 0.5 + abs(ctx.y) * s);
    let dx = ctx.x + w * (sc * t * 0.5 + abs(ctx.x) * t);
    ox = ctx.x + sym * (dx - ctx.x);
    oy = dy;`,
  // 57: flower (petals, holes)
  57: `
    let petals = paramData[pOff];
    let holes = paramData[pOff + 1u];
    let r = (rand01(rng) - holes) * cos(petals * ctx.theta);
    ox = r * cos(ctx.theta);
    oy = r * sin(ctx.theta);`,
  // 58: escher (beta)
  58: `
    let beta = paramData[pOff];
    let lnr = 0.5 * log(ctx.r2 + EPS);
    let seb = sin(beta);
    let ceb = cos(beta);
    let vc = 0.5 * (1.0 + ceb);
    let vd = 0.5 * seb;
    let m = exp(clamp(vc * lnr - vd * ctx.theta, -40.0, 40.0));
    if (isFiniteF32(m)) {
      let n = vc * ctx.theta + vd * lnr;
      ox = m * cos(n);
      oy = m * sin(n);
    }`,
  // 59: flux (spread)
  59: `
    let spread = paramData[pOff];
    let xpw = ctx.x + 1.0;
    let xmw = ctx.x - 1.0;
    let num = sqrt(ctx.y * ctx.y + xpw * xpw);
    let den = max(EPS, sqrt(ctx.y * ctx.y + xmw * xmw));
    let avgr = (2.0 + spread) * sqrt(num / den);
    let avga = (safeAtan2(ctx.y, xmw) - safeAtan2(ctx.y, xpw)) * 0.5;
    ox = avgr * cos(avga);
    oy = avgr * sin(avga);`,
  // 60: ztranslate
  60: `
    ox = 0.0;
    oy = 0.0;
    oz = 1.0;`,
  // 61: zscale
  61: `
    ox = 0.0;
    oy = 0.0;
    oz = ctx.z;`,
  // 62: zcone
  62: `
    ox = 0.0;
    oy = 0.0;
    oz = ctx.r;`,
  // 63: zblur
  63: `
    let g = rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0;
    ox = 0.0;
    oy = 0.0;
    oz = g;`,
  // 64: flatten
  64: `
    ox = 0.0;
    oy = 0.0;
    oz = 0.0;`,
  // 65: hemisphere
  65: `
    let inv = 1.0 / sqrt(ctx.r2 + 1.0);
    ox = ctx.x * inv;
    oy = ctx.y * inv;
    oz = inv;`,
  // 66: spherical3d
  66: `
    let r2 = ctx.r2 + ctx.z * ctx.z;
    let invR2 = 1.0 / (r2 + EPS);
    ox = ctx.x * invR2;
    oy = ctx.y * invR2;
    oz = ctx.z * invR2;`,
  // 67: curl3d (c1, c2, c3)
  67: `
    let cx = paramData[pOff];
    let cy = paramData[pOff + 1u];
    let cz = paramData[pOff + 2u];
    let r2 = ctx.r2 + ctx.z * ctx.z;
    let c2 = cx * cx + cy * cy + cz * cz;
    let denom = r2 * c2 + 2.0 * (cx * ctx.x - cy * ctx.y + cz * ctx.z) + 1.0;
    if (denom >= EPS) {
      let invD = 1.0 / denom;
      ox = (ctx.x + cx * r2) * invD;
      oy = (ctx.y - cy * r2) * invD;
      oz = (ctx.z + cz * r2) * invD;
    } else {
      oz = 0.0;
    }`,
  // 68: bubble3d
  68: `
    let r2 = ctx.r2 + ctx.z * ctx.z;
    let t = 1.0 / (r2 * 0.25 + 1.0);
    ox = t * ctx.x;
    oy = t * ctx.y;
    oz = t * ctx.z - 0.5;`,
  // 69: torus3d (majorRadius, minorRadius)
  69: `
    let maj = paramData[pOff];
    let minR = paramData[pOff + 1u];
    let phi = ctx.theta;
    let theta = ctx.r * PI;
    let ring = maj + minR * cos(theta);
    ox = ring * cos(phi);
    oy = ring * sin(phi);
    oz = minR * sin(theta);`,
  // 70: julian3d (power, dist, zpower)
  70: `
    let power = paramData[pOff];
    let dist = paramData[pOff + 1u];
    let zpow = paramData[pOff + 2u];
    let absP = abs(power);
    let r3d2 = ctx.r2 + ctx.z * ctx.z;
    if (absP >= EPS && r3d2 >= EPS) {
      let cPow = (dist / power) * 0.5;
      let k = floor(rand01(rng) * absP);
      let t = (ctx.theta + TWO_PI * k) / power;
      let rs = safePow(r3d2, cPow);
      let r3d = sqrt(r3d2);
      ox = rs * cos(t);
      oy = rs * sin(t);
      oz = zpow * (ctx.z / r3d) * rs;
    } else {
      oz = 0.0;
    }`,
  // 71: juliascope3d (power, dist, zpower)
  71: `
    let power = paramData[pOff];
    let dist = paramData[pOff + 1u];
    let zpow = paramData[pOff + 2u];
    let absP = abs(power);
    let r3d2 = ctx.r2 + ctx.z * ctx.z;
    if (absP >= EPS && r3d2 >= EPS) {
      let cPow = (dist / power) * 0.5;
      let k = floor(rand01(rng) * absP);
      let isOdd = (u32(k) & 1u) != 0u;
      let th = select(ctx.theta, -ctx.theta, isOdd);
      let t = (th + TWO_PI * k) / power;
      let rs = safePow(r3d2, cPow);
      let r3d = sqrt(r3d2);
      ox = rs * cos(t);
      oy = rs * sin(t);
      oz = zpow * (ctx.z / r3d) * rs;
    } else {
      oz = 0.0;
    }`,
  // 72: julia3dz (power)
  72: `
    let power = paramData[pOff];
    let absP = abs(power);
    let r3d2 = ctx.r2 + ctx.z * ctx.z;
    if (absP >= EPS && r3d2 >= EPS) {
      let r3d = sqrt(r3d2);
      let rs = safePow(r3d2, 0.5 / power);
      let k = floor(rand01(rng) * absP);
      let ang = (ctx.theta + TWO_PI * k) / power;
      ox = rs * cos(ang);
      oy = rs * sin(ang);
      oz = rs * (ctx.z / r3d);
    } else {
      oz = 0.0;
    }`,
  // 73: mandelbulb (power, iterations)
  73: `
    let power = max(1.0, paramData[pOff]);
    let iters = clamp(i32(round(paramData[pOff + 1u])), 1, 5);
    var zx = ctx.x;
    var zy = ctx.y;
    var zz = ctx.z;
    for (var mi = 0; mi < iters; mi = mi + 1) {
      let r = sqrt(zx * zx + zy * zy + zz * zz);
      if (r < EPS || r > 16.0) { break; }
      let theta = acos(clamp(zz / r, -1.0, 1.0)) * power;
      let phi = safeAtan2(zy, zx) * power;
      let zr = safePow(r, power);
      let st = sin(theta);
      zx = zr * st * cos(phi) + ctx.x;
      zy = zr * st * sin(phi) + ctx.y;
      zz = zr * cos(theta) + ctx.z;
    }
    ox = zx;
    oy = zy;
    oz = zz;`,
  // 74: menger_sponge (scale)
  74: `
    let sc = paramData[pOff] / 3.0;
    let idx = min(19u, u32(floor(rand01(rng) * 20.0)));
    let off = MENGER_OFFSETS[idx];
    ox = (ctx.x + 2.0 * off.x) * sc;
    oy = (ctx.y + 2.0 * off.y) * sc;
    oz = (ctx.z + 2.0 * off.z) * sc;`,
  // 75: sierpinski3d (scale)
  75: `
    let sc = paramData[pOff];
    let idx = min(3u, u32(floor(rand01(rng) * 4.0)));
    let v = SIERPINSKI_VERTS[idx];
    ox = 0.5 * (ctx.x + v.x * sc);
    oy = 0.5 * (ctx.y + v.y * sc);
    oz = 0.5 * (ctx.z + v.z * sc);`,
  // 76: supershape3d (m, n1, n2, n3, radius)
  76: `
    let m = paramData[pOff];
    let n1 = paramData[pOff + 1u];
    let n2 = paramData[pOff + 2u];
    let n3 = paramData[pOff + 3u];
    let radius = paramData[pOff + 4u];
    let r3d = sqrt(ctx.r2 + ctx.z * ctx.z);
    let phi = safeAtan2(ctx.z, ctx.r);
    let r1 = evalSuperformula(ctx.theta, m, n1, n2, n3);
    let r2 = evalSuperformula(phi, m, n1, n2, n3);
    let baseRad = radius * (0.7 + 0.3 * min(2.0, r3d));
    let cPhi = cos(phi);
    ox = baseRad * r1 * cPhi * r2 * cos(ctx.theta);
    oy = baseRad * r1 * cPhi * r2 * sin(ctx.theta);
    oz = baseRad * r2 * sin(phi);`,
  // 77: helix3d (radius, turns, pitch)
  77: `
    let radius = paramData[pOff];
    let turns = paramData[pOff + 1u];
    let pitch = paramData[pOff + 2u];
    let t = ctx.x * turns * PI;
    let rTube = radius + ctx.y * 0.35;
    ox = rTube * cos(t);
    oy = rTube * sin(t);
    oz = ctx.x * pitch + ctx.z * 0.35;`,
  // 78: mobius_strip (radius, width, twist)
  78: `
    let radius = paramData[pOff];
    let width = paramData[pOff + 1u];
    let twist = paramData[pOff + 2u];
    let u = ctx.theta;
    let v = tanh(ctx.r - 0.75) * width + ctx.z * 0.1;
    let ha = 0.5 * twist * u;
    let ring = radius + v * cos(ha);
    ox = ring * cos(u);
    oy = ring * sin(u);
    oz = v * sin(ha) + ctx.z * 0.15;`,
  // 79: primitives3d (shape, size, hollow)
  79: `
    let shape = i32(round(paramData[pOff]));
    let sz = paramData[pOff + 1u];
    let h = clamp(paramData[pOff + 2u], 0.0, 1.0);
    if (shape == 1) {
      var bx = rand01(rng) * 2.0 - 1.0;
      var by = rand01(rng) * 2.0 - 1.0;
      var bz = rand01(rng) * 2.0 - 1.0;
      if (h > 0.0 && rand01(rng) < h) {
        let face = i32(floor(rand01(rng) * 3.0));
        let sgn = select(1.0, -1.0, rand01(rng) < 0.5);
        if (face == 0) { bx = sgn; }
        else if (face == 1) { by = sgn; }
        else { bz = sgn; }
      }
      ox = bx * sz;
      oy = by * sz;
      oz = bz * sz;
    } else if (shape == 2) {
      let phi = rand01(rng) * TWO_PI;
      let rad = sz * (h + (1.0 - h) * sqrt(rand01(rng)));
      ox = rad * cos(phi);
      oy = rad * sin(phi);
      oz = sz * (rand01(rng) * 2.0 - 1.0);
    } else if (shape == 3) {
      let t = rand01(rng);
      let phi = rand01(rng) * TWO_PI;
      let maxR = sz * (1.0 - t);
      let rad = maxR * (h + (1.0 - h) * sqrt(rand01(rng)));
      ox = rad * cos(phi);
      oy = rad * sin(phi);
      oz = sz * (t * 2.0 - 1.0);
    } else {
      let u = rand01(rng) * 2.0 - 1.0;
      let phi = rand01(rng) * TWO_PI;
      let s = sqrt(max(0.0, 1.0 - u * u));
      let rad = sz * (h + (1.0 - h) * safePow(rand01(rng), 0.33333334));
      ox = rad * s * cos(phi);
      oy = rad * s * sin(phi);
      oz = rad * u;
    }`,
  // 80: waves2_3d (freqx, freqy, freqz, scalex, scaley, scalez)
  80: `
    let fx = paramData[pOff];
    let fy = paramData[pOff + 1u];
    let fz = paramData[pOff + 2u];
    let sx = paramData[pOff + 3u];
    let sy = paramData[pOff + 4u];
    let sz = paramData[pOff + 5u];
    ox = ctx.x + sx * sin(ctx.y * fx);
    oy = ctx.y + sy * sin(ctx.z * fy);
    oz = ctx.z + sz * sin(ctx.x * fz);`,
  // 81: splits3d (x, y, z)
  81: `
    let sx = paramData[pOff];
    let sy = paramData[pOff + 1u];
    let sz = paramData[pOff + 2u];
    ox = select(ctx.x - sx, ctx.x + sx, ctx.x >= 0.0);
    oy = select(ctx.y - sy, ctx.y + sy, ctx.y >= 0.0);
    oz = select(ctx.z - sz, ctx.z + sz, ctx.z >= 0.0);`,
};

export const GPU_HIST_COLOR_SCALE = 512.0;
export const GPU_HIST_MAX_PIXEL_HITS = 8_000_000;
export const GPU_Z_EMPTY_ORDERED = 0x319194d7; // floatToOrderedU32(-1e9)

export function buildChaosComputeWGSL(
  activeOpcodes: readonly number[],
  hasSubflame = false,
  useDirectRgb = false
): string {
  const needsMenger = activeOpcodes.includes(74);
  const needsSierpinski = activeOpcodes.includes(75);
  const needsSuperformula = activeOpcodes.includes(76);

  const extraHelpers: string[] = [];
  if (needsMenger) {
    extraHelpers.push(`
var<private> MENGER_OFFSETS: array<vec3<f32>, 20> = array<vec3<f32>, 20>(
  vec3<f32>(-1.0, -1.0, -1.0), vec3<f32>(-1.0, -1.0, 0.0), vec3<f32>(-1.0, -1.0, 1.0),
  vec3<f32>(-1.0, 0.0, -1.0),  vec3<f32>(-1.0, 0.0, 1.0),
  vec3<f32>(-1.0, 1.0, -1.0),  vec3<f32>(-1.0, 1.0, 0.0),  vec3<f32>(-1.0, 1.0, 1.0),
  vec3<f32>(0.0, -1.0, -1.0),  vec3<f32>(0.0, -1.0, 1.0),
  vec3<f32>(0.0, 1.0, -1.0),   vec3<f32>(0.0, 1.0, 1.0),
  vec3<f32>(1.0, -1.0, -1.0),  vec3<f32>(1.0, -1.0, 0.0),  vec3<f32>(1.0, -1.0, 1.0),
  vec3<f32>(1.0, 0.0, -1.0),   vec3<f32>(1.0, 0.0, 1.0),
  vec3<f32>(1.0, 1.0, -1.0),   vec3<f32>(1.0, 1.0, 0.0),   vec3<f32>(1.0, 1.0, 1.0)
);`);
  }
  if (needsSierpinski) {
    extraHelpers.push(`
var<private> SIERPINSKI_VERTS: array<vec3<f32>, 4> = array<vec3<f32>, 4>(
  vec3<f32>(1.0, 1.0, 1.0),
  vec3<f32>(-1.0, -1.0, 1.0),
  vec3<f32>(-1.0, 1.0, -1.0),
  vec3<f32>(1.0, -1.0, -1.0)
);`);
  }
  if (needsSuperformula) {
    extraHelpers.push(`
fn evalSuperformula(angle: f32, m: f32, n1: f32, n2: f32, n3: f32) -> f32 {
  let halfM = m * angle * 0.25;
  let t1 = safePow(abs(cos(halfM)), n2);
  let t2 = safePow(abs(sin(halfM)), n3);
  let sum = t1 + t2;
  if (sum <= EPS) { return 0.0; }
  return safePow(sum, -1.0 / max(0.05, n1));
}`);
  }

  const switchCases = activeOpcodes
    .map((op) => {
      const body = WGSL_VARIATION_CASES[op];
      if (!body) return '';
      return `    case ${op}u: {${body}
    }`;
    })
    .filter(Boolean)
    .join('\n');

  const gradientBinding = useDirectRgb
    ? `@group(0) @binding(8) var<storage, read> gradientLUT: array<vec4<f32>>;`
    : '';

  const lutHelper = useDirectRgb
    ? `
fn sampleLutSlot(lutSlot: u32, posRaw: f32) -> vec3<f32> {
  let base = lutSlot * 256u;
  let pos = clamp(posRaw, 0.0, 1.0) * 255.0;
  let idx = min(254u, u32(floor(pos)));
  let frac = pos - f32(idx);
  let c0 = gradientLUT[base + idx].rgb;
  let c1 = gradientLUT[base + idx + 1u].rgb;
  return mix(c0, c1, frac);
}`
    : '';

  const subflameHelpers = hasSubflame
    ? `
const SUBFLAME_WARMUP_ITERS: u32 = 20u;
const SUBFLAME_STEPS_PER_EVAL: u32 = 2u;
const SUBFLAME_NONE_OFFSET: u32 = 0xFFFFFFFFu;

struct SubEvalResult {
  x: f32,
  y: f32,
  z: f32,
  color: f32,
  colorMode: u32,
  lutSlot: u32,
};

fn pickChildTransform(txStart: u32, regCount: u32, totalWeight: f32, rng: ptr<function, u32>) -> u32 {
  let r = rand01(rng) * totalWeight;
  for (var i = 0u; i < regCount; i = i + 1u) {
    if (r <= transforms[txStart + i].cumulativeWeight) {
      return txStart + i;
    }
  }
  return txStart + regCount - 1u;
}

fn stepSubFlameOnce(
  txStart: u32,
  regCount: u32,
  totalWeight: f32,
  statePosCol: ptr<function, vec4<f32>>,
  stateIter: ptr<function, u32>,
  rng: ptr<function, u32>
) -> bool {
  let txIdx = pickChildTransform(txStart, regCount, totalWeight, rng);
  let pPre = evalTransformPreAndVars(txIdx, (*statePosCol).xyz, rng);
  let nextP = applyTransformPost(txIdx, pPre);
  if (
    !isFiniteF32(nextP.x) || !isFiniteF32(nextP.y) || !isFiniteF32(nextP.z) ||
    abs(nextP.x) > ESCAPE_LIMIT || abs(nextP.y) > ESCAPE_LIMIT || abs(nextP.z) > ESCAPE_LIMIT
  ) {
    return false;
  }
  let st = transforms[txIdx];
  let subBlend = (1.0 - st.colorSpeed) * 0.5;
  let nextCol = (*statePosCol).w * (1.0 - subBlend) + st.colorIndex * subBlend;
  *statePosCol = vec4<f32>(nextP.x, nextP.y, nextP.z, nextCol);
  *stateIter = *stateIter + 1u;
  return true;
}

fn warmupSubFlame(
  txStart: u32,
  regCount: u32,
  totalWeight: f32,
  statePosCol: ptr<function, vec4<f32>>,
  stateIter: ptr<function, u32>,
  rng: ptr<function, u32>
) {
  *statePosCol = vec4<f32>(
    (rand01(rng) - 0.5) * 0.2,
    (rand01(rng) - 0.5) * 0.2,
    0.0,
    rand01(rng)
  );
  *stateIter = 0u;
  for (var i = 0u; i < SUBFLAME_WARMUP_ITERS; i = i + 1u) {
    if (!stepSubFlameOnce(txStart, regCount, totalWeight, statePosCol, stateIter, rng)) {
      *statePosCol = vec4<f32>(
        (rand01(rng) - 0.5) * 0.2,
        (rand01(rng) - 0.5) * 0.2,
        0.0,
        rand01(rng)
      );
      *stateIter = 0u;
    }
  }
}

fn evaluateSubFlame(metaOff: u32, tid: u32, rng: ptr<function, u32>) -> SubEvalResult {
  let subIdx = u32(round(paramData[metaOff]));
  let txStart = u32(round(paramData[metaOff + 1u]));
  let regCount = u32(round(paramData[metaOff + 2u]));
  let finalCount = u32(round(paramData[metaOff + 3u]));
  let totalWeight = paramData[metaOff + 4u];
  let sc = paramData[metaOff + 5u];
  let offX = paramData[metaOff + 6u];
  let offY = paramData[metaOff + 7u];
  let colorMode = u32(round(paramData[metaOff + 8u]));
  let lutSlot = u32(round(paramData[metaOff + 9u]));

  let slotIdx = u.totalThreads + subIdx * u.totalThreads + tid;
  var subSt = threadStates[slotIdx];
  var posCol = vec4<f32>(subSt.x, subSt.y, subSt.z, subSt.color);
  var sIter = subSt.iter;

  if (sIter == 0xFFFFFFFFu || sIter >= TRAJ_STEPS) {
    warmupSubFlame(txStart, regCount, totalWeight, &posCol, &sIter, rng);
  }

  for (var step = 0u; step < SUBFLAME_STEPS_PER_EVAL; step = step + 1u) {
    if (!stepSubFlameOnce(txStart, regCount, totalWeight, &posCol, &sIter, rng)) {
      warmupSubFlame(txStart, regCount, totalWeight, &posCol, &sIter, rng);
    }
  }

  subSt.x = posCol.x;
  subSt.y = posCol.y;
  subSt.z = posCol.z;
  subSt.color = posCol.w;
  subSt.iter = sIter;
  threadStates[slotIdx] = subSt;

  var fx = posCol.x;
  var fy = posCol.y;
  var fz = posCol.z;
  if (finalCount > 0u) {
    var fEscaped = false;
    let finalBase = txStart + regCount;
    for (var fi = 0u; fi < finalCount; fi = fi + 1u) {
      let fIdx = finalBase + fi;
      let pPre = evalTransformPreAndVars(fIdx, vec3<f32>(fx, fy, fz), rng);
      let outP = applyTransformPost(fIdx, pPre);
      if (
        !isFiniteF32(outP.x) || !isFiniteF32(outP.y) || !isFiniteF32(outP.z) ||
        abs(outP.x) > ESCAPE_LIMIT || abs(outP.y) > ESCAPE_LIMIT || abs(outP.z) > ESCAPE_LIMIT
      ) {
        fEscaped = true;
        break;
      }
      fx = outP.x;
      fy = outP.y;
      fz = outP.z;
    }
    if (fEscaped) {
      fx = posCol.x;
      fy = posCol.y;
      fz = posCol.z;
    }
  }

  return SubEvalResult(
    fx * sc + offX,
    fy * sc + offY,
    fz * sc,
    posCol.w,
    colorMode,
    lutSlot
  );
}
`
    : '';

  const regularStepBlock = hasSubflame
    ? `
    let t = transforms[txIdx];
    var pAcc = evalTransformPreAndVars(txIdx, vec3<f32>(x, y, z), &rng);
    var regSubMode: u32 = 0u;
    var regSubColor: f32 = 0.0;
    var regSubLut: u32 = 0u;
    if (t.subflameWeight != 0.0 && t.subflameMetaOffset != SUBFLAME_NONE_OFFSET) {
      let subRes = evaluateSubFlame(t.subflameMetaOffset, tid, &rng);
      pAcc = pAcc + t.subflameWeight * vec3<f32>(subRes.x, subRes.y, subRes.z);
      regSubMode = subRes.colorMode;
      regSubColor = subRes.color;
      regSubLut = subRes.lutSlot;
    }
    let nextP = applyTransformPost(txIdx, pAcc);`
    : `
    let t = transforms[txIdx];
    let pAcc = evalTransformPreAndVars(txIdx, vec3<f32>(x, y, z), &rng);
    let nextP = applyTransformPost(txIdx, pAcc);`;

  const finalLoopBlock = hasSubflame
    ? `
    var finalSubCount: u32 = 0u;
    var finalSubModes = array<u32, 8>(0u, 0u, 0u, 0u, 0u, 0u, 0u, 0u);
    var finalSubLuts = array<u32, 8>(0u, 0u, 0u, 0u, 0u, 0u, 0u, 0u);
    var finalSubCols = array<f32, 8>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);

    for (var fi = 0u; fi < u.finalCount; fi = fi + 1u) {
      let fTxIdx = u.regularCount + fi;
      let ft = transforms[fTxIdx];
      var fAcc = evalTransformPreAndVars(fTxIdx, vec3<f32>(fx, fy, fz), &rng);
      if (ft.subflameWeight != 0.0 && ft.subflameMetaOffset != SUBFLAME_NONE_OFFSET) {
        let fSub = evaluateSubFlame(ft.subflameMetaOffset, tid, &rng);
        fAcc = fAcc + ft.subflameWeight * vec3<f32>(fSub.x, fSub.y, fSub.z);
        if (fSub.colorMode != 0u && finalSubCount < 8u) {
          finalSubModes[finalSubCount] = fSub.colorMode;
          finalSubLuts[finalSubCount] = fSub.lutSlot;
          finalSubCols[finalSubCount] = fSub.color;
          finalSubCount = finalSubCount + 1u;
        }
      }
      let outP = applyTransformPost(fTxIdx, fAcc);
      if (
        !isFiniteF32(outP.x) || !isFiniteF32(outP.y) || !isFiniteF32(outP.z) ||
        abs(outP.x) > ESCAPE_LIMIT || abs(outP.y) > ESCAPE_LIMIT || abs(outP.z) > ESCAPE_LIMIT
      ) {
        escaped = true;
        break;
      }
      fx = outP.x;
      fy = outP.y;
      fz = outP.z;
    }`
    : `
    for (var fi = 0u; fi < u.finalCount; fi = fi + 1u) {
      let fTxIdx = u.regularCount + fi;
      let fAcc = evalTransformPreAndVars(fTxIdx, vec3<f32>(fx, fy, fz), &rng);
      let outP = applyTransformPost(fTxIdx, fAcc);
      if (
        !isFiniteF32(outP.x) || !isFiniteF32(outP.y) || !isFiniteF32(outP.z) ||
        abs(outP.x) > ESCAPE_LIMIT || abs(outP.y) > ESCAPE_LIMIT || abs(outP.z) > ESCAPE_LIMIT
      ) {
        escaped = true;
        break;
      }
      fx = outP.x;
      fy = outP.y;
      fz = outP.z;
    }`;

  const directRgbComputeBlock = useDirectRgb
    ? `
    var sampleRgb: vec3<f32>;
    if (regSubMode == 1u) {
      sampleRgb = sampleLutSlot(regSubLut, regSubColor);
    } else if (regSubMode == 2u) {
      let pRgb = sampleLutSlot(0u, sampleColor);
      let sRgb = sampleLutSlot(regSubLut, regSubColor);
      sampleRgb = (pRgb + sRgb) * 0.5;
    } else {
      sampleRgb = sampleLutSlot(0u, sampleColor);
    }
    for (var fsi = 0u; fsi < finalSubCount; fsi = fsi + 1u) {
      let fsRgb = sampleLutSlot(finalSubLuts[fsi], finalSubCols[fsi]);
      if (finalSubModes[fsi] == 1u) {
        sampleRgb = fsRgb;
      } else {
        sampleRgb = (sampleRgb + fsRgb) * 0.5;
      }
    }`
    : '';

  const histogramPlotBlock = useDirectRgb
    ? `
      let hBase = pixelIdx * 4u;
      let prevCount = atomicLoad(&histBuf[hBase + 3u]);
      if (prevCount < MAX_PIXEL_HITS) {
        let rgbClamped = clamp(sampleRgb, vec3<f32>(0.0), vec3<f32>(1.0));
        atomicAdd(&histBuf[hBase + 0u], u32(round(rgbClamped.r * HIST_COLOR_SCALE)));
        atomicAdd(&histBuf[hBase + 1u], u32(round(rgbClamped.g * HIST_COLOR_SCALE)));
        atomicAdd(&histBuf[hBase + 2u], u32(round(rgbClamped.b * HIST_COLOR_SCALE)));
        atomicAdd(&histBuf[hBase + 3u], 1u);
      }

      if (u.solidMode != 0u) {
        let rgbClamped = clamp(sampleRgb, vec3<f32>(0.0), vec3<f32>(1.0));
        let r5 = u32(round(rgbClamped.r * 31.0)) & 31u;
        let g5 = u32(round(rgbClamped.g * 31.0)) & 31u;
        let b5 = u32(round(rgbClamped.b * 31.0)) & 31u;
        let packed = (zOrd & 0xFFFF8000u) | (r5 << 10u) | (g5 << 5u) | b5;
        atomicMax(&frontBuf[pixelIdx], packed);
      }`
    : `
      let cClamped = clamp(sampleColor, 0.0, 1.0);
      let prevCount = atomicLoad(&histBuf[pixelIdx * 2u + 1u]);
      if (prevCount < MAX_PIXEL_HITS) {
        let colorFixed = u32(round(cClamped * HIST_COLOR_SCALE));
        atomicAdd(&histBuf[pixelIdx * 2u], colorFixed);
        atomicAdd(&histBuf[pixelIdx * 2u + 1u], 1u);
      }

      if (u.solidMode != 0u) {
        let c12 = u32(round(cClamped * 4095.0)) & 0xFFFu;
        let packed = (zOrd & 0xFFFFF000u) | c12;
        atomicMax(&frontBuf[pixelIdx], packed);
      }`;

  return `
const EPS: f32 = 1e-10;
const PI: f32 = 3.14159265358979323846;
const TWO_PI: f32 = 6.28318530717958647692;
const INV_PI: f32 = 0.31830988618379067154;
const SQRT1_2: f32 = 0.70710678118654752440;
const INV_LN10: f32 = 0.43429448190325182765;
const ESCAPE_LIMIT: f32 = 10000.0;
const SKIP_ITERS: u32 = 20u;
const TRAJ_STEPS: u32 = 2048u;
const HIST_COLOR_SCALE: f32 = ${GPU_HIST_COLOR_SCALE.toFixed(1)};
const MAX_PIXEL_HITS: u32 = ${GPU_HIST_MAX_PIXEL_HITS}u;
const MAX_STATS_PLOTTED: u32 = 4000000000u;

const TX_FLAG_POST_TRANSFORM: u32 = 1u;
const TX_FLAG_PRE_FLATTEN: u32 = 2u;
const TX_FLAG_PRE_ZSCALE: u32 = 4u;
const TX_FLAG_POST_ZSCALE: u32 = 8u;
const TX_FLAG_FLATTEN: u32 = 16u;

struct ChaosUniforms {
  width: u32,
  height: u32,
  regularCount: u32,
  finalCount: u32,
  stepsPerThread: u32,
  totalThreads: u32,
  coloringMode: u32, // 0=ifs, 1=radial, 2=velocity, 3=z-depth
  dofShape: u32,     // 0=circle, 1=polygon, 2=ring, 3=star, 4=heart
  totalWeight: f32,
  colorScale: f32,
  camX: f32,
  camY: f32,
  camZ: f32,
  scale: f32,
  cosR: f32,
  sinR: f32,
  cosYaw: f32,
  sinYaw: f32,
  cosPitch: f32,
  sinPitch: f32,
  cosBank: f32,
  sinBank: f32,
  camPerspective: f32,
  camDOF: f32,
  camZFocus: f32,
  dofSides: f32,
  dofExponent: f32,
  has3DCam: u32,
  hasBank: u32,
  solidMode: u32,
  dispatchSeed: u32,
  statsOffset: u32,
};

struct TransformGPU {
  a: f32, b: f32, c: f32, d: f32,
  e: f32, f: f32, pa: f32, pb: f32,
  pc: f32, pd: f32, pe: f32, pf: f32,
  cumulativeWeight: f32, colorIndex: f32, colorSpeed: f32, preRotateXWeight: f32,
  preRotateYWeight: f32, preZTranslateWeight: f32, preZScaleWeight: f32, postRotateXWeight: f32,
  postRotateYWeight: f32, postZTranslateWeight: f32, postZScaleWeight: f32, subflameWeight: f32,
  flags: u32, varOffset: u32, varCount: u32, subflameMetaOffset: u32,
  _padU1: u32, _padU2: u32, _padU3: u32, _padU4: u32,
};

struct VarEntry {
  opcode: u32,
  weight: f32,
  paramOffset: u32,
  _pad: u32,
};

struct ThreadState {
  x: f32,
  y: f32,
  z: f32,
  color: f32,
  rng: u32,
  iter: u32,
  _p0: u32,
  _p1: u32,
};

struct VarCtx {
  x: f32,
  y: f32,
  z: f32,
  r: f32,
  r2: f32,
  theta: f32,
  c: f32,
  f: f32,
};

@group(0) @binding(0) var<uniform> u: ChaosUniforms;
@group(0) @binding(1) var<storage, read> transforms: array<TransformGPU>;
@group(0) @binding(2) var<storage, read> varEntries: array<VarEntry>;
@group(0) @binding(3) var<storage, read> paramData: array<f32>;
@group(0) @binding(4) var<storage, read_write> threadStates: array<ThreadState>;
@group(0) @binding(5) var<storage, read_write> histBuf: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> zBuf: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> frontBuf: array<atomic<u32>>;
${gradientBinding}

fn pcgNext(state: ptr<function, u32>) -> u32 {
  let prev = *state;
  *state = prev * 747796405u + 2891336453u;
  let word = ((prev >> ((prev >> 28u) + 4u)) ^ prev) * 277803737u;
  return (word >> 22u) ^ word;
}

fn rand01(state: ptr<function, u32>) -> f32 {
  return f32(pcgNext(state)) * 2.3283064365386963e-10;
}

fn isFiniteF32(v: f32) -> bool {
  return (bitcast<u32>(v) & 0x7F800000u) != 0x7F800000u;
}

fn safePow(base: f32, expVal: f32) -> f32 {
  return pow(max(base, EPS), expVal);
}

fn safeAtan2(y: f32, x: f32) -> f32 {
  if (abs(x) < 1e-20 && abs(y) < 1e-20) {
    return 0.0;
  }
  return atan2(y, x);
}

fn floatToOrderedU32(vRaw: f32) -> u32 {
  let v = select(vRaw, 0.0, vRaw == 0.0);
  let bits = bitcast<u32>(v);
  let mask = select(0x80000000u, 0xFFFFFFFFu, (bits & 0x80000000u) != 0u);
  return bits ^ mask;
}
${extraHelpers.join('\n')}
${lutHelper}

fn evalVariation(opcode: u32, ctx: VarCtx, pOff: u32, rng: ptr<function, u32>) -> vec3<f32> {
  var ox: f32 = 0.0;
  var oy: f32 = 0.0;
  var oz: f32 = ctx.z;
  switch (opcode) {
${switchCases}
    default: {
      ox = ctx.x;
      oy = ctx.y;
    }
  }
  return vec3<f32>(ox, oy, oz);
}

fn evalTransformPreAndVars(txIdx: u32, inPos: vec3<f32>, rng: ptr<function, u32>) -> vec3<f32> {
  let t = transforms[txIdx];
  var px3 = t.a * inPos.x + t.b * inPos.y + t.c;
  var py3 = t.d * inPos.x + t.e * inPos.y + t.f;
  var pz3 = inPos.z;

  if ((t.flags & TX_FLAG_PRE_FLATTEN) != 0u) {
    pz3 = 0.0;
  }
  if (t.preZTranslateWeight != 0.0) {
    pz3 = pz3 + t.preZTranslateWeight;
  }
  if ((t.flags & TX_FLAG_PRE_ZSCALE) != 0u) {
    pz3 = pz3 * t.preZScaleWeight;
  }
  if (t.preRotateXWeight != 0.0) {
    let ang = t.preRotateXWeight * PI;
    let ca = cos(ang);
    let sa = sin(ang);
    let ry = py3 * ca - pz3 * sa;
    let rz = py3 * sa + pz3 * ca;
    py3 = ry;
    pz3 = rz;
  }
  if (t.preRotateYWeight != 0.0) {
    let ang = t.preRotateYWeight * PI;
    let ca = cos(ang);
    let sa = sin(ang);
    let rx = px3 * ca + pz3 * sa;
    let rz = -px3 * sa + pz3 * ca;
    px3 = rx;
    pz3 = rz;
  }

  let r2 = px3 * px3 + py3 * py3;
  let ctx = VarCtx(px3, py3, pz3, sqrt(r2), r2, safeAtan2(py3, px3), t.c, t.f);

  var nx: f32 = 0.0;
  var ny: f32 = 0.0;
  var nz: f32 = 0.0;

  let vStart = t.varOffset;
  let vEnd = vStart + t.varCount;
  for (var vi = vStart; vi < vEnd; vi = vi + 1u) {
    let entry = varEntries[vi];
    let vOut = evalVariation(entry.opcode, ctx, entry.paramOffset, rng);
    nx = nx + entry.weight * vOut.x;
    ny = ny + entry.weight * vOut.y;
    nz = nz + entry.weight * vOut.z;
  }

  return vec3<f32>(nx, ny, nz);
}

fn applyTransformPost(txIdx: u32, pos: vec3<f32>) -> vec3<f32> {
  let t = transforms[txIdx];
  var nx = pos.x;
  var ny = pos.y;
  var nz = pos.z;

  if ((t.flags & TX_FLAG_POST_ZSCALE) != 0u) {
    nz = nz * t.postZScaleWeight;
  }
  if (t.postZTranslateWeight != 0.0) {
    nz = nz + t.postZTranslateWeight;
  }
  if (t.postRotateXWeight != 0.0) {
    let ang = t.postRotateXWeight * PI;
    let ca = cos(ang);
    let sa = sin(ang);
    let ry = ny * ca - nz * sa;
    let rz = ny * sa + nz * ca;
    ny = ry;
    nz = rz;
  }
  if (t.postRotateYWeight != 0.0) {
    let ang = t.postRotateYWeight * PI;
    let ca = cos(ang);
    let sa = sin(ang);
    let rx = nx * ca + nz * sa;
    let rz = -nx * sa + nz * ca;
    nx = rx;
    nz = rz;
  }
  if ((t.flags & TX_FLAG_FLATTEN) != 0u) {
    nz = 0.0;
  }
  if ((t.flags & TX_FLAG_POST_TRANSFORM) != 0u) {
    let postX = t.pa * nx + t.pb * ny + t.pc;
    let postY = t.pd * nx + t.pe * ny + t.pf;
    nx = postX;
    ny = postY;
  }

  return vec3<f32>(nx, ny, nz);
}
${subflameHelpers}

fn pickTransform(rng: ptr<function, u32>) -> u32 {
  let r = rand01(rng) * u.totalWeight;
  for (var i = 0u; i < u.regularCount; i = i + 1u) {
    if (r <= transforms[i].cumulativeWeight) {
      return i;
    }
  }
  return u.regularCount - 1u;
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  if (tid >= u.totalThreads || u.regularCount == 0u || u.totalWeight <= 0.0) {
    return;
  }

  var st = threadStates[tid];
  var rng = st.rng ^ (u.dispatchSeed * 1664525u + tid * 1013904223u);
  if (rng == 0u) {
    rng = tid * 747796405u + 2891336453u;
  }

  var x = st.x;
  var y = st.y;
  var z = st.z;
  var color = st.color;
  var iter = st.iter;

  let w = i32(u.width);
  let h = i32(u.height);
  let halfW = f32(u.width) * 0.5;
  let halfH = f32(u.height) * 0.5;

  var localPlotted: u32 = 0u;
  var localOnScreen: u32 = 0u;
  var localEscaped: u32 = 0u;

  for (var s = 0u; s < u.stepsPerThread; s = s + 1u) {
    if (iter >= TRAJ_STEPS) {
      x = rand01(&rng) * 2.0 - 1.0;
      y = rand01(&rng) * 2.0 - 1.0;
      z = 0.0;
      color = rand01(&rng);
      iter = 0u;
    }

    let prevX = x;
    let prevY = y;

    let txIdx = pickTransform(&rng);
${regularStepBlock}

    if (
      !isFiniteF32(nextP.x) || !isFiniteF32(nextP.y) || !isFiniteF32(nextP.z) ||
      abs(nextP.x) > ESCAPE_LIMIT || abs(nextP.y) > ESCAPE_LIMIT || abs(nextP.z) > ESCAPE_LIMIT
    ) {
      x = rand01(&rng) * 2.0 - 1.0;
      y = rand01(&rng) * 2.0 - 1.0;
      z = 0.0;
      color = rand01(&rng);
      iter = 0u;
      localEscaped = localEscaped + 1u;
      continue;
    }

    x = nextP.x;
    y = nextP.y;
    z = nextP.z;

    let blend = (1.0 - t.colorSpeed) * 0.5;
    color = color * (1.0 - blend) + t.colorIndex * blend;
    iter = iter + 1u;

    if (iter <= SKIP_ITERS) {
      continue;
    }

    var fx = x;
    var fy = y;
    var fz = z;
    var escaped = false;
${finalLoopBlock}

    if (escaped) {
      localEscaped = localEscaped + 1u;
      continue;
    }

    localPlotted = localPlotted + 1u;

    var sampleColor: f32 = color;
    if (u.coloringMode == 1u) {
      sampleColor = min(1.0, sqrt(fx * fx + fy * fy) * 0.45 * u.colorScale);
    } else if (u.coloringMode == 2u) {
      let vx = x - prevX;
      let vy = y - prevY;
      sampleColor = min(1.0, sqrt(vx * vx + vy * vy) * 0.6 * u.colorScale);
    } else if (u.coloringMode == 3u) {
      sampleColor = clamp((fz * 0.35 + 0.5) * u.colorScale, 0.0, 1.0);
    } else if (u.colorScale != 1.0) {
      let scaled = color * u.colorScale;
      sampleColor = select(scaled - floor(scaled), 0.0, scaled <= 0.0);
    }
${directRgbComputeBlock}

    let dx = fx - u.camX;
    let dy = fy - u.camY;
    var rx: f32;
    var ry: f32;
    var depthZ = fz - u.camZ;

    if (u.has3DCam != 0u) {
      let yx = dx * u.cosYaw + depthZ * u.sinYaw;
      let yz = -dx * u.sinYaw + depthZ * u.cosYaw;
      let py3 = dy * u.cosPitch - yz * u.sinPitch;
      depthZ = dy * u.sinPitch + yz * u.cosPitch;

      rx = yx * u.cosR - py3 * u.sinR;
      ry = yx * u.sinR + py3 * u.cosR;

      if (u.hasBank != 0u) {
        let bx = rx * u.cosBank - ry * u.sinBank;
        let by = rx * u.sinBank + ry * u.cosBank;
        rx = bx;
        ry = by;
      }

      if (u.camPerspective > 0.0) {
        let denom = 1.0 - depthZ * u.camPerspective;
        if (denom <= 0.05) {
          continue;
        }
        let invDenom = 1.0 / denom;
        rx = rx * invDenom;
        ry = ry * invDenom;
      }

      if (u.camDOF > 0.0) {
        let blurRadius = abs(depthZ - u.camZFocus) * u.camDOF * 0.15;
        if (blurRadius > 0.0) {
          let dofAngle = TWO_PI * rand01(&rng);
          let ru = rand01(&rng);
          let radial = select(safePow(ru, 1.0 / u.dofExponent), sqrt(ru), abs(u.dofExponent - 2.0) < 1e-4);
          if (u.dofShape == 1u) {
            let sector = TWO_PI / u.dofSides;
            let halfSector = sector * 0.5;
            let local = (dofAngle - sector * floor(dofAngle / sector)) - halfSector;
            let polyEdge = cos(halfSector) / max(0.15, cos(local));
            let dofRad = radial * blurRadius * polyEdge;
            rx = rx + dofRad * cos(dofAngle);
            ry = ry + dofRad * sin(dofAngle);
          } else if (u.dofShape == 2u) {
            let dofRad = blurRadius * (0.72 + 0.28 * radial);
            rx = rx + dofRad * cos(dofAngle);
            ry = ry + dofRad * sin(dofAngle);
          } else if (u.dofShape == 3u) {
            let lobe = 0.58 + 0.42 * cos(u.dofSides * dofAngle);
            let dofRad = radial * blurRadius * lobe;
            rx = rx + dofRad * cos(dofAngle);
            ry = ry + dofRad * sin(dofAngle);
          } else if (u.dofShape == 4u) {
            let stv = sin(dofAngle);
            let hx = stv * stv * stv;
            let hy = (13.0 * cos(dofAngle) - 5.0 * cos(2.0 * dofAngle) - 2.0 * cos(3.0 * dofAngle) - cos(4.0 * dofAngle)) * 0.0625;
            rx = rx + hx * radial * blurRadius;
            ry = ry + hy * radial * blurRadius;
          } else {
            let dofRad = radial * blurRadius;
            rx = rx + dofRad * cos(dofAngle);
            ry = ry + dofRad * sin(dofAngle);
          }
        }
      }
    } else {
      rx = dx * u.cosR - dy * u.sinR;
      ry = dx * u.sinR + dy * u.cosR;
    }

    let px = i32(floor(halfW + rx * u.scale));
    let py = i32(floor(halfH - ry * u.scale));

    if (px >= 0 && px < w && py >= 0 && py < h) {
      let pixelIdx = u32(py) * u.width + u32(px);
      let zOrd = floatToOrderedU32(depthZ);
      atomicMax(&zBuf[pixelIdx], zOrd);
      localOnScreen = localOnScreen + 1u;
${histogramPlotBlock}
    }
  }

  if (localPlotted > 0u && atomicLoad(&histBuf[u.statsOffset]) < MAX_STATS_PLOTTED) {
    atomicAdd(&histBuf[u.statsOffset], localPlotted);
  }
  if (localOnScreen > 0u && atomicLoad(&histBuf[u.statsOffset + 1u]) < MAX_STATS_PLOTTED) {
    atomicAdd(&histBuf[u.statsOffset + 1u], localOnScreen);
  }
  if (localEscaped > 0u && atomicLoad(&histBuf[u.statsOffset + 2u]) < MAX_STATS_PLOTTED) {
    atomicAdd(&histBuf[u.statsOffset + 2u], localEscaped);
  }

  st.x = x;
  st.y = y;
  st.z = z;
  st.color = color;
  st.rng = rng;
  st.iter = iter;
  threadStates[tid] = st;
}
`;
}
