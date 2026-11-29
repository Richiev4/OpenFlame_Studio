const EXP_LUT_SIZE = 4096;
const EXP_LUT_MAX = 12;
const EXP_LUT_SCALE = (EXP_LUT_SIZE - 1) / EXP_LUT_MAX;

const EXP_LUT = new Float32Array(EXP_LUT_SIZE);
for (let i = 0; i < EXP_LUT_SIZE; i++) {
  EXP_LUT[i] = Math.exp(-(i / EXP_LUT_SCALE));
}

function fastExpNeg(x: number): number {
  if (x <= 0) return 1;
  if (x >= EXP_LUT_MAX) return 0;
  return EXP_LUT[(x * EXP_LUT_SCALE) | 0];
}

function buildSpatialKernel(radius: number, sigmaSpatial: number): Float32Array {
  const span = radius * 2 + 1;
  const kernel = new Float32Array(span * span);
  const invTwoSigmaSq = 1 / (2 * sigmaSpatial * sigmaSpatial);

  for (let dy = -radius; dy <= radius; dy++) {
    const rowOffset = (dy + radius) * span;
    for (let dx = -radius; dx <= radius; dx++) {
      kernel[rowOffset + (dx + radius)] = Math.exp(
        -(dx * dx + dy * dy) * invTwoSigmaSq
      );
    }
  }

  return kernel;
}

const NOISE_FLOOR = 0.5;
const HIGH_DENSITY_BASE = 4;
const CORE_JUMP_RATIO = 5.656854249492381; // 2^2.5

/**
 * Hit-Normalized Density Estimation for fractal flame histograms.
 * Supports stride-2 ([colorSum, hits]) and stride-4 ([R, G, B, hits]) layouts.
 * Skips empty background pixels, leaves dense filaments untouched, and separates
 * spatial density smoothing from hit-only normalized color averaging.
 */
