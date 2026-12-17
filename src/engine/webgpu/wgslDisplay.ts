import { GPU_HIST_COLOR_SCALE } from './wgslVariations';

const _f32Scratch = new Float32Array(1);
const _u32Scratch = new Uint32Array(_f32Scratch.buffer);

export function floatToOrderedU32JS(v: number): number {
  _f32Scratch[0] = v === 0 ? 0 : v;
  const bits = _u32Scratch[0];
  const mask = (bits & 0x80000000) !== 0 ? 0xffffffff : 0x80000000;
  return (bits ^ mask) >>> 0;
}

export function orderedU32ToFloatJS(u: number): number {
  const mask = (u & 0x80000000) === 0 ? 0xffffffff : 0x80000000;
  _u32Scratch[0] = (u ^ mask) >>> 0;
  return _f32Scratch[0];
}

export const Z_EMPTY_ORDERED_U32 = floatToOrderedU32JS(-1e9);
export const Z_EMPTY_THRESH_ORDERED_U32 = floatToOrderedU32JS(-1e8);

export const WGSL_CLEAR_BUFFERS = `
struct ClearParams {
  pixelCount: u32,
  zEmptyOrdered: u32,
  clearFront: u32,
  pad: u32,
};

@group(0) @binding(0) var<uniform> p: ClearParams;
@group(0) @binding(1) var<storage, read_write> zBuf: array<u32>;
@group(0) @binding(2) var<storage, read_write> frontBuf: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.pixelCount) { return; }
  zBuf[i] = p.zEmptyOrdered;
  if (p.clearFront != 0u) {
    frontBuf[i] = 0u;
  }
}
`;

export const WGSL_Z_RANGE_REDUCE = `
struct ZRangeParams {
  pixelCount: u32,
  zEmptyThreshOrdered: u32,
  pad0: u32,
  pad1: u32,
};

@group(0) @binding(0) var<uniform> p: ZRangeParams;
@group(0) @binding(1) var<storage, read> zBuf: array<u32>;
@group(0) @binding(2) var<storage, read_write> zRange: array<atomic<u32>>;

var<workgroup> wgMin: array<u32, 256>;
var<workgroup> wgMax: array<u32, 256>;

@compute @workgroup_size(256)
fn main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let idx = gid.x;
  let local = lid.x;
  var lo: u32 = 0xFFFFFFFFu;
  var hi: u32 = 0u;

  if (idx < p.pixelCount) {
    let z = zBuf[idx];
    if (z > p.zEmptyThreshOrdered) {
      lo = z;
      hi = z;
    }
  }

  wgMin[local] = lo;
  wgMax[local] = hi;
  workgroupBarrier();

  var stride: u32 = 128u;
  while (stride > 0u) {
    if (local < stride) {
      wgMin[local] = min(wgMin[local], wgMin[local + stride]);
      wgMax[local] = max(wgMax[local], wgMax[local + stride]);
    }
    workgroupBarrier();
    stride = stride >> 1u;
  }

  if (local == 0u) {
    if (wgMin[0] != 0xFFFFFFFFu) {
      atomicMin(&zRange[0], wgMin[0]);
    }
    if (wgMax[0] != 0u) {
      atomicMax(&zRange[1], wgMax[0]);
    }
  }
}
`;

