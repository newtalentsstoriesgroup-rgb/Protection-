// Native similarity algorithms: Jaccard, containment, token overlap, Levenshtein, paragraph matching.
import { tokenize } from './text-normalizer.js';
import { wordShingles } from './fingerprint.js';

export const DEFAULT_THRESHOLDS = { veryHigh: 90, high: 70, moderate: 40, low: 20 };

export function jaccard(a, b) {
  if (!a.size && !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const x of small) if (large.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Share of A that also appears in B (0..1). Directional: "how much of A was copied into B". */
export function containment(a, b) {
  if (!a.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / a.size;
}

/** Token overlap: share of unique tokens of A present in B. */
export function tokenOverlap(tokensA, tokensB) {
  return containment(new Set(tokensA), new Set(tokensB));
}

/** Classic Levenshtein distance (two-row DP). Inputs are truncated to `maxLen` chars. */
export function levenshtein(a, b, maxLen = 300) {
  a = a.slice(0, maxLen);
  b = b.slice(0, maxLen);
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Levenshtein similarity 0..1 (1 = identical). Suitable for titles / short text only. */
export function levenshteinSimilarity(a, b, maxLen = 300) {
  const x = a.slice(0, maxLen);
  const y = b.slice(0, maxLen);
  const longest = Math.max(x.length, y.length);
  return longest ? 1 - levenshtein(x, y, maxLen) / longest : 1;
}

/** Map a 0..100 score to a label. Thresholds are configurable (system settings). */
export function classifySimilarity(pct, t = DEFAULT_THRESHOLDS) {
  if (pct >= t.veryHigh) return 'very_high';
  if (pct >= t.high) return 'high';
  if (pct >= t.moderate) return 'moderate';
  if (pct >= t.low) return 'low';
  return 'weak';
}

/** Score for one paragraph pair: blend of 3-word-shingle containment and token containment. */
export function paragraphScore(origTokens, candTokens, origShingles, candShingles) {
  const c3 = containment(origShingles, candShingles);
  const tok = tokenOverlap(origTokens, candTokens);
  return 0.5 * c3 + 0.5 * tok;
}

/** Prepare paragraphs once: tokens + 3-word shingles. */
export function prepareParagraphs(paragraphs) {
  return paragraphs.map((text) => {
    const tokens = tokenize(text);
    return { text, tokens, shingles: wordShingles(tokens, 3) };
  });
}

/**
 * Match every original paragraph to its best candidate paragraph (order independent,
 * so rearranged paragraphs are still found). Returns matches above `minScore`.
 */
export function matchParagraphs(origParas, candParas, { minScore = 0.6, minTokens = 6 } = {}) {
  const matches = [];
  origParas.forEach((o, oi) => {
    if (o.tokens.length < minTokens) return;
    let best = null;
    candParas.forEach((c, ci) => {
      if (c.tokens.length < 3) return;
      const score = paragraphScore(o.tokens, c.tokens, o.shingles, c.shingles);
      if (!best || score > best.score) best = { score, ci };
    });
    if (best && best.score >= minScore) {
      matches.push({
        originalIndex: oi,
        candidateIndex: best.ci,
        score: Math.round(best.score * 1000) / 1000,
        originalText: o.text,
        candidateText: candParas[best.ci].text,
      });
    }
  });
  return matches;
}

/** True when matched candidate indexes are not in increasing order (paragraphs were rearranged). */
export function isReordered(matches) {
  for (let i = 1; i < matches.length; i++) {
    if (matches[i].candidateIndex < matches[i - 1].candidateIndex) return true;
  }
  return false;
}
