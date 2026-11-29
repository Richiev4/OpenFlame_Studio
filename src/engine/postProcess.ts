import type { CurvePoint, PostProcessSettings } from '../types/flame';

export const DEFAULT_CURVE_POINTS: readonly CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

export const DEFAULT_POST_PROCESS_SETTINGS: Readonly<PostProcessSettings> = {
  enabled: true,
  blackPoint: 0.0,
  whitePoint: 1.0,
  highlightCompression: 0.0,
  curvePoints: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  hueShift: 0,
  saturation: 1.0,
  contrast: 1.0,
  bloomEnabled: false,
  bloomThreshold: 0.7,
  bloomIntensity: 0.4,
  bloomRadius: 14,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

export function normalizeCurvePoints(points?: readonly CurvePoint[]): CurvePoint[] {
  if (!Array.isArray(points) || points.length === 0) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  }

  const sanitized = points
    .filter(
      (pt): pt is CurvePoint =>
        typeof pt === 'object' &&
        pt !== null &&
        typeof pt.x === 'number' &&
        typeof pt.y === 'number' &&
        Number.isFinite(pt.x) &&
        Number.isFinite(pt.y)
    )
    .map((pt) => ({ x: clamp01(pt.x), y: clamp01(pt.y) }))
    .sort((a, b) => a.x - b.x);

  if (sanitized.length === 0) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  }

  const deduped: CurvePoint[] = [];
  for (let i = 0; i < sanitized.length; i++) {
    const pt = sanitized[i];
    const prev = deduped[deduped.length - 1];
    if (!prev || pt.x - prev.x >= 1e-4) {
      deduped.push(pt);
    } else {
      prev.y = pt.y;
    }
  }

  if (deduped[0].x > 1e-4) {
    deduped.unshift({ x: 0, y: 0 });
  } else {
    deduped[0].x = 0;
  }

  const last = deduped[deduped.length - 1];
  if (last.x < 1 - 1e-4) {
    deduped.push({ x: 1, y: 1 });
  } else {
    last.x = 1;
  }

  return deduped;
}

export function createDefaultPostProcessSettings(): PostProcessSettings {
  return {
    ...DEFAULT_POST_PROCESS_SETTINGS,
    curvePoints: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  };
}

export function clonePostProcessSettings(
  settings?: Partial<PostProcessSettings> | null
): PostProcessSettings {
  if (!settings) {
    return createDefaultPostProcessSettings();
  }
  const d = DEFAULT_POST_PROCESS_SETTINGS;
  return {
    enabled: typeof settings.enabled === 'boolean' ? settings.enabled : d.enabled,
    blackPoint: clamp(settings.blackPoint ?? d.blackPoint, 0.0, 0.5),
    whitePoint: clamp(settings.whitePoint ?? d.whitePoint, 0.5, 1.5),
    highlightCompression: clamp(
      settings.highlightCompression ?? d.highlightCompression,
      0.0,
      1.0
    ),
    curvePoints: normalizeCurvePoints(settings.curvePoints),
    hueShift: clamp(settings.hueShift ?? d.hueShift, -180, 180),
    saturation: clamp(settings.saturation ?? d.saturation, 0.0, 2.0),
    contrast: clamp(settings.contrast ?? d.contrast, 0.5, 1.5),
    bloomEnabled:
      typeof settings.bloomEnabled === 'boolean'
        ? settings.bloomEnabled
        : d.bloomEnabled,
    bloomThreshold: clamp(settings.bloomThreshold ?? d.bloomThreshold, 0.3, 0.95),
    bloomIntensity: clamp(settings.bloomIntensity ?? d.bloomIntensity, 0.0, 1.5),
    bloomRadius: clamp(Math.round(settings.bloomRadius ?? d.bloomRadius), 4, 32),
  };
}

export function isCurveIdentity(points: readonly CurvePoint[]): boolean {
  const normalized = normalizeCurvePoints(points);
  if (normalized.length !== 2) return false;
  return (
    Math.abs(normalized[0].x) < 1e-4 &&
    Math.abs(normalized[0].y) < 1e-4 &&
    Math.abs(normalized[1].x - 1) < 1e-4 &&
    Math.abs(normalized[1].y - 1) < 1e-4
  );
}