export const WGSL_TONEMAP_AND_SHADE = `
const INV_COLOR_SCALE: f32 = ${(1 / GPU_HIST_COLOR_SCALE).toFixed(10)};
const INV_LN10: f32 = 0.43429448190325182765;
const INV_255: f32 = 0.00392156862745098039;
const BG_R: f32 = 7.0;
const BG_G: f32 = 8.0;
const BG_B: f32 = 11.0;

struct ToneUniforms {
  width: u32,
  height: u32,
  shadingMode: u32, // 0=flame, 1=solid, 2=depth
  transparent: u32,
  invGamma: f32,
  brightness: f32,
  vibrancy: f32,
  densityScale: f32,
  normalGain: f32,
  ambient: f32,
  diffuse: f32,
  specular: f32,
  shininess: f32,
  lx: f32,
  ly: f32,
  lz: f32,
  hx: f32,
  hy: f32,
  hz: f32,
  depthFog: f32,
  aoStrength: f32,
  aoRadius: i32,
  zEmptyThreshOrdered: u32,
  forceOpaqueBlack: u32,
  useDirectRgb: u32,
  statsOffset: u32,
  fallbackPlotted: f32,
  pad0: u32,
};

@group(0) @binding(0) var<uniform> u: ToneUniforms;
@group(0) @binding(1) var<storage, read> histBuf: array<u32>;
@group(0) @binding(2) var<storage, read> zBuf: array<u32>;
@group(0) @binding(3) var<storage, read> frontBuf: array<u32>;
@group(0) @binding(4) var<storage, read> zRange: array<u32>;
@group(0) @binding(5) var<storage, read> gradientLUT: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> outPixels: array<u32>;

fn orderedU32ToFloat(v: u32) -> f32 {
  let mask = select(0x80000000u, 0xFFFFFFFFu, (v & 0x80000000u) == 0u);
  return bitcast<f32>(v ^ mask);
}

fn safePowNonNeg(v: f32, e: f32) -> f32 {
  if (v <= 0.0) { return 0.0; }
  return pow(v, e);
}

fn packRgba8(r: f32, g: f32, b: f32, a: f32) -> u32 {
  let rb = u32(clamp(round(r), 0.0, 255.0));
  let gb = u32(clamp(round(g), 0.0, 255.0));
  let bb = u32(clamp(round(b), 0.0, 255.0));
  let ab = u32(clamp(round(a), 0.0, 255.0));
  return rb | (gb << 8u) | (bb << 16u) | (ab << 24u);
}

fn sampleGradient(posRaw: f32) -> vec3<f32> {
  let pos = clamp(posRaw, 0.0, 1.0) * 255.0;
  let idx = min(254u, u32(floor(pos)));
  let frac = pos - f32(idx);
  let c0 = gradientLUT[idx].rgb;
  let c1 = gradientLUT[idx + 1u].rgb;
  return mix(c0, c1, frac);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let x = gid.x;
  let y = gid.y;
  if (x >= u.width || y >= u.height) {
    return;
  }
  let idx = y * u.width + x;
  let transp = (u.transparent != 0u) && (u.forceOpaqueBlack == 0u);

  if (u.shadingMode == 2u) {
    let zOrd = zBuf[idx];
    if (zOrd <= u.zEmptyThreshOrdered) {
      outPixels[idx] = select(packRgba8(0.0, 0.0, 0.0, 255.0), 0u, transp);
      return;
    }
    let zMinOrd = zRange[0];
    let zMaxOrd = zRange[1];
    let hasRange = zMaxOrd > zMinOrd && zMinOrd != 0xFFFFFFFFu;
    var norm: f32 = 0.75;
    if (hasRange) {
      let zMin = orderedU32ToFloat(zMinOrd);
      let zMax = orderedU32ToFloat(zMaxOrd);
      let zVal = orderedU32ToFloat(zOrd);
      let span = max(1e-6, zMax - zMin);
      norm = clamp((zVal - zMin) / span, 0.0, 1.0);
    }
    let v = norm * 255.0;
    outPixels[idx] = packRgba8(v, v, v, 255.0);
    return;
  }

  let directRgb = u.useDirectRgb != 0u;
  let countU = select(histBuf[idx * 2u + 1u], histBuf[idx * 4u + 3u], directRgb);
  if (countU == 0u) {
    outPixels[idx] = select(packRgba8(BG_R, BG_G, BG_B, 255.0), 0u, transp);
    return;
  }

  let gpuPlotted = f32(histBuf[u.statsOffset]);
  let effPlotted = select(u.fallbackPlotted, gpuPlotted, gpuPlotted > 0.0);
  let pixelTotal = max(1.0, f32(u.width) * f32(u.height));
  let avgSamplesPerPixel = max(0.18, (effPlotted / pixelTotal) * u.densityScale);
  let normFactor = 1.0 / avgSamplesPerPixel;

  let count = f32(countU);
  let oneMinusVib = 1.0 - u.vibrancy;

  if (u.shadingMode == 1u) {
    let zOrd0 = zBuf[idx];
    if (zOrd0 <= u.zEmptyThreshOrdered) {
      outPixels[idx] = select(packRgba8(BG_R, BG_G, BG_B, 255.0), 0u, transp);
      return;
    }

    let zMinOrd = zRange[0];
    let zMaxOrd = zRange[1];
    let hasRange = zMaxOrd > zMinOrd && zMinOrd != 0xFFFFFFFFu;
    let zMin = select(0.0, orderedU32ToFloat(zMinOrd), hasRange);
    let zMax = select(1.0, orderedU32ToFloat(zMaxOrd), hasRange);
    let zSpan = select(1.0, max(0.05, zMax - zMin), hasRange);
    let invZSpan = 1.0 / zSpan;
    let depthTol = max(0.02, zSpan * 0.12);
    let invDepthTolSq = 1.0 / (depthTol * depthTol);
    let z0 = orderedU32ToFloat(zOrd0);

    let frontPacked = frontBuf[idx];
    var avgRgb: vec3<f32>;
    if (directRgb) {
      if (frontPacked != 0u) {
        let r5 = f32((frontPacked >> 10u) & 31u) / 31.0;
        let g5 = f32((frontPacked >> 5u) & 31u) / 31.0;
        let b5 = f32(frontPacked & 31u) / 31.0;
        avgRgb = vec3<f32>(r5, g5, b5);
      } else {
        let hBase = idx * 4u;
        let invScaleCount = INV_COLOR_SCALE / count;
        avgRgb = clamp(
          vec3<f32>(
            f32(histBuf[hBase]) * invScaleCount,
            f32(histBuf[hBase + 1u]) * invScaleCount,
            f32(histBuf[hBase + 2u]) * invScaleCount
          ),
          vec3<f32>(0.0),
          vec3<f32>(1.0)
        );
      }
    } else {
      var avgColor: f32;
      if (frontPacked != 0u) {
        avgColor = f32(frontPacked & 0xFFFu) / 4095.0;
      } else {
        avgColor = clamp((f32(histBuf[idx * 2u]) * INV_COLOR_SCALE) / count, 0.0, 1.0);
      }
      avgRgb = sampleGradient(avgColor);
    }
    let baseR = u.vibrancy * avgRgb.r + oneMinusVib * safePowNonNeg(avgRgb.r, u.invGamma);
    let baseG = u.vibrancy * avgRgb.g + oneMinusVib * safePowNonNeg(avgRgb.g, u.invGamma);
    let baseB = u.vibrancy * avgRgb.b + oneMinusVib * safePowNonNeg(avgRgb.b, u.invGamma);

    var sumDx: f32 = 0.0;
    var sumDy: f32 = 0.0;
    var sumWx: f32 = 0.0;
    var sumWy: f32 = 0.0;
    let ix = i32(x);
    let iy = i32(y);
    let wI = i32(u.width);
    let hI = i32(u.height);
    let yMin = max(0, iy - 2);
    let yMax = min(hI - 1, iy + 2);
    let xMin = max(0, ix - 2);
    let xMax = min(wI - 1, ix + 2);

    for (var ny = yMin; ny <= yMax; ny = ny + 1) {
      let dy = ny - iy;
      let nRow = u32(ny) * u.width;
      for (var nx = xMin; nx <= xMax; nx = nx + 1) {
        let dx = nx - ix;
        if (dx == 0 && dy == 0) { continue; }
        let nzOrd = zBuf[nRow + u32(nx)];
        if (nzOrd <= u.zEmptyThreshOrdered) { continue; }
        let nz = orderedU32ToFloat(nzOrd);
        let dz = nz - z0;
        let distSq = f32(dx * dx + dy * dy);
        let wgt = exp(-distSq * 0.35 - dz * dz * invDepthTolSq);
        if (dx != 0) {
          let wx = wgt / abs(f32(dx));
          sumDx = sumDx + (dz / f32(dx)) * wx;
          sumWx = sumWx + wx;
        }
        if (dy != 0) {
          let wy = wgt / abs(f32(dy));
          sumDy = sumDy + (-dz / f32(dy)) * wy;
          sumWy = sumWy + wy;
        }
      }
    }

    let dzdx = select(0.0, (sumDx / sumWx) * u.normalGain, sumWx > 1e-5);
    let dzdy = select(0.0, (sumDy / sumWy) * u.normalGain, sumWy > 1e-5);
    let nLen = sqrt(dzdx * dzdx + dzdy * dzdy + 1.0);
    let nrmX = -dzdx / nLen;
    let nrmY = -dzdy / nLen;
    let nrmZ = 1.0 / nLen;

    var ao: f32 = 1.0;
    if (u.aoStrength > 0.0) {
      let aoMaxDelta = zSpan * 0.35;
      var aoDirsX = array<i32, 8>(-1, 1, 0, 0, -1, 1, -1, 1);
      var aoDirsY = array<i32, 8>(0, 0, -1, 1, -1, -1, 1, 1);
      var occ: f32 = 0.0;
      var samples: f32 = 0.0;
      for (var d = 0u; d < 8u; d = d + 1u) {
        let sx = ix + aoDirsX[d] * u.aoRadius;
        let sy = iy + aoDirsY[d] * u.aoRadius;
        if (sx >= 0 && sx < wI && sy >= 0 && sy < hI) {
          let szOrd = zBuf[u32(sy) * u.width + u32(sx)];
          if (szOrd > u.zEmptyThreshOrdered) {
            samples = samples + 1.0;
            let sz = orderedU32ToFloat(szOrd);
            let diff = sz - z0;
            if (diff > 0.002 && diff < aoMaxDelta) {
              occ = occ + min(1.0, diff / (aoMaxDelta * 0.45));
            }
          }
        }
      }
      if (samples > 0.0) {
        ao = 1.0 - u.aoStrength * min(1.0, occ / samples);
      }
    }

    let ndotl = max(0.0, nrmX * u.lx + nrmY * u.ly + nrmZ * u.lz);
    let ndoth = max(0.0, nrmX * u.hx + nrmY * u.hy + nrmZ * u.hz);
    let spec = select(0.0, safePowNonNeg(ndoth, u.shininess) * u.specular, u.specular > 0.0);
    let rim = safePowNonNeg(1.0 - nrmZ, 2.5) * 0.22;

    let diffTerm = u.ambient * ao + u.diffuse * ndotl * (0.45 + 0.55 * ao);
    let specTerm = spec * (0.35 + 0.65 * ao);

    var rLit = baseR * diffTerm + specTerm + baseR * rim;
    var gLit = baseG * diffTerm + specTerm + baseG * rim;
    var bLit = baseB * diffTerm + specTerm + baseB * rim;

    if (u.depthFog > 0.0 && hasRange) {
      let fogT = clamp((zMax - z0) * invZSpan, 0.0, 1.0) * u.depthFog;
      rLit = mix(rLit, BG_R * INV_255, fogT);
      gLit = mix(gLit, BG_G * INV_255, fogT);
      bLit = mix(bLit, BG_B * INV_255, fogT);
    }

    let normAlpha = count * normFactor;
    let logDensity = log(1.0 + normAlpha * u.brightness * 1.65) * INV_LN10 * 0.38;
    let alpha = min(1.0, logDensity);
    let alphaGamma = safePowNonNeg(alpha, u.invGamma);

    if (transp) {
      outPixels[idx] = packRgba8(
        clamp(rLit, 0.0, 1.0) * 255.0,
        clamp(gLit, 0.0, 1.0) * 255.0,
        clamp(bLit, 0.0, 1.0) * 255.0,
        alphaGamma * 255.0
      );
    } else {
      let rOut = clamp(rLit, 0.0, 1.0) * alphaGamma;
      let gOut = clamp(gLit, 0.0, 1.0) * alphaGamma;
      let bOut = clamp(bLit, 0.0, 1.0) * alphaGamma;
      outPixels[idx] = packRgba8(
        BG_R + rOut * (255.0 - BG_R),
        BG_G + gOut * (255.0 - BG_G),
        BG_B + bOut * (255.0 - BG_B),
        255.0
      );
    }
    return;
  }

  // Standard Flame Log-Density Mode
  let normAlpha = count * normFactor;
  let logDensity = log(1.0 + normAlpha * u.brightness) * INV_LN10 * 0.34;
  let alpha = min(1.0, logDensity);
  let alphaGamma = safePowNonNeg(alpha, u.invGamma);

  var avgRgb: vec3<f32>;
  if (directRgb) {
    let hBase = idx * 4u;
    let invScaleCount = INV_COLOR_SCALE / count;
    avgRgb = clamp(
      vec3<f32>(
        f32(histBuf[hBase]) * invScaleCount,
        f32(histBuf[hBase + 1u]) * invScaleCount,
        f32(histBuf[hBase + 2u]) * invScaleCount
      ),
      vec3<f32>(0.0),
      vec3<f32>(1.0)
    );
  } else {
    let avgColor = clamp((f32(histBuf[idx * 2u]) * INV_COLOR_SCALE) / count, 0.0, 1.0);
    avgRgb = sampleGradient(avgColor);
  }

  if (transp) {
    let rCol = u.vibrancy * avgRgb.r + oneMinusVib * safePowNonNeg(avgRgb.r, u.invGamma);
    let gCol = u.vibrancy * avgRgb.g + oneMinusVib * safePowNonNeg(avgRgb.g, u.invGamma);
    let bCol = u.vibrancy * avgRgb.b + oneMinusVib * safePowNonNeg(avgRgb.b, u.invGamma);
    outPixels[idx] = packRgba8(rCol * 255.0, gCol * 255.0, bCol * 255.0, alphaGamma * 255.0);
  } else {
    let rOut = u.vibrancy * (avgRgb.r * alphaGamma) + oneMinusVib * safePowNonNeg(min(1.0, avgRgb.r * alpha), u.invGamma);
    let gOut = u.vibrancy * (avgRgb.g * alphaGamma) + oneMinusVib * safePowNonNeg(min(1.0, avgRgb.g * alpha), u.invGamma);
    let bOut = u.vibrancy * (avgRgb.b * alphaGamma) + oneMinusVib * safePowNonNeg(min(1.0, avgRgb.b * alpha), u.invGamma);
    outPixels[idx] = packRgba8(
      BG_R + rOut * (255.0 - BG_R),
      BG_G + gOut * (255.0 - BG_G),
      BG_B + bOut * (255.0 - BG_B),
      255.0
    );
  }
}
`;

