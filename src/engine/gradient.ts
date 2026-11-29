import type { GradientStop } from '../types/flame';

export interface GradientPreset {
  id: string;
  name: string;
  stops: GradientStop[];
}

export const GRADIENT_PRESETS: readonly GradientPreset[] = [
  {
    id: 'electric-cyan',
    name: 'Electric Cyan',
    stops: [
      { position: 0.0, color: '#071230' },
      { position: 0.25, color: '#0d47a1' },
      { position: 0.55, color: '#00b4d8' },
      { position: 0.82, color: '#48f5d3' },
      { position: 1.0, color: '#e6fcff' },
    ],
  },
  {
    id: 'solar-flare',
    name: 'Solar Flare',
    stops: [
      { position: 0.0, color: '#1f0618' },
      { position: 0.28, color: '#8f162c' },
      { position: 0.56, color: '#eb4d1e' },
      { position: 0.82, color: '#ffae26' },
      { position: 1.0, color: '#fff5bf' },
    ],
  },
  {
    id: 'nebula-violet',
    name: 'Nebula Violet',
    stops: [
      { position: 0.0, color: '#10072b' },
      { position: 0.28, color: '#4e1f9c' },
      { position: 0.56, color: '#a834d6' },
      { position: 0.82, color: '#f45da8' },
      { position: 1.0, color: '#ffd9e6' },
    ],
  },
  {
    id: 'emerald-abyss',
    name: 'Emerald Abyss',
    stops: [
      { position: 0.0, color: '#041419' },
      { position: 0.28, color: '#0a4d44' },
      { position: 0.58, color: '#10b981' },
      { position: 0.84, color: '#7bf29d' },
      { position: 1.0, color: '#e8ffed' },
    ],
  },
  {
    id: 'gold-obsidian',
    name: 'Gold & Obsidian',
    stops: [
      { position: 0.0, color: '#0c0d14' },
      { position: 0.28, color: '#33271e' },
      { position: 0.56, color: '#9e6c24' },
      { position: 0.82, color: '#f0b83a' },
      { position: 1.0, color: '#fff3c4' },
    ],
  },
  {
    id: 'pastel-aurora',
    name: 'Pastel Aurora',
    stops: [
      { position: 0.0, color: '#272c61' },
      { position: 0.26, color: '#5aa6e8' },
      { position: 0.54, color: '#78e8c8' },
      { position: 0.8, color: '#f5c2e7' },
      { position: 1.0, color: '#ffebb8' },
    ],
  },
];

export const MIN_GRADIENT_STOPS = 2;
export const MAX_GRADIENT_STOPS = 256;

