// Fingerprints: SHA-256 (Web Crypto, works in browsers and Node 20+), FNV-1a and MinHash.
import { normalizeText, tokenize } from './text-normalizer.js';

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256 of a string (UTF-8) as lowercase hex. */
export async function sha256Hex(str) {
  const data = new TextEncoder().encode(String(str));
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', data));
}

/** SHA-256 of raw bytes (ArrayBuffer / Uint8Array). */
export async function sha256Bytes(bytes) {
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

/** Stable 32-char document id derived from a string (e.g. a URL). */
export async function idFromString(str) {
  return (await sha256Hex(str)).slice(0, 32);
}

/** 32-bit FNV-1a hash. */
export function fnv1a(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const permutationCache = new Map();
function permutations(n) {
  if (!permutationCache.has(n)) {
    const a = [];
    const b = [];
    for (let i = 0; i < n; i++) {
      a.push((fnv1a('a' + i) | 1) >>> 0); // odd multiplier
      b.push(fnv1a('b' + i));
    }
    permutationCache.set(n, { a, b });
  }
  return permutationCache.get(n);
}

/** MinHash signature (array of `numHashes` uint32) for a Set of shingle strings. */
export function minHashSignature(shingles, numHashes = 64) {
  const { a, b } = permutations(numHashes);
  const sig = new Array(numHashes).fill(0xffffffff);
  for (const s of shingles) {
    const base = fnv1a(s);
    for (let i = 0; i < numHashes; i++) {
      const h = (Math.imul(base, a[i]) + b[i]) >>> 0;
      if (h < sig[i]) sig[i] = h;
    }
  }
  return sig;
}

/** Estimated Jaccard similarity (0..1) between two MinHash signatures. */
export function minHashSimilarity(sigA, sigB) {
  if (!sigA?.length || sigA.length !== sigB?.length) return 0;
  let same = 0;
  for (let i = 0; i < sigA.length; i++) if (sigA[i] === sigB[i]) same++;
  return same / sigA.length;
}

/** Word shingles (k consecutive tokens) as a Set. Short texts yield one shingle. */
export function wordShingles(tokens, k = 5) {
  const set = new Set();
  if (!tokens.length) return set;
  if (tokens.length <= k) {
    set.add(tokens.join(' '));
    return set;
  }
  for (let i = 0; i <= tokens.length - k; i++) set.add(tokens.slice(i, i + k).join(' '));
  return set;
}

/**
 * Full content fingerprint stored in `articleFingerprints`.
 * `sha256` is over the normalized text, so whitespace/punctuation/case edits do not change it.
 */
export async function buildContentFingerprint(text, { shingleK = 5, numHashes = 64 } = {}) {
  const tokens = tokenize(text);
  return {
    sha256: await sha256Hex(normalizeText(text)),
    tokenCount: tokens.length,
    shingleK,
    minhash: minHashSignature(wordShingles(tokens, shingleK), numHashes),
  };
}