export const WGSL_DENOISE_AND_TONEMAP = `
const INV_COLOR_SCALE: f32 = ${(1 / GPU_HIST_COLOR_SCALE).toFixed(10)};
const INV_LN10: f32 = 0.43429448190325182765;
const BG_R: f32 = 7.0;
const BG_G: f32 = 8.0;
const BG_B: f32 = 11.0;
const NOISE_FLOOR: f32 = 0.5;
const CORE_JUMP_RATIO: f32 = 5.656854249492381;

struct DenoiseToneUniforms {
  width: u32,
  height: u32,
  transparent: u32,
  maxRadius: i32,
  invGamma: f32,
  brightness: f32,
  vibrancy: f32,
  densityScale: f32,
  bypassThreshold: f32,
  invTwoSigmaSpatial1Sq: f32,
  invTwoSigmaSpatial2Sq: f32,
  invTwoSigmaColorSq: f32,
  strength: f32,
  useDirectRgb: u32,
  statsOffset: u32,
  fallbackPlotted: f32,
};

@group(0) @binding(0) var<uniform> u: DenoiseToneUniforms;
@group(0) @binding(1) var<storage, read> histBuf: array<u32>;
@group(0) @binding(2) var<storage, read> gradientLUT: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> outPixels: array<u32>;

fn safePowNonNeg(v: f32, e: f32) -> f32 {
  if (v <= 0.0) { return 0.0; }
  return pow(v, e);
}

fn packRgba8(r: f32, g: f32, b: f32, a: f32) -> u32 {
  let rb = u32(clamp(round(r), 0.0, 255.0));
  let gb = u32(clamp(round(g), 0.0, 255.0));
  let bb = u32(clamp(round(b), 0.0, 255.0));
  let ab = u32(clamp(round(a), 0.0, 255.0));
  return rb | (gb << 8u) | (bb << 16u) | (ab << 24u);
}

fn sampleGradient(posRaw: f32) -> vec3<f32> {
  let pos = clamp(posRaw, 0.0, 1.0) * 255.0;
  let idx = min(254u, u32(floor(pos)));
  let frac = pos - f32(idx);
  let c0 = gradientLUT[idx].rgb;
  let c1 = gradientLUT[idx + 1u].rgb;
  return mix(c0, c1, frac);
}

fn fastExpNeg(x: f32) -> f32 {
  if (x <= 0.0) { return 1.0; }
  if (x >= 12.0) { return 0.0; }
  return exp(-x);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let x = gid.x;
  let y = gid.y;
  if (x >= u.width || y >= u.height) {
    return;
  }

  let idx = y * u.width + x;
  let transp = u.transparent != 0u;
  let directRgb = u.useDirectRgb != 0u;
  let bgPixel = select(packRgba8(BG_R, BG_G, BG_B, 255.0), 0u, transp);

  let centerHits = f32(select(histBuf[idx * 2u + 1u], histBuf[idx * 4u + 3u], directRgb));
  if (centerHits <= 0.0) {
    outPixels[idx] = bgPixel;
    return;
  }

  let gpuPlotted = f32(histBuf[u.statsOffset]);
  let effPlotted = select(u.fallbackPlotted, gpuPlotted, gpuPlotted > 0.0);
  let pixelTotal = max(1.0, f32(u.width) * f32(u.height));
  let avgSamplesPerPixel = max(0.18, (effPlotted / pixelTotal) * u.densityScale);
  let normFactor = 1.0 / avgSamplesPerPixel;

  var finalHits: f32 = centerHits;
  var avgRgb: vec3<f32>;

  if (directRgb) {
    let cBase = idx * 4u;
    let invC = INV_COLOR_SCALE / centerHits;
    let centerRgb = clamp(
      vec3<f32>(
        f32(histBuf[cBase]) * invC,
        f32(histBuf[cBase + 1u]) * invC,
        f32(histBuf[cBase + 2u]) * invC
      ),
      vec3<f32>(0.0),
      vec3<f32>(1.0)
    );
    avgRgb = centerRgb;

    if (u.strength > 0.0 && centerHits < u.bypassThreshold) {
      let radius: i32 = select(1, u.maxRadius, centerHits <= 1.5);
      let invTwoSigmaSpatialSq = select(u.invTwoSigmaSpatial1Sq, u.invTwoSigmaSpatial2Sq, radius >= 2);
      let coreJumpLimit = (centerHits + 1.0) * CORE_JUMP_RATIO;

      let ix = i32(x);
      let iy = i32(y);
      let minY = max(0, iy - radius);
      let maxY = min(i32(u.height) - 1, iy + radius);
      let minX = max(0, ix - radius);
      let maxX = min(i32(u.width) - 1, ix + radius);

      var sumSpatialWeight: f32 = 0.0;
      var sumDensity: f32 = 0.0;
      var sumColorWeight: f32 = 0.0;
      var sumRgb: vec3<f32> = vec3<f32>(0.0);
      var neighborHitCount: u32 = 0u;

      for (var ny = minY; ny <= maxY; ny = ny + 1) {
        let dy = f32(ny - iy);
        let dySq = dy * dy;
        let nRowOffset = u32(ny) * u.width;

        for (var nx = minX; nx <= maxX; nx = nx + 1) {
          let dx = f32(nx - ix);
          let spatialWeight = exp(-(dx * dx + dySq) * invTwoSigmaSpatialSq);
          let nIdx = (nRowOffset + u32(nx)) * 4u;
          let nHits = f32(histBuf[nIdx + 3u]);

          if (nHits > 0.0) {
            var densityWeight = spatialWeight;
            if (nHits > coreJumpLimit) {
              let logRatio = log2((nHits + 1.0) / (centerHits + 1.0));
              densityWeight = densityWeight * fastExpNeg((logRatio - 2.5) * 0.85);
            }
            sumSpatialWeight = sumSpatialWeight + densityWeight;
            sumDensity = sumDensity + nHits * densityWeight;

            if (nx != ix || ny != iy) {
              neighborHitCount = neighborHitCount + 1u;
            }

            let invN = INV_COLOR_SCALE / nHits;
            let nRgb = vec3<f32>(
              f32(histBuf[nIdx]) * invN,
              f32(histBuf[nIdx + 1u]) * invN,
              f32(histBuf[nIdx + 2u]) * invN
            );
            let dRgb = centerRgb - nRgb;
            let rangeWeight = fastExpNeg(dot(dRgb, dRgb) * 0.5 * u.invTwoSigmaColorSq);
            let colorWeight = spatialWeight * nHits * rangeWeight;

            sumColorWeight = sumColorWeight + colorWeight;
            sumRgb = sumRgb + nRgb * colorWeight;
          } else {
            sumSpatialWeight = sumSpatialWeight + spatialWeight;
          }
        }
      }

      if (centerHits < NOISE_FLOOR && neighborHitCount == 0u) {
        outPixels[idx] = bgPixel;
        return;
      }

      if (sumSpatialWeight > 0.0 && sumColorWeight > 0.0) {
        finalHits = sumDensity / sumSpatialWeight;
        avgRgb = clamp(sumRgb / sumColorWeight, vec3<f32>(0.0), vec3<f32>(1.0));
      } else {
        outPixels[idx] = bgPixel;
        return;
      }
    }
  } else {
    var finalAvgColor: f32 = clamp((f32(histBuf[idx * 2u]) * INV_COLOR_SCALE) / centerHits, 0.0, 1.0);

    if (u.strength > 0.0 && centerHits < u.bypassThreshold) {
      let radius: i32 = select(1, u.maxRadius, centerHits <= 1.5);
      let invTwoSigmaSpatialSq = select(u.invTwoSigmaSpatial1Sq, u.invTwoSigmaSpatial2Sq, radius >= 2);
      let centerColor = (f32(histBuf[idx * 2u]) * INV_COLOR_SCALE) / centerHits;
      let coreJumpLimit = (centerHits + 1.0) * CORE_JUMP_RATIO;

      let ix = i32(x);
      let iy = i32(y);
      let minY = max(0, iy - radius);
      let maxY = min(i32(u.height) - 1, iy + radius);
      let minX = max(0, ix - radius);
      let maxX = min(i32(u.width) - 1, ix + radius);

      var sumSpatialWeight: f32 = 0.0;
      var sumDensity: f32 = 0.0;
      var sumColorWeight: f32 = 0.0;
      var sumColor: f32 = 0.0;
      var neighborHitCount: u32 = 0u;

      for (var ny = minY; ny <= maxY; ny = ny + 1) {
        let dy = f32(ny - iy);
        let dySq = dy * dy;
        let nRowOffset = u32(ny) * u.width;

        for (var nx = minX; nx <= maxX; nx = nx + 1) {
          let dx = f32(nx - ix);
          let spatialWeight = exp(-(dx * dx + dySq) * invTwoSigmaSpatialSq);
          let nIdx = (nRowOffset + u32(nx)) * 2u;
          let nHits = f32(histBuf[nIdx + 1u]);

          if (nHits > 0.0) {
            var densityWeight = spatialWeight;
            if (nHits > coreJumpLimit) {
              let logRatio = log2((nHits + 1.0) / (centerHits + 1.0));
              densityWeight = densityWeight * fastExpNeg((logRatio - 2.5) * 0.85);
            }
            sumSpatialWeight = sumSpatialWeight + densityWeight;
            sumDensity = sumDensity + nHits * densityWeight;

            if (nx != ix || ny != iy) {
              neighborHitCount = neighborHitCount + 1u;
            }

            let nColor = (f32(histBuf[nIdx]) * INV_COLOR_SCALE) / nHits;
            let dColor = centerColor - nColor;
            let rangeWeight = fastExpNeg(dColor * dColor * u.invTwoSigmaColorSq);
            let colorWeight = spatialWeight * nHits * rangeWeight;

            sumColorWeight = sumColorWeight + colorWeight;
            sumColor = sumColor + nColor * colorWeight;
          } else {
            sumSpatialWeight = sumSpatialWeight + spatialWeight;
          }
        }
      }

      if (centerHits < NOISE_FLOOR && neighborHitCount == 0u) {
        outPixels[idx] = bgPixel;
        return;
      }

      if (sumSpatialWeight > 0.0 && sumColorWeight > 0.0) {
        finalHits = sumDensity / sumSpatialWeight;
        finalAvgColor = clamp(sumColor / sumColorWeight, 0.0, 1.0);
      } else {
        outPixels[idx] = bgPixel;
        return;
      }
    }

    avgRgb = sampleGradient(finalAvgColor);
  }

  let normAlpha = finalHits * normFactor;
  let logDensity = log(1.0 + normAlpha * u.brightness) * INV_LN10 * 0.34;
  let alpha = min(1.0, logDensity);
  let alphaGamma = safePowNonNeg(alpha, u.invGamma);
  let oneMinusVib = 1.0 - u.vibrancy;

  if (transp) {
    let rCol = u.vibrancy * avgRgb.r + oneMinusVib * safePowNonNeg(avgRgb.r, u.invGamma);
    let gCol = u.vibrancy * avgRgb.g + oneMinusVib * safePowNonNeg(avgRgb.g, u.invGamma);
    let bCol = u.vibrancy * avgRgb.b + oneMinusVib * safePowNonNeg(avgRgb.b, u.invGamma);
    outPixels[idx] = packRgba8(rCol * 255.0, gCol * 255.0, bCol * 255.0, alphaGamma * 255.0);
  } else {
    let rOut = u.vibrancy * (avgRgb.r * alphaGamma) + oneMinusVib * safePowNonNeg(min(1.0, avgRgb.r * alpha), u.invGamma);
    let gOut = u.vibrancy * (avgRgb.g * alphaGamma) + oneMinusVib * safePowNonNeg(min(1.0, avgRgb.g * alpha), u.invGamma);
    let bOut = u.vibrancy * (avgRgb.b * alphaGamma) + oneMinusVib * safePowNonNeg(min(1.0, avgRgb.b * alpha), u.invGamma);
    outPixels[idx] = packRgba8(
      BG_R + rOut * (255.0 - BG_R),
      BG_G + gOut * (255.0 - BG_G),
      BG_B + bOut * (255.0 - BG_B),
      255.0
    );
  }
}
`;

