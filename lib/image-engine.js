// Perceptual image hashing (average hash + difference hash) on raw RGBA pixels.
// Pure functions: the browser decodes the image to RGBA (see services/image-service.js).
// Reliable for exact copies, resizes, recompression and slight edits. NOT for heavy crops/edits.

/** Box-average the image down to a gw x gh grayscale grid. */
export function toGrayGrid(rgba, width, height, gw, gh) {
  const grid = new Array(gw * gh).fill(0);
  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy * height) / gh);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / gh));
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * width) / gw);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / gw));
      let sum = 0, n = 0;
      for (let y = y0; y < y1 && y < height; y++) {
        for (let x = x0; x < x1 && x < width; x++) {
          const i = (y * width + x) * 4;
          const a = rgba[i + 3] / 255;
          // Composite on white so transparent areas are consistent.
          const r = rgba[i] * a + 255 * (1 - a), g = rgba[i + 1] * a + 255 * (1 - a), b = rgba[i + 2] * a + 255 * (1 - a);
          sum += 0.299 * r + 0.587 * g + 0.114 * b;
          n++;
        }
      }
      grid[gy * gw + gx] = n ? sum / n : 0;
    }
  }
  return grid;
}

function bitsToHex(bits) {
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) {
    hex += (bits[i] * 8 + bits[i + 1] * 4 + bits[i + 2] * 2 + bits[i + 3]).toString(16);
  }
  return hex;
}

/** 64-bit average hash as 16 hex chars. */
export function averageHash(rgba, width, height) {
  const g = toGrayGrid(rgba, width, height, 8, 8);
  const mean = g.reduce((s, v) => s + v, 0) / g.length;
  return bitsToHex(g.map((v) => (v >= mean ? 1 : 0)));
}

/** 64-bit difference hash (compares horizontal neighbours on a 9x8 grid) as 16 hex chars. */
export function differenceHash(rgba, width, height) {
  const g = toGrayGrid(rgba, width, height, 9, 8);
  const bits = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0);
  return bitsToHex(bits);
}

/** Hamming distance between two equal-length hex hashes. */
export function hammingDistance(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** Compare two fingerprints {aHash, dHash, byteSha256?}. */
export function compareImageFingerprints(x, y) {
  const aDistance = hammingDistance(x.aHash, y.aHash);
  const dDistance = hammingDistance(x.dHash, y.dHash);
  const similarity = Math.round(100 * (1 - (aDistance + dDistance) / 128));
  let classification = 'different';
  if (x.byteSha256 && x.byteSha256 === y.byteSha256) classification = 'exact_duplicate';
  else if (aDistance === 0 && dDistance === 0) classification = 'visually_identical';
  else if (dDistance <= 5 && aDistance <= 8) classification = 'resized_or_compressed';
  else if (dDistance <= 10 && aDistance <= 14) classification = 'similar';
  return { aDistance, dDistance, similarity, classification };
}

export const MATCH_CLASSES = ['exact_duplicate', 'visually_identical', 'resized_or_compressed', 'similar'];
