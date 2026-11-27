// Text normalization used by every comparison engine.
// Pipeline: Unicode NFKD -> strip diacritics -> lowercase -> drop zero-width chars
// -> punctuation to spaces -> collapse whitespace.

/** Normalize arbitrary text into a comparable, space-separated lowercase string. */
export function normalizeText(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[​-‍⁠﻿]/g, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalize and split into word tokens. */
export function tokenize(input) {
  const n = normalizeText(input);
  return n ? n.split(' ') : [];
}

/**
 * Split raw article text into paragraphs (newline separated).
 * Paragraphs shorter than `minChars` are dropped (captions, bylines, one-word lines).
 */
export function splitParagraphs(raw, minChars = 40) {
  if (typeof raw !== 'string') return [];
  return raw
    .split(/\r?\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= minChars);
}

/** Collapse whitespace but keep original case/punctuation (for display). */
export function cleanDisplayText(raw, max = 100000) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