export const WGSL_POST_GRADE = `
struct PostGradeUniforms {
  pixelCount: u32,
  transparent: u32,
  useColorMat: u32,
  pad0: u32,
  m0: f32, m1: f32, m2: f32, pad1: f32,
  m3: f32, m4: f32, m5: f32, pad2: f32,
  m6: f32, m7: f32, m8: f32, pad3: f32,
};

@group(0) @binding(0) var<uniform> u: PostGradeUniforms;
@group(0) @binding(1) var<storage, read> srcPixels: array<u32>;
@group(0) @binding(2) var<storage, read> postLUT: array<u32>;
@group(0) @binding(3) var<storage, read_write> dstPixels: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= u.pixelCount) { return; }

  let px = srcPixels[i];
  let a = (px >> 24u) & 0xFFu;
  if (u.transparent != 0u && a == 0u) {
    dstPixels[i] = 0u;
    return;
  }

  let rLut = f32(postLUT[px & 0xFFu]);
  let gLut = f32(postLUT[(px >> 8u) & 0xFFu]);
  let bLut = f32(postLUT[(px >> 16u) & 0xFFu]);

  var rOut = rLut;
  var gOut = gLut;
  var bOut = bLut;

  if (u.useColorMat != 0u) {
    rOut = clamp(u.m0 * rLut + u.m1 * gLut + u.m2 * bLut, 0.0, 255.0);
    gOut = clamp(u.m3 * rLut + u.m4 * gLut + u.m5 * bLut, 0.0, 255.0);
    bOut = clamp(u.m6 * rLut + u.m7 * gLut + u.m8 * bLut, 0.0, 255.0);
  }

  let rb = u32(round(rOut));
  let gb = u32(round(gOut));
  let bb = u32(round(bOut));
  let ab = select(255u, a, u.transparent != 0u);
  dstPixels[i] = rb | (gb << 8u) | (bb << 16u) | (ab << 24u);
}
`;