const FALLBACK_STOPS: readonly GradientStop[] = GRADIENT_PRESETS[0].stops;
const GOLDEN_RATIO_CONJUGATE = 0.6180339887498949;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function parseHexColor(hex: string): [number, number, number] {
  const cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  } else if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [255, 255, 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function isHardGradient(stops: readonly GradientStop[]): boolean {
  return stops.length > 0 && stops.some((stop) => Boolean(stop.hard));
}

export function setGradientHardMode(
  stops: readonly GradientStop[],
  hard: boolean
): GradientStop[] {
  return normalizeGradientStops(
    stops.map((stop) =>
      hard
        ? { position: stop.position, color: stop.color, hard: true }
        : { position: stop.position, color: stop.color }
    )
  );
}

export function normalizeGradientStops(stops: readonly GradientStop[]): GradientStop[] {
  const source = stops.length > 0 ? stops : FALLBACK_STOPS;
  return source
    .map((stop) => {
      const normalized: GradientStop = {
        position: clamp01(stop.position),
        color: stop.color,
      };
      if (stop.hard) {
        normalized.hard = true;
      }
      return normalized;
    })
    .sort((a, b) => a.position - b.position);
}

export function cloneGradientStops(stops: readonly GradientStop[]): GradientStop[] {
  return stops.map((stop) => {
    const cloned: GradientStop = {
      position: clamp01(stop.position),
      color: stop.color,
    };
    if (stop.hard) {
      cloned.hard = true;
    }
    return cloned;
  });
}

export function buildGradientLUT(stops: readonly GradientStop[]): Uint8ClampedArray {
  const sorted = normalizeGradientStops(stops);
  const parsed = sorted.map((stop) => ({
    position: stop.position,
    rgb: parseHexColor(stop.color),
    hard: Boolean(stop.hard),
  }));

  const lut = new Uint8ClampedArray(256 * 3);
  const lastIndex = parsed.length - 1;

  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const base = i * 3;

    if (t <= parsed[0].position || lastIndex === 0) {
      lut[base] = parsed[0].rgb[0];
      lut[base + 1] = parsed[0].rgb[1];
      lut[base + 2] = parsed[0].rgb[2];
      continue;
    }

    if (t >= parsed[lastIndex].position) {
      lut[base] = parsed[lastIndex].rgb[0];
      lut[base + 1] = parsed[lastIndex].rgb[1];
      lut[base + 2] = parsed[lastIndex].rgb[2];
      continue;
    }

    let left = parsed[0];
    let right = parsed[lastIndex];
    for (let j = 0; j < lastIndex; j++) {
      if (t >= parsed[j].position && t <= parsed[j + 1].position) {
        left = parsed[j];
        right = parsed[j + 1];
        break;
      }
    }

    if (left.hard || right.hard) {
      const mid = (left.position + right.position) * 0.5;
      const chosen = t < mid ? left.rgb : right.rgb;
      lut[base] = chosen[0];
      lut[base + 1] = chosen[1];
      lut[base + 2] = chosen[2];
      continue;
    }

    const span = right.position - left.position;
    const localT = span > 1e-6 ? (t - left.position) / span : 0;
    lut[base] = Math.round(left.rgb[0] + (right.rgb[0] - left.rgb[0]) * localT);
    lut[base + 1] = Math.round(left.rgb[1] + (right.rgb[1] - left.rgb[1]) * localT);
    lut[base + 2] = Math.round(left.rgb[2] + (right.rgb[2] - left.rgb[2]) * localT);
  }

  return lut;
}

export function buildGradientCSS(stops: readonly GradientStop[]): string {
  const sorted = normalizeGradientStops(stops);
  if (sorted.length === 1) {
    return `linear-gradient(90deg, ${sorted[0].color} 0%, ${sorted[0].color} 100%)`;
  }

  if (isHardGradient(sorted)) {
    const entries: string[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const startPct =
        i === 0 ? 0 : ((sorted[i - 1].position + sorted[i].position) * 0.5) * 100;
      const endPct =
        i === sorted.length - 1
          ? 100
          : ((sorted[i].position + sorted[i + 1].position) * 0.5) * 100;
      entries.push(`${sorted[i].color} ${startPct.toFixed(2)}%`);
      entries.push(`${sorted[i].color} ${endPct.toFixed(2)}%`);
    }
    return `linear-gradient(90deg, ${entries.join(', ')})`;
  }

  const entries = sorted.map(
    (stop) => `${stop.color} ${(stop.position * 100).toFixed(1)}%`
  );
  return `linear-gradient(90deg, ${entries.join(', ')})`;
}

export function sampleGradientColor(lut: Uint8ClampedArray, colorIndex: number): string {
  const clamped = clamp01(colorIndex);
  const idx = Math.min(255, Math.floor(clamped * 255)) * 3;
  return `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`;
}

export function sampleGradientHexAt(
  stops: readonly GradientStop[],
  position: number
): string {
  const lut = buildGradientLUT(stops);
  const clamped = clamp01(position);
  const idx = Math.min(255, Math.round(clamped * 255)) * 3;
  return rgbToHex(lut[idx], lut[idx + 1], lut[idx + 2]);
}

export function reverseGradientStops(stops: readonly GradientStop[]): GradientStop[] {
  return normalizeGradientStops(
    stops.map((stop) => {
      const reversed: GradientStop = {
        position: Number((1 - clamp01(stop.position)).toFixed(4)),
        color: stop.color,
      };
      if (stop.hard) {
        reversed.hard = true;
      }
      return reversed;
    })
  );
}