export function denoiseHistogram(
  histogram: Float32Array,
  width: number,
  height: number,
  strength: number
): Float32Array {
  const pixelCount = width * height;
  const out = new Float32Array(histogram.length);

  if (pixelCount <= 0 || !Number.isFinite(strength) || strength <= 0) {
    out.set(histogram);
    return out;
  }

  const clampedStrength = Math.max(0.05, Math.min(1.0, strength));
  const stride = histogram.length >= pixelCount * 4 ? 4 : 2;
  const bypassThreshold = HIGH_DENSITY_BASE * (0.6 + 0.4 * clampedStrength);
  const maxRadius = clampedStrength >= 0.8 ? 2 : 1;

  const kernels: readonly (Float32Array | null)[] = [
    null,
    buildSpatialKernel(1, Math.max(0.6, 0.5 + 0.35 * clampedStrength)),
    maxRadius >= 2
      ? buildSpatialKernel(2, Math.max(0.85, 0.75 + 0.45 * clampedStrength))
      : null,
  ];

  const sigmaColor = 0.14 + clampedStrength * 0.16;
  const invTwoSigmaColorSq = 1 / (2 * sigmaColor * sigmaColor);

  if (stride === 4) {
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width;

      for (let x = 0; x < width; x++) {
        const centerIdx = (rowOffset + x) * 4;
        const centerHits = histogram[centerIdx + 3];

        if (centerHits <= 0) {
          continue;
        }

        if (centerHits >= bypassThreshold) {
          out[centerIdx] = histogram[centerIdx];
          out[centerIdx + 1] = histogram[centerIdx + 1];
          out[centerIdx + 2] = histogram[centerIdx + 2];
          out[centerIdx + 3] = centerHits;
          continue;
        }

        const radius = centerHits <= 1.5 ? maxRadius : 1;
        const kernel = kernels[radius]!;
        const span = radius * 2 + 1;

        const minY = y - radius < 0 ? 0 : y - radius;
        const maxY = y + radius >= height ? height - 1 : y + radius;
        const minX = x - radius < 0 ? 0 : x - radius;
        const maxX = x + radius >= width ? width - 1 : x + radius;

        const invCenterHits = 1 / centerHits;
        const cR = histogram[centerIdx] * invCenterHits;
        const cG = histogram[centerIdx + 1] * invCenterHits;
        const cB = histogram[centerIdx + 2] * invCenterHits;

        const colorScale = Math.max(1, cR, cG, cB);
        const invColorScaleSq = 1 / (colorScale * colorScale);
        const coreJumpLimit = (centerHits + 1) * CORE_JUMP_RATIO;

        let sumSpatialWeight = 0;
        let sumDensity = 0;
        let sumColorWeight = 0;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let neighborHitCount = 0;

        for (let ny = minY; ny <= maxY; ny++) {
          const kRow = (ny - y + radius) * span;
          const nRowOffset = ny * width;

          for (let nx = minX; nx <= maxX; nx++) {
            const spatialWeight = kernel[kRow + (nx - x + radius)];
            const nIdx = (nRowOffset + nx) * 4;
            const nHits = histogram[nIdx + 3];

            if (nHits > 0) {
              let densityWeight = spatialWeight;
              if (nHits > coreJumpLimit) {
                const logRatio = Math.log2((nHits + 1) / (centerHits + 1));
                densityWeight *= fastExpNeg((logRatio - 2.5) * 0.85);
              }
              sumSpatialWeight += densityWeight;
              sumDensity += nHits * densityWeight;

              if (nx !== x || ny !== y) {
                neighborHitCount++;
              }

              const invNHits = 1 / nHits;
              const nR = histogram[nIdx] * invNHits;
              const nG = histogram[nIdx + 1] * invNHits;
              const nB = histogram[nIdx + 2] * invNHits;

              const dR = cR - nR;
              const dG = cG - nG;
              const dB = cB - nB;
              const colorDiffSq =
                (0.299 * dR * dR + 0.587 * dG * dG + 0.114 * dB * dB) *
                invColorScaleSq;
              const rangeWeight = fastExpNeg(colorDiffSq * invTwoSigmaColorSq);
              const colorWeight = spatialWeight * nHits * rangeWeight;

              sumColorWeight += colorWeight;
              sumR += nR * colorWeight;
              sumG += nG * colorWeight;
              sumB += nB * colorWeight;
            } else {
              sumSpatialWeight += spatialWeight;
            }
          }
        }

        if (centerHits < NOISE_FLOOR && neighborHitCount === 0) {
          continue;
        }

        if (sumSpatialWeight > 0 && sumColorWeight > 0) {
          const smoothedHits = sumDensity / sumSpatialWeight;
          const scale = smoothedHits / sumColorWeight;
          out[centerIdx] = sumR * scale;
          out[centerIdx + 1] = sumG * scale;
          out[centerIdx + 2] = sumB * scale;
          out[centerIdx + 3] = smoothedHits;
        }
      }
    }

    return out;
  }

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;

    for (let x = 0; x < width; x++) {
      const centerIdx = (rowOffset + x) * 2;
      const centerHits = histogram[centerIdx + 1];

      if (centerHits <= 0) {
        continue;
      }

      if (centerHits >= bypassThreshold) {
        out[centerIdx] = histogram[centerIdx];
        out[centerIdx + 1] = centerHits;
        continue;
      }

      const radius = centerHits <= 1.5 ? maxRadius : 1;
      const kernel = kernels[radius]!;
      const span = radius * 2 + 1;

      const minY = y - radius < 0 ? 0 : y - radius;
      const maxY = y + radius >= height ? height - 1 : y + radius;
      const minX = x - radius < 0 ? 0 : x - radius;
      const maxX = x + radius >= width ? width - 1 : x + radius;

      const centerColor = histogram[centerIdx] / centerHits;
      const coreJumpLimit = (centerHits + 1) * CORE_JUMP_RATIO;

      let sumSpatialWeight = 0;
      let sumDensity = 0;
      let sumColorWeight = 0;
      let sumColor = 0;
      let neighborHitCount = 0;

      for (let ny = minY; ny <= maxY; ny++) {
        const kRow = (ny - y + radius) * span;
        const nRowOffset = ny * width;

        for (let nx = minX; nx <= maxX; nx++) {
          const spatialWeight = kernel[kRow + (nx - x + radius)];
          const nIdx = (nRowOffset + nx) * 2;
          const nHits = histogram[nIdx + 1];

          if (nHits > 0) {
            let densityWeight = spatialWeight;
            if (nHits > coreJumpLimit) {
              const logRatio = Math.log2((nHits + 1) / (centerHits + 1));
              densityWeight *= fastExpNeg((logRatio - 2.5) * 0.85);
            }
            sumSpatialWeight += densityWeight;
            sumDensity += nHits * densityWeight;

            if (nx !== x || ny !== y) {
              neighborHitCount++;
            }

            const nColor = histogram[nIdx] / nHits;
            const dColor = centerColor - nColor;
            const rangeWeight = fastExpNeg(dColor * dColor * invTwoSigmaColorSq);
            const colorWeight = spatialWeight * nHits * rangeWeight;

            sumColorWeight += colorWeight;
            sumColor += nColor * colorWeight;
          } else {
            sumSpatialWeight += spatialWeight;
          }
        }
      }

      if (centerHits < NOISE_FLOOR && neighborHitCount === 0) {
        continue;
      }

      if (sumSpatialWeight > 0 && sumColorWeight > 0) {
        const smoothedHits = sumDensity / sumSpatialWeight;
        const avgColor = sumColor / sumColorWeight;
        out[centerIdx] = avgColor * smoothedHits;
        out[centerIdx + 1] = smoothedHits;
      }
    }
  }

  return out;
}