export function isPostProcessIdentity(settings: PostProcessSettings): boolean {
  if (!settings.enabled) return true;
  return (
    Math.abs(settings.blackPoint) < 1e-4 &&
    Math.abs(settings.whitePoint - 1.0) < 1e-4 &&
    Math.abs(settings.highlightCompression) < 1e-4 &&
    isCurveIdentity(settings.curvePoints) &&
    Math.abs(settings.hueShift) < 1e-4 &&
    Math.abs(settings.saturation - 1.0) < 1e-4 &&
    Math.abs(settings.contrast - 1.0) < 1e-4 &&
    (!settings.bloomEnabled || settings.bloomIntensity <= 1e-4)
  );
}

export interface MonotoneSpline {
  points: CurvePoint[];
  evaluate: (x: number) => number;
}

export function createMonotoneCubicSpline(
  rawPoints: readonly CurvePoint[]
): MonotoneSpline {
  const pts = normalizeCurvePoints(rawPoints);
  const n = pts.length;

  if (n <= 2) {
    const p0 = pts[0];
    const p1 = pts[n - 1];
    const dy = p1.y - p0.y;
    return {
      points: pts,
      evaluate: (x: number) => clamp01(p0.y + clamp01(x) * dy),
    };
  }

  const h = new Float64Array(n - 1);
  const delta = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    delta[i] = (pts[i + 1].y - pts[i].y) / h[i];
  }

  const m = new Float64Array(n);
  m[0] = delta[0];
  m[n - 1] = delta[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1] * delta[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (delta[i - 1] + delta[i]) * 0.5;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(delta[i]) < 1e-8) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const alpha = m[i] / delta[i];
      const beta = m[i + 1] / delta[i];
      const magSq = alpha * alpha + beta * beta;
      if (magSq > 9) {
        const tau = 3 / Math.sqrt(magSq);
        m[i] = tau * alpha * delta[i];
        m[i + 1] = tau * beta * delta[i];
      }
    }
  }

  const evaluate = (rawX: number): number => {
    const x = clamp01(rawX);
    if (x <= pts[0].x) return pts[0].y;
    if (x >= pts[n - 1].x) return pts[n - 1].y;

    let lo = 0;
    let hi = n - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (x < pts[mid].x) {
        hi = mid - 1;
      } else if (x > pts[mid + 1].x) {
        lo = mid + 1;
      } else {
        lo = mid;
        break;
      }
    }

    const idx = Math.max(0, Math.min(n - 2, lo));
    const segH = h[idx];
    const t = (x - pts[idx].x) / segH;
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const y =
      h00 * pts[idx].y +
      h10 * segH * m[idx] +
      h01 * pts[idx + 1].y +
      h11 * segH * m[idx + 1];

    return clamp01(y);
  };

  return { points: pts, evaluate };
}

export function buildPostProcessLUT(settings: PostProcessSettings): Uint8Array {
  const lut = new Uint8Array(256);
  const blackPoint = clamp(settings.blackPoint, 0.0, 0.5);
  const whitePoint = clamp(settings.whitePoint, 0.5, 1.5);
  const denom = Math.max(0.01, whitePoint - blackPoint);
  const invDenom = 1 / denom;
  const highlightCompression = clamp(settings.highlightCompression, 0.0, 1.0);
  const contrast = clamp(settings.contrast, 0.5, 1.5);
  const spline = createMonotoneCubicSpline(settings.curvePoints);
  const applyCurve = !isCurveIdentity(spline.points);

  for (let i = 0; i < 256; i++) {
    let v = (i / 255 - blackPoint) * invDenom;
    if (v < 0) v = 0;

    if (highlightCompression > 0 && v > 0) {
      v = v / (1 + v * highlightCompression);
    }

    if (v > 1) v = 1;

    if (applyCurve) {
      v = spline.evaluate(v);
    }

    if (Math.abs(contrast - 1.0) > 1e-4) {
      v = (v - 0.5) * contrast + 0.5;
    }

    const out = Math.round(clamp01(v) * 255);
    lut[i] = out;
  }

  return lut;
}