export function reverseGradientColors(stops: readonly GradientStop[]): GradientStop[] {
  const sorted = normalizeGradientStops(stops);
  const len = sorted.length;
  return sorted.map((stop, index) => {
    const nextStop: GradientStop = {
      position: stop.position,
      color: sorted[len - 1 - index].color,
    };
    if (stop.hard) {
      nextStop.hard = true;
    }
    return nextStop;
  });
}

export function applyColorsToStops(
  targetStops: readonly GradientStop[],
  sourceStops: readonly GradientStop[]
): GradientStop[] {
  const sortedTarget = normalizeGradientStops(targetStops);
  const hardSource = isHardGradient(sourceStops);
  const lut = buildGradientLUT(sourceStops);

  return sortedTarget.map((stop) => {
    const scaled = clamp01(stop.position) * 255;
    let color: string;
    if (hardSource) {
      const idx = Math.min(255, Math.round(scaled)) * 3;
      color = rgbToHex(lut[idx], lut[idx + 1], lut[idx + 2]);
    } else {
      const idx0 = Math.min(255, Math.floor(scaled));
      const idx1 = Math.min(255, Math.ceil(scaled));
      const frac = scaled - idx0;
      const base0 = idx0 * 3;
      const base1 = idx1 * 3;
      color = rgbToHex(
        lut[base0] + (lut[base1] - lut[base0]) * frac,
        lut[base0 + 1] + (lut[base1 + 1] - lut[base0 + 1]) * frac,
        lut[base0 + 2] + (lut[base1 + 2] - lut[base0 + 2]) * frac
      );
    }

    const updated: GradientStop = {
      position: stop.position,
      color,
    };
    if (stop.hard) {
      updated.hard = true;
    }
    return updated;
  });
}

export function resampleGradientStops(
  stops: readonly GradientStop[],
  targetCount: number
): GradientStop[] {
  const count = Math.max(
    MIN_GRADIENT_STOPS,
    Math.min(MAX_GRADIENT_STOPS, Math.round(Number.isFinite(targetCount) ? targetCount : 5))
  );
  const hard = isHardGradient(stops);
  const lut = buildGradientLUT(stops);
  const resampled: GradientStop[] = [];

  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const scaled = t * 255;
    let r: number;
    let g: number;
    let b: number;

    if (hard) {
      const idx = Math.min(255, Math.round(scaled)) * 3;
      r = lut[idx];
      g = lut[idx + 1];
      b = lut[idx + 2];
    } else {
      const idx0 = Math.min(255, Math.floor(scaled));
      const idx1 = Math.min(255, Math.ceil(scaled));
      const frac = scaled - idx0;
      const base0 = idx0 * 3;
      const base1 = idx1 * 3;
      r = lut[base0] + (lut[base1] - lut[base0]) * frac;
      g = lut[base0 + 1] + (lut[base1 + 1] - lut[base0 + 1]) * frac;
      b = lut[base0 + 2] + (lut[base1 + 2] - lut[base0 + 2]) * frac;
    }

    const entry: GradientStop = {
      position: Number(t.toFixed(4)),
      color: rgbToHex(r, g, b),
    };
    if (hard) {
      entry.hard = true;
    }
    resampled.push(entry);
  }

  return normalizeGradientStops(resampled);
}

