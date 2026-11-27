// Copyright detection engine: exact, partial, and modified-content detection using local algorithms only.
// Scores are investigation signals, NOT legal proof, and the engine has no semantic understanding.
import { normalizeText, tokenize, splitParagraphs } from './text-normalizer.js';
import { sha256Hex, wordShingles, minHashSignature, minHashSimilarity } from './fingerprint.js';
import {
  jaccard, containment, tokenOverlap, levenshteinSimilarity, classifySimilarity,
  prepareParagraphs, matchParagraphs, isReordered, DEFAULT_THRESHOLDS,
} from './similarity.js';

export const ENGINE_DISCLAIMER =
  'Similarity scores come from lexical algorithms (shingles, Jaccard, token overlap). They are investigation signals, not legal proof of copying, and they do not measure meaning.';

/** Precompute everything needed to compare a document many times. */
export async function prepareDocument({ title = '', content = '' }, { shingleK = 5 } = {}) {
  const normalized = normalizeText(content);
  const tokens = normalized ? normalized.split(' ') : [];
  const paragraphs = prepareParagraphs(splitParagraphs(content));
  return {
    title,
    normalizedTitle: normalizeText(title),
    content,
    normalized,
    tokens,
    shingleK,
    shingles: wordShingles(tokens, shingleK),
    shingles3: wordShingles(tokens, 3),
    paragraphs,
    sha256: await sha256Hex(normalized),
    entities: extractEntities(content),
  };
}

/** Capitalized words and numbers: a weak signal that survives translation. */
export function extractEntities(raw) {
  const out = new Set();
  const m = String(raw).match(/\p{Lu}[\p{L}]{2,}|\d[\d.,]*/gu) || [];
  m.forEach((x) => out.add(x.toLowerCase()));
  return out;
}

/**
 * Compare an original document against a candidate. Both may be raw ({title, content})
 * or already prepared with prepareDocument().
 */
export async function compareContent(original, candidate, options = {}) {
  const { thresholds = DEFAULT_THRESHOLDS, shingleK = 5, maxPassages = 20, minParagraphScore = 0.6 } = options;
  const a = original.shingles ? original : await prepareDocument(original, { shingleK });
  const b = candidate.shingles ? candidate : await prepareDocument(candidate, { shingleK });

  const empty = !a.tokens.length || !b.tokens.length;
  const exactMatch = !empty && a.sha256 === b.sha256;
  const titleExact = !!a.normalizedTitle && a.normalizedTitle === b.normalizedTitle;

  const shingleContainment = containment(a.shingles, b.shingles);
  const shingleJaccard = jaccard(a.shingles, b.shingles);
  const wordContainment3 = containment(a.shingles3, b.shingles3);
  const tokenOverlapScore = tokenOverlap(a.tokens, b.tokens);
  const minhashEstimate = minHashSimilarity(minHashSignature(a.shingles), minHashSignature(b.shingles));

  const paraMatches = matchParagraphs(a.paragraphs, b.paragraphs, { minScore: minParagraphScore });
  const totalTokens = a.paragraphs.reduce((s, p) => s + p.tokens.length, 0) || 1;
  const matchedTokens = paraMatches.reduce((s, m) => s + a.paragraphs[m.originalIndex].tokens.length, 0);
  const paragraphCoverage = matchedTokens / totalTokens;

  const titleSimilarity = levenshteinSimilarity(a.normalizedTitle, b.normalizedTitle);

  let textSimilarity = empty
    ? 0
    : Math.round(100 * (0.4 * shingleContainment + 0.2 * shingleJaccard + 0.4 * paragraphCoverage));
  if (exactMatch) textSimilarity = 100;
  textSimilarity = Math.max(0, Math.min(100, textSimilarity));

  const matchedParas = paraMatches.length;
  const flags = {
    exact: exactMatch,
    partialCopy: !exactMatch && matchedParas > 0 && paragraphCoverage < 0.85,
    reordered: isReordered(paraMatches),
    wordingModified: !exactMatch && paragraphCoverage > 0.3 && shingleContainment < 0.9 && tokenOverlapScore > 0.6,
    paragraphsRemoved: !exactMatch && matchedParas > 0 && matchedParas < a.paragraphs.length * 0.9 && paragraphCoverage > 0.3,
    titleModified: !titleExact && titleSimilarity >= 0.5 && titleSimilarity < 1,
  };

  // Weak cross-language hint: shared names/numbers when lexical similarity is low.
  const entityOverlap = containment(a.entities, b.entities);
  const crossLanguageSignal =
    textSimilarity < 20 && a.entities.size >= 8 && entityOverlap >= 0.6
      ? { entityOverlap: Math.round(entityOverlap * 100), note: 'Shared names/numbers only. A possible translation, but this is a weak signal; verify manually.' }
      : null;

  const passages = paraMatches
    .sort((x, y) => y.score - x.score)
    .slice(0, maxPassages)
    .map((m) => ({ ...m, originalText: m.originalText.slice(0, 600), candidateText: m.candidateText.slice(0, 600) }));

  return {
    exactMatch,
    titleExact,
    textSimilarity,
    titleSimilarity: Math.round(titleSimilarity * 100),
    paragraphSimilarity: Math.round(paragraphCoverage * 100),
    metrics: {
      shingleContainment: round3(shingleContainment),
      shingleJaccard: round3(shingleJaccard),
      wordContainment3: round3(wordContainment3),
      tokenOverlap: round3(tokenOverlapScore),
      minhashEstimate: round3(minhashEstimate),
      matchedParagraphs: matchedParas,
      originalParagraphs: a.paragraphs.length,
    },
    classification: classifySimilarity(textSimilarity, thresholds),
    flags,
    crossLanguageSignal,
    passages,
    detectedAt: new Date().toISOString(),
    disclaimer: ENGINE_DISCLAIMER,
  };
}

const round3 = (n) => Math.round(n * 1000) / 1000;