function buildColorMatrix(hueShiftDeg: number, saturation: number): Float32Array {
  const rad = (hueShiftDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const h00 = 0.213 + 0.787 * cosA - 0.213 * sinA;
  const h01 = 0.715 - 0.715 * cosA - 0.715 * sinA;
  const h02 = 0.072 - 0.072 * cosA + 0.928 * sinA;

  const h10 = 0.213 - 0.213 * cosA + 0.143 * sinA;
  const h11 = 0.715 + 0.285 * cosA + 0.14 * sinA;
  const h12 = 0.072 - 0.072 * cosA - 0.283 * sinA;

  const h20 = 0.213 - 0.213 * cosA - 0.787 * sinA;
  const h21 = 0.715 - 0.715 * cosA + 0.715 * sinA;
  const h22 = 0.072 + 0.928 * cosA + 0.072 * sinA;

  const s = clamp(saturation, 0.0, 2.0);
  const invS = 1 - s;
  const lr = 0.2126 * invS;
  const lg = 0.7152 * invS;
  const lb = 0.0722 * invS;

  const s00 = lr + s;
  const s01 = lg;
  const s02 = lb;
  const s10 = lr;
  const s11 = lg + s;
  const s12 = lb;
  const s20 = lr;
  const s21 = lg;
  const s22 = lb + s;

  const m = new Float32Array(9);
  m[0] = s00 * h00 + s01 * h10 + s02 * h20;
  m[1] = s00 * h01 + s01 * h11 + s02 * h21;
  m[2] = s00 * h02 + s01 * h12 + s02 * h22;

  m[3] = s10 * h00 + s11 * h10 + s12 * h20;
  m[4] = s10 * h01 + s11 * h11 + s12 * h21;
  m[5] = s10 * h02 + s11 * h12 + s12 * h22;

  m[6] = s20 * h00 + s21 * h10 + s22 * h20;
  m[7] = s20 * h01 + s21 * h11 + s22 * h21;
  m[8] = s20 * h02 + s21 * h12 + s22 * h22;
  return m;
}

function boxBlurHorizontalRGB(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number
): void {
  const windowSize = radius * 2 + 1;
  const invWindow = 1 / windowSize;

  for (let y = 0; y < height; y++) {
    const rowBase = y * width * 3;
    const firstR = src[rowBase];
    const firstG = src[rowBase + 1];
    const firstB = src[rowBase + 2];

    let sumR = firstR * (radius + 1);
    let sumG = firstG * (radius + 1);
    let sumB = firstB * (radius + 1);

    for (let x = 1; x <= radius; x++) {
      const clampedX = x < width ? x : width - 1;
      const idx = rowBase + clampedX * 3;
      sumR += src[idx];
      sumG += src[idx + 1];
      sumB += src[idx + 2];
    }

    for (let x = 0; x < width; x++) {
      const outIdx = rowBase + x * 3;
      dst[outIdx] = sumR * invWindow;
      dst[outIdx + 1] = sumG * invWindow;
      dst[outIdx + 2] = sumB * invWindow;

      const addX = x + radius + 1 < width ? x + radius + 1 : width - 1;
      const remX = x - radius > 0 ? x - radius : 0;
      const addIdx = rowBase + addX * 3;
      const remIdx = rowBase + remX * 3;

      sumR += src[addIdx] - src[remIdx];
      sumG += src[addIdx + 1] - src[remIdx + 1];
      sumB += src[addIdx + 2] - src[remIdx + 2];
    }
  }
}

function boxBlurVerticalRGB(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number
): void {
  const stride = width * 3;
  const windowSize = radius * 2 + 1;
  const invWindow = 1 / windowSize;
  const lastRow = height - 1;

  for (let x = 0; x < width; x++) {
    const colOffset = x * 3;
    const firstR = src[colOffset];
    const firstG = src[colOffset + 1];
    const firstB = src[colOffset + 2];

    let sumR = firstR * (radius + 1);
    let sumG = firstG * (radius + 1);
    let sumB = firstB * (radius + 1);

    for (let y = 1; y <= radius; y++) {
      const clampedY = y < height ? y : lastRow;
      const idx = clampedY * stride + colOffset;
      sumR += src[idx];
      sumG += src[idx + 1];
      sumB += src[idx + 2];
    }

    for (let y = 0; y < height; y++) {
      const outIdx = y * stride + colOffset;
      dst[outIdx] = sumR * invWindow;
      dst[outIdx + 1] = sumG * invWindow;
      dst[outIdx + 2] = sumB * invWindow;

      const addY = y + radius + 1 < height ? y + radius + 1 : lastRow;
      const remY = y - radius > 0 ? y - radius : 0;
      const addIdx = addY * stride + colOffset;
      const remIdx = remY * stride + colOffset;

      sumR += src[addIdx] - src[remIdx];
      sumG += src[addIdx + 1] - src[remIdx + 1];
      sumB += src[addIdx + 2] - src[remIdx + 2];
    }
  }
}

function applyThresholdBloom(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  threshold: number,
  intensity: number,
  radius: number,
  transparentBackground: boolean
): void {
  const bw = Math.max(1, (width + 1) >> 1);
  const bh = Math.max(1, (height + 1) >> 1);
  const bufA = new Float32Array(bw * bh * 3);
  const bufB = new Float32Array(bw * bh * 3);

  const inv255 = 1 / 255;
  const invThresholdRange = 1 / Math.max(0.05, 1 - threshold);

  for (let by = 0; by < bh; by++) {
    const sy0 = by * 2;
    const sy1 = sy0 + 1 < height ? sy0 + 1 : sy0;
    const row0 = sy0 * width;
    const row1 = sy1 * width;

    for (let bx = 0; bx < bw; bx++) {
      const sx0 = bx * 2;
      const sx1 = sx0 + 1 < width ? sx0 + 1 : sx0;

      let accR = 0;
      let accG = 0;
      let accB = 0;

      const p0 = (row0 + sx0) * 4;
      const p1 = (row0 + sx1) * 4;
      const p2 = (row1 + sx0) * 4;
      const p3 = (row1 + sx1) * 4;

      const offsets = [p0, p1, p2, p3];
      for (let k = 0; k < 4; k++) {
        const idx = offsets[k];
        const aNorm = transparentBackground ? data[idx + 3] * inv255 : 1;
        if (aNorm <= 0) continue;

        const r = data[idx] * inv255 * aNorm;
        const g = data[idx + 1] * inv255 * aNorm;
        const b = data[idx + 2] * inv255 * aNorm;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

        if (lum > threshold) {
          const w = (lum - threshold) * invThresholdRange;
          accR += r * w;
          accG += g * w;
          accB += b * w;
        }
      }

      const dstIdx = (by * bw + bx) * 3;
      bufA[dstIdx] = accR * 0.25;
      bufA[dstIdx + 1] = accG * 0.25;
      bufA[dstIdx + 2] = accB * 0.25;
    }
  }

  const halfRadius = Math.max(1, Math.round(radius * 0.5));
  const passRadius = Math.max(1, Math.round(halfRadius * 0.7));

  boxBlurHorizontalRGB(bufA, bufB, bw, bh, passRadius);
  boxBlurVerticalRGB(bufB, bufA, bw, bh, passRadius);
  boxBlurHorizontalRGB(bufA, bufB, bw, bh, passRadius);
  boxBlurVerticalRGB(bufB, bufA, bw, bh, passRadius);

  const scaleX = bw / width;
  const scaleY = bh / height;
  const maxBx = bw - 1;
  const maxBy = bh - 1;

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = fy < 0 ? 0 : fy >= maxBy ? maxBy : Math.floor(fy);
    const y1 = y0 < maxBy ? y0 + 1 : maxBy;
    const wy = fy < 0 ? 0 : fy >= maxBy ? 0 : fy - y0;
    const invWy = 1 - wy;
    const rowOffset0 = y0 * bw;
    const rowOffset1 = y1 * bw;
    const dstRow = y * width;

    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = fx < 0 ? 0 : fx >= maxBx ? maxBx : Math.floor(fx);
      const x1 = x0 < maxBx ? x0 + 1 : maxBx;
      const wx = fx < 0 ? 0 : fx >= maxBx ? 0 : fx - x0;
      const invWx = 1 - wx;

      const w00 = invWx * invWy;
      const w10 = wx * invWy;
      const w01 = invWx * wy;
      const w11 = wx * wy;

      const i00 = (rowOffset0 + x0) * 3;
      const i10 = (rowOffset0 + x1) * 3;
      const i01 = (rowOffset1 + x0) * 3;
      const i11 = (rowOffset1 + x1) * 3;

      let gr =
        (bufA[i00] * w00 + bufA[i10] * w10 + bufA[i01] * w01 + bufA[i11] * w11) *
        intensity;
      let gg =
        (bufA[i00 + 1] * w00 +
          bufA[i10 + 1] * w10 +
          bufA[i01 + 1] * w01 +
          bufA[i11 + 1] * w11) *
        intensity;
      let gb =
        (bufA[i00 + 2] * w00 +
          bufA[i10 + 2] * w10 +
          bufA[i01 + 2] * w01 +
          bufA[i11 + 2] * w11) *
        intensity;

      if (gr <= 1e-4 && gg <= 1e-4 && gb <= 1e-4) {
        continue;
      }

      if (gr > 1) gr = 1;
      if (gg > 1) gg = 1;
      if (gb > 1) gb = 1;

      const idx = (dstRow + x) * 4;
      if (transparentBackground) {
        const srcA = data[idx + 3] * inv255;
        const pR = data[idx] * inv255 * srcA;
        const pG = data[idx + 1] * inv255 * srcA;
        const pB = data[idx + 2] * inv255 * srcA;

        const outPR = 1 - (1 - pR) * (1 - gr);
        const outPG = 1 - (1 - pG) * (1 - gg);
        const outPB = 1 - (1 - pB) * (1 - gb);
        const glowAlpha = Math.max(gr, gg, gb);
        const outA = 1 - (1 - srcA) * (1 - glowAlpha);

        if (outA > 1e-4) {
          const invOutA = 255 / outA;
          data[idx] = Math.min(255, Math.round(outPR * invOutA));
          data[idx + 1] = Math.min(255, Math.round(outPG * invOutA));
          data[idx + 2] = Math.min(255, Math.round(outPB * invOutA));
          data[idx + 3] = Math.min(255, Math.round(outA * 255));
        }
      } else {
        const sr = data[idx] * inv255;
        const sg = data[idx + 1] * inv255;
        const sb = data[idx + 2] * inv255;

        data[idx] = Math.round((1 - (1 - sr) * (1 - gr)) * 255);
        data[idx + 1] = Math.round((1 - (1 - sg) * (1 - gg)) * 255);
        data[idx + 2] = Math.round((1 - (1 - sb) * (1 - gb)) * 255);
      }
    }
  }
}