export const WGSL_BLOOM_EXTRACT = `
const INV_255: f32 = 0.00392156862745098039;

struct BloomUniforms {
  width: u32,
  height: u32,
  bw: u32,
  bh: u32,
  threshold: f32,
  invThresholdRange: f32,
  intensity: f32,
  radius: i32,
  transparent: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};

@group(0) @binding(0) var<uniform> u: BloomUniforms;
@group(0) @binding(1) var<storage, read> srcPixels: array<u32>;
@group(0) @binding(2) var<storage, read_write> bloomA: array<vec4<f32>>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let bx = gid.x;
  let by = gid.y;
  if (bx >= u.bw || by >= u.bh) { return; }

  let sx0 = bx * 2u;
  let sx1 = min(u.width - 1u, sx0 + 1u);
  let sy0 = by * 2u;
  let sy1 = min(u.height - 1u, sy0 + 1u);

  let p0 = srcPixels[sy0 * u.width + sx0];
  let p1 = srcPixels[sy0 * u.width + sx1];
  let p2 = srcPixels[sy1 * u.width + sx0];
  let p3 = srcPixels[sy1 * u.width + sx1];
  var samples = array<u32, 4>(p0, p1, p2, p3);

  var acc = vec3<f32>(0.0, 0.0, 0.0);
  for (var k = 0u; k < 4u; k = k + 1u) {
    let px = samples[k];
    let aNorm = select(1.0, f32((px >> 24u) & 0xFFu) * INV_255, u.transparent != 0u);
    if (aNorm <= 0.0) { continue; }
    let r = f32(px & 0xFFu) * INV_255 * aNorm;
    let g = f32((px >> 8u) & 0xFFu) * INV_255 * aNorm;
    let b = f32((px >> 16u) & 0xFFu) * INV_255 * aNorm;
    let lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum > u.threshold) {
      let w = (lum - u.threshold) * u.invThresholdRange;
      acc = acc + vec3<f32>(r, g, b) * w;
    }
  }

  bloomA[by * u.bw + bx] = vec4<f32>(acc * 0.25, 0.0);
}
`;