export function generateRandomGradient(
  requestedStopCount?: number,
  hard = false
): GradientStop[] {
  const stopCount =
    typeof requestedStopCount === 'number' && Number.isFinite(requestedStopCount)
      ? Math.max(MIN_GRADIENT_STOPS, Math.min(MAX_GRADIENT_STOPS, Math.round(requestedStopCount)))
      : 4 + Math.floor(Math.random() * 3);

  if (hard) {
    const maxJitter = stopCount > 10 ? 0 : Math.min(0.08, 0.28 / (stopCount - 1));
    const stops: GradientStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const t = i / (stopCount - 1);
      const jitter =
        i === 0 || i === stopCount - 1 || maxJitter === 0
          ? 0
          : (Math.random() - 0.5) * maxJitter;
      const position = Number(clamp01(t + jitter).toFixed(4));
      const r = Math.floor(Math.random() * 256);
      const g = Math.floor(Math.random() * 256);
      const b = Math.floor(Math.random() * 256);
      stops.push({
        position,
        color: rgbToHex(r, g, b),
        hard: true,
      });
    }
    return normalizeGradientStops(stops);
  }

  const baseHue = Math.random() * 360;
  const direction = Math.random() < 0.5 ? 1 : -1;
  const hueStride = 34 + GOLDEN_RATIO_CONJUGATE * 52 + Math.random() * 24;
  const accentJump = GOLDEN_RATIO_CONJUGATE * 360;

  // For high stop counts (JWildfire-style palettes), generate rich multi-band anchors
  // and resample across all requested stops so the palette stays cohesive instead of noisy.
  if (stopCount > 10) {
    const anchorCount = Math.min(stopCount, 6 + Math.floor(Math.random() * 7));
    const anchors: GradientStop[] = [];
    const accentIndex = 1 + Math.floor(Math.random() * (anchorCount - 2));
    const useAccentJump = Math.random() < 0.5;
    const waveFreq = 1 + Math.floor(Math.random() * 3);
    const wavePhase = Math.random() * Math.PI * 2;

    for (let i = 0; i < anchorCount; i++) {
      const t = i / (anchorCount - 1);
      const jitter = i === 0 || i === anchorCount - 1 ? 0 : (Math.random() - 0.5) * (0.35 / (anchorCount - 1));
      const position = Number(clamp01(t + jitter).toFixed(4));

      let hue = baseHue + direction * i * hueStride;
      if (useAccentJump && i === accentIndex) {
        hue = baseHue + direction * accentJump;
      }

      const wave = Math.sin(t * Math.PI * waveFreq + wavePhase) * 0.5 + 0.5;
      const baseLightness = 14 + Math.pow(t, 0.85) * 62 + (wave - 0.5) * 28;
      const saturation = 62 + Math.random() * 34;

      anchors.push({
        position,
        color: hslToHex(hue, saturation, Math.max(8, Math.min(94, baseLightness))),
      });
    }

    return resampleGradientStops(anchors, stopCount);
  }

  const accentIndex = stopCount > 2 ? 1 + Math.floor(Math.random() * (stopCount - 2)) : -1;
  const useAccentJump = stopCount > 2 && Math.random() < 0.45;
  const maxJitter = Math.min(0.08, 0.28 / (stopCount - 1));

  const stops: GradientStop[] = [];
  for (let i = 0; i < stopCount; i++) {
    const t = i / (stopCount - 1);
    const jitter = i === 0 || i === stopCount - 1 ? 0 : (Math.random() - 0.5) * maxJitter;
    const position = Number(clamp01(t + jitter).toFixed(4));

    let hue = baseHue + direction * i * hueStride;
    if (useAccentJump && i === accentIndex) {
      hue = baseHue + direction * accentJump;
    }

    const luminanceCurve = Math.pow(t, 0.88);
    const lightness = 12 + luminanceCurve * 76 + (Math.random() - 0.5) * 6;
    const saturation =
      i === 0
        ? 58 + Math.random() * 22
        : i === stopCount - 1
          ? 64 + Math.random() * 28
          : 74 + Math.random() * 22;

    stops.push({
      position,
      color: hslToHex(hue, saturation, Math.max(8, Math.min(94, lightness))),
    });
  }

  return normalizeGradientStops(stops);
}

export function randomizeGradientColors(stops: readonly GradientStop[]): GradientStop[] {
  const sorted = normalizeGradientStops(stops);
  const hard = isHardGradient(sorted);
  const generated = generateRandomGradient(sorted.length, hard);

  return sorted.map((stop, index) => {
    const updated: GradientStop = {
      position: stop.position,
      color: generated[index]?.color ?? stop.color,
    };
    if (stop.hard) {
      updated.hard = true;
    }
    return updated;
  });
}