export function applyPostProcess(
  sourceImageData: ImageData,
  settings: PostProcessSettings,
  transparentBackground: boolean
): ImageData {
  const { width, height } = sourceImageData;
  const src = sourceImageData.data;
  const dst = new Uint8ClampedArray(src.length);

  if (!settings.enabled || isPostProcessIdentity(settings)) {
    dst.set(src);
    return new ImageData(dst, width, height);
  }

  const lut = buildPostProcessLUT(settings);
  const needsColorGrade =
    Math.abs(settings.hueShift) > 1e-4 || Math.abs(settings.saturation - 1.0) > 1e-4;
  const colorMat = needsColorGrade
    ? buildColorMatrix(settings.hueShift, settings.saturation)
    : null;

  const pixelCount = width * height;
  if (colorMat) {
    const m0 = colorMat[0];
    const m1 = colorMat[1];
    const m2 = colorMat[2];
    const m3 = colorMat[3];
    const m4 = colorMat[4];
    const m5 = colorMat[5];
    const m6 = colorMat[6];
    const m7 = colorMat[7];
    const m8 = colorMat[8];

    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const alpha = src[idx + 3];

      if (transparentBackground && alpha === 0) {
        dst[idx] = 0;
        dst[idx + 1] = 0;
        dst[idx + 2] = 0;
        dst[idx + 3] = 0;
        continue;
      }

      const r = lut[src[idx]];
      const g = lut[src[idx + 1]];
      const b = lut[src[idx + 2]];

      const nr = m0 * r + m1 * g + m2 * b;
      const ng = m3 * r + m4 * g + m5 * b;
      const nb = m6 * r + m7 * g + m8 * b;

      dst[idx] = nr <= 0 ? 0 : nr >= 255 ? 255 : nr + 0.5;
      dst[idx + 1] = ng <= 0 ? 0 : ng >= 255 ? 255 : ng + 0.5;
      dst[idx + 2] = nb <= 0 ? 0 : nb >= 255 ? 255 : nb + 0.5;
      dst[idx + 3] = transparentBackground ? alpha : 255;
    }
  } else {
    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const alpha = src[idx + 3];

      if (transparentBackground && alpha === 0) {
        dst[idx] = 0;
        dst[idx + 1] = 0;
        dst[idx + 2] = 0;
        dst[idx + 3] = 0;
        continue;
      }

      dst[idx] = lut[src[idx]];
      dst[idx + 1] = lut[src[idx + 1]];
      dst[idx + 2] = lut[src[idx + 2]];
      dst[idx + 3] = transparentBackground ? alpha : 255;
    }
  }

  if (settings.bloomEnabled && settings.bloomIntensity > 1e-4) {
    applyThresholdBloom(
      dst,
      width,
      height,
      clamp(settings.bloomThreshold, 0.3, 0.95),
      clamp(settings.bloomIntensity, 0.0, 1.5),
      clamp(Math.round(settings.bloomRadius), 4, 32),
      transparentBackground
    );
  }

  return new ImageData(dst, width, height);
}