export const WGSL_BLOOM_BLUR_H = `
struct BloomUniforms {
  width: u32,
  height: u32,
  bw: u32,
  bh: u32,
  threshold: f32,
  invThresholdRange: f32,
  intensity: f32,
  radius: i32,
  transparent: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};

@group(0) @binding(0) var<uniform> u: BloomUniforms;
@group(0) @binding(1) var<storage, read> src: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4<f32>>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let bx = i32(gid.x);
  let by = i32(gid.y);
  let bwI = i32(u.bw);
  let bhI = i32(u.bh);
  if (bx >= bwI || by >= bhI) { return; }

  let rowBase = u32(by) * u.bw;
  var acc = vec3<f32>(0.0, 0.0, 0.0);
  let rad = u.radius;
  for (var dx = -rad; dx <= rad; dx = dx + 1) {
    let cx = clamp(bx + dx, 0, bwI - 1);
    acc = acc + src[rowBase + u32(cx)].rgb;
  }
  let invWin = 1.0 / f32(rad * 2 + 1);
  dst[rowBase + u32(bx)] = vec4<f32>(acc * invWin, 0.0);
}
`;

export const WGSL_BLOOM_BLUR_V = `
struct BloomUniforms {
  width: u32,
  height: u32,
  bw: u32,
  bh: u32,
  threshold: f32,
  invThresholdRange: f32,
  intensity: f32,
  radius: i32,
  transparent: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};

@group(0) @binding(0) var<uniform> u: BloomUniforms;
@group(0) @binding(1) var<storage, read> src: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4<f32>>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let bx = i32(gid.x);
  let by = i32(gid.y);
  let bwI = i32(u.bw);
  let bhI = i32(u.bh);
  if (bx >= bwI || by >= bhI) { return; }

  var acc = vec3<f32>(0.0, 0.0, 0.0);
  let rad = u.radius;
  for (var dy = -rad; dy <= rad; dy = dy + 1) {
    let cy = clamp(by + dy, 0, bhI - 1);
    acc = acc + src[u32(cy) * u.bw + u32(bx)].rgb;
  }
  let invWin = 1.0 / f32(rad * 2 + 1);
  dst[u32(by) * u.bw + u32(bx)] = vec4<f32>(acc * invWin, 0.0);
}
`;