export function interleaveGradientColor(
  stops: readonly GradientStop[],
  color: string
): GradientStop[] {
  const sorted = normalizeGradientStops(stops);
  if (sorted.length < 2 || sorted.length >= MAX_GRADIENT_STOPS) {
    return sorted;
  }

  const hard = isHardGradient(sorted);
  const gapCount = sorted.length - 1;
  const availableSlots = MAX_GRADIENT_STOPS - sorted.length;

  const gapsToInsert = new Set<number>();
  if (availableSlots >= gapCount) {
    for (let i = 0; i < gapCount; i++) {
      gapsToInsert.add(i);
    }
  } else {
    for (let k = 0; k < availableSlots; k++) {
      const gapIdx = Math.min(
        gapCount - 1,
        Math.floor(((k + 0.5) * gapCount) / availableSlots)
      );
      gapsToInsert.add(gapIdx);
    }
  }

  const next: GradientStop[] = [];
  for (let i = 0; i < sorted.length; i++) {
    next.push(sorted[i]);
    if (i < gapCount && gapsToInsert.has(i)) {
      const mid = Number(((sorted[i].position + sorted[i + 1].position) * 0.5).toFixed(4));
      const inserted: GradientStop = { position: mid, color };
      if (hard) {
        inserted.hard = true;
      }
      next.push(inserted);
    }
  }

  return normalizeGradientStops(next);
}

export function rotateGradientStops(
  stops: readonly GradientStop[],
  stepCount: number
): GradientStop[] {
  const sorted = normalizeGradientStops(stops);
  const len = sorted.length;
  if (len < 2 || stepCount === 0) {
    return sorted;
  }

  const shift = ((Math.trunc(stepCount) % len) + len) % len;
  if (shift === 0) {
    return sorted;
  }

  return sorted.map((stop, index) => {
    const sourceIndex = (index - shift + len) % len;
    const rotated: GradientStop = {
      position: stop.position,
      color: sorted[sourceIndex].color,
    };
    if (stop.hard) {
      rotated.hard = true;
    }
    return rotated;
  });
}

export function gradientStopsMatch(
  aStops: readonly GradientStop[],
  bStops: readonly GradientStop[]
): boolean {
  const a = normalizeGradientStops(aStops);
  const b = normalizeGradientStops(bStops);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      Math.abs(a[i].position - b[i].position) > 0.005 ||
      a[i].color.toLowerCase() !== b[i].color.toLowerCase() ||
      Boolean(a[i].hard) !== Boolean(b[i].hard)
    ) {
      return false;
    }
  }
  return true;
}

export function findMatchingGradientPresetId(
  stops: readonly GradientStop[]
): string | null {
  for (const preset of GRADIENT_PRESETS) {
    if (gradientStopsMatch(stops, preset.stops)) {
      return preset.id;
    }
  }
  return null;
}

export function parseMapGradient(content: string): GradientStop[] {
  const lines = content.split(/\r?\n/);
  const colors: [number, number, number][] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';') || line.startsWith('//')) {
      continue;
    }

    const match = line.match(
      /^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:$|[\s,#;/])/
    );
    if (!match) continue;

    const r = Number.parseInt(match[1], 10);
    const g = Number.parseInt(match[2], 10);
    const b = Number.parseInt(match[3], 10);
    if (r > 255 || g > 255 || b > 255) continue;

    colors.push([r, g, b]);
  }

  if (colors.length < MIN_GRADIENT_STOPS) {
    throw new Error('Could not find at least 2 valid RGB color entries in this .map file.');
  }

  let sampled = colors;
  if (colors.length > MAX_GRADIENT_STOPS) {
    sampled = [];
    for (let i = 0; i < MAX_GRADIENT_STOPS; i++) {
      const srcIdx = Math.round((i / (MAX_GRADIENT_STOPS - 1)) * (colors.length - 1));
      sampled.push(colors[srcIdx]);
    }
  }

  const last = sampled.length - 1;
  const stops: GradientStop[] = sampled.map(([r, g, b], index) => ({
    position: Number((index / last).toFixed(4)),
    color: rgbToHex(r, g, b),
  }));

  return normalizeGradientStops(stops);
}