export const WGSL_BLOOM_COMPOSITE = `
const INV_255: f32 = 0.00392156862745098039;

struct BloomUniforms {
  width: u32,
  height: u32,
  bw: u32,
  bh: u32,
  threshold: f32,
  invThresholdRange: f32,
  intensity: f32,
  radius: i32,
  transparent: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};

@group(0) @binding(0) var<uniform> u: BloomUniforms;
@group(0) @binding(1) var<storage, read> bloomBuf: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> pixels: array<u32>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let x = gid.x;
  let y = gid.y;
  if (x >= u.width || y >= u.height) { return; }

  let scaleX = f32(u.bw) / f32(u.width);
  let scaleY = f32(u.bh) / f32(u.height);
  let maxBx = f32(u.bw - 1u);
  let maxBy = f32(u.bh - 1u);

  let fx = (f32(x) + 0.5) * scaleX - 0.5;
  let fy = (f32(y) + 0.5) * scaleY - 0.5;
  let x0 = u32(clamp(floor(fx), 0.0, maxBx));
  let y0 = u32(clamp(floor(fy), 0.0, maxBy));
  let x1 = min(u.bw - 1u, x0 + 1u);
  let y1 = min(u.bh - 1u, y0 + 1u);
  let wx = select(fx - f32(x0), 0.0, fx < 0.0 || fx >= maxBx);
  let wy = select(fy - f32(y0), 0.0, fy < 0.0 || fy >= maxBy);

  let c00 = bloomBuf[y0 * u.bw + x0].rgb;
  let c10 = bloomBuf[y0 * u.bw + x1].rgb;
  let c01 = bloomBuf[y1 * u.bw + x0].rgb;
  let c11 = bloomBuf[y1 * u.bw + x1].rgb;

  let glow = clamp(mix(mix(c00, c10, wx), mix(c01, c11, wx), wy) * u.intensity, vec3<f32>(0.0), vec3<f32>(1.0));
  if (glow.r <= 1e-4 && glow.g <= 1e-4 && glow.b <= 1e-4) {
    return;
  }

  let idx = y * u.width + x;
  let px = pixels[idx];
  let sr = f32(px & 0xFFu) * INV_255;
  let sg = f32((px >> 8u) & 0xFFu) * INV_255;
  let sb = f32((px >> 16u) & 0xFFu) * INV_255;

  if (u.transparent != 0u) {
    let srcA = f32((px >> 24u) & 0xFFu) * INV_255;
    let pR = sr * srcA;
    let pG = sg * srcA;
    let pB = sb * srcA;
    let outPR = 1.0 - (1.0 - pR) * (1.0 - glow.r);
    let outPG = 1.0 - (1.0 - pG) * (1.0 - glow.g);
    let outPB = 1.0 - (1.0 - pB) * (1.0 - glow.b);
    let glowA = max(glow.r, max(glow.g, glow.b));
    let outA = 1.0 - (1.0 - srcA) * (1.0 - glowA);
    if (outA > 1e-4) {
      let invOutA = 255.0 / outA;
      let rb = u32(clamp(round(outPR * invOutA), 0.0, 255.0));
      let gb = u32(clamp(round(outPG * invOutA), 0.0, 255.0));
      let bb = u32(clamp(round(outPB * invOutA), 0.0, 255.0));
      let ab = u32(clamp(round(outA * 255.0), 0.0, 255.0));
      pixels[idx] = rb | (gb << 8u) | (bb << 16u) | (ab << 24u);
    }
  } else {
    let rb = u32(clamp(round((1.0 - (1.0 - sr) * (1.0 - glow.r)) * 255.0), 0.0, 255.0));
    let gb = u32(clamp(round((1.0 - (1.0 - sg) * (1.0 - glow.g)) * 255.0), 0.0, 255.0));
    let bb = u32(clamp(round((1.0 - (1.0 - sb) * (1.0 - glow.b)) * 255.0), 0.0, 255.0));
    pixels[idx] = rb | (gb << 8u) | (bb << 16u) | (255u << 24u);
  }
}
`;

export const WGSL_PRESENT_RENDER = `
const INV_255: f32 = 0.00392156862745098039;

struct PresentUniforms {
  width: u32,
  height: u32,
  pad0: u32,
  pad1: u32,
};

@group(0) @binding(0) var<uniform> u: PresentUniforms;
@group(0) @binding(1) var<storage, read> pixels: array<u32>;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(3.0, 1.0),
    vec2<f32>(-1.0, 1.0)
  );
  var out: VSOut;
  out.pos = vec4<f32>(positions[vid], 0.0, 1.0);
  return out;
}

@fragment
fn fs_main(@builtin(position) fragPos: vec4<f32>) -> @location(0) vec4<f32> {
  let x = min(u.width - 1u, u32(fragPos.x));
  let y = min(u.height - 1u, u32(fragPos.y));
  let px = pixels[y * u.width + x];
  let r = f32(px & 0xFFu) * INV_255;
  let g = f32((px >> 8u) & 0xFFu) * INV_255;
  let b = f32((px >> 16u) & 0xFFu) * INV_255;
  let a = f32((px >> 24u) & 0xFFu) * INV_255;
  // Output premultiplied alpha for alphaMode: 'premultiplied' canvas compositing
  return vec4<f32>(r * a, g * a, b * a, a);
}
`;
