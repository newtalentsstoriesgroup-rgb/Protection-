// Rule-based content screening. This is NOT a trained AI classifier: it matches configurable
// keywords/phrases/combinations, dampens scores for journalistic/educational context, and
// ALWAYS routes results to human review. It never deletes or blocks content by itself.
import { normalizeText } from './text-normalizer.js';

export const CATEGORIES = [
  'explicit_sexual', 'sexually_suggestive', 'hate_speech', 'harassment', 'violence',
  'graphic_description', 'dangerous_content', 'abusive_language', 'spam', 'misleading_editorial',
];

/** Words that signal reporting/education; they reduce (never erase) a rule's weight. */
export const CONTEXT_MARKERS = [
  'according to', 'police said', 'reported', 'study', 'research', 'court', 'investigation',
  'health', 'doctors', 'victims', 'survivors', 'awareness', 'prevention', 'education',
  'journalist', 'ministry', 'report', 'statement', 'prosecutors',
];

// Default rules. Administrators can edit, add or disable rules in the dashboard (moderationRules).
// `combo`: groups of terms; a hit needs at least one term from EVERY group within `window` tokens.
export const DEFAULT_RULES = [
  { id: 'sexual-explicit', category: 'explicit_sexual', severity: 'high', weight: 0.6, minHits: 1, enabled: true,
    terms: ['porn', 'pornography', 'xxx', 'nude photos', 'sex tape'], phrases: ['explicit sexual content', 'adult video'], combo: [] },
  { id: 'sexual-suggestive', category: 'sexually_suggestive', severity: 'medium', weight: 0.25, minHits: 2, enabled: true,
    terms: ['sexy', 'seductive', 'lingerie', 'topless', 'erotic'], phrases: [], combo: [] },
  { id: 'hate-dehumanizing', category: 'hate_speech', severity: 'high', weight: 0.55, minHits: 1, enabled: true,
    terms: ['subhuman', 'vermin'], phrases: ['go back to your country', 'should be exterminated', 'inferior race'], combo: [] },
  { id: 'hate-group-violence', category: 'hate_speech', severity: 'high', weight: 0.6, minHits: 1, enabled: true,
    terms: [], phrases: [], window: 6,
    combo: [['kill', 'eliminate', 'exterminate', 'wipe out'], ['all', 'every']] },
  { id: 'harassment-threat', category: 'harassment', severity: 'high', weight: 0.5, minHits: 1, enabled: true,
    terms: [], phrases: ['i will find you', 'you will pay for this', 'we know where you live'], combo: [] },
  { id: 'violence-keywords', category: 'violence', severity: 'medium', weight: 0.15, minHits: 3, enabled: true,
    terms: ['kill', 'murder', 'stabbed', 'shot', 'massacre', 'beaten', 'assault'], phrases: [], combo: [] },
  { id: 'graphic-gore', category: 'graphic_description', severity: 'high', weight: 0.4, minHits: 1, enabled: true,
    terms: ['dismembered', 'decapitated', 'mutilated', 'disemboweled'], phrases: ['blood everywhere'], combo: [] },
  { id: 'dangerous-howto', category: 'dangerous_content', severity: 'high', weight: 0.5, minHits: 1, enabled: true,
    terms: [], phrases: ['how to make a bomb', 'how to build a bomb', 'how to make explosives'], combo: [] },
  { id: 'abusive-language', category: 'abusive_language', severity: 'low', weight: 0.2, minHits: 2, enabled: true,
    terms: ['idiot', 'moron', 'stupid', 'scum', 'trash'], phrases: ['shut up'], combo: [] },
  { id: 'spam-phrases', category: 'spam', severity: 'low', weight: 0.25, minHits: 1, enabled: true,
    terms: [], phrases: ['click here', 'buy now', 'limited offer', 'free money', 'earn money fast', 'act now'], combo: [] },
  { id: 'misleading-clickbait', category: 'misleading_editorial', severity: 'low', weight: 0.2, minHits: 1, enabled: true,
    terms: [], phrases: ['you wont believe', 'doctors hate', 'shocking truth', 'guaranteed cure', 'miracle cure', 'they dont want you to know'], combo: [] },
];

function findSequence(tokens, seq) {
  const hits = [];
  if (!seq.length) return hits;
  for (let i = 0; i <= tokens.length - seq.length; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) if (tokens[i + j] !== seq[j]) { ok = false; break; }
    if (ok) hits.push(i);
  }
  return hits;
}

const snippet = (tokens, i, len) => tokens.slice(Math.max(0, i - 6), i + len + 6).join(' ');

/** Simple, explainable spam signals computed on raw text. */
export function spamSignals(raw) {
  const urls = (raw.match(/https?:\/\/\S+/g) || []).length;
  const letters = raw.replace(/[^A-Za-z]/g, '');
  const caps = letters.length > 40 ? (raw.replace(/[^A-Z]/g, '').length / letters.length) : 0;
  const signals = [];
  if (urls >= 8) signals.push({ ruleId: 'spam-links', term: `${urls} links`, snippet: 'unusually many links' });
  if (caps > 0.6) signals.push({ ruleId: 'spam-caps', term: 'ALL CAPS', snippet: 'mostly upper-case text' });
  return signals;
}

/**
 * Screen text. Returns { flagged, riskScore (0-100), severity, categories, hits, contextNotes, recommendedStatus }.
 */
export function screenText(text, { title = '', rules = DEFAULT_RULES, flagThreshold = 15 } = {}) {
  const raw = `${title}\n${text || ''}`;
  const tokens = normalizeText(raw).split(' ').filter(Boolean);
  const padded = ' ' + tokens.join(' ') + ' ';
  const contextHits = CONTEXT_MARKERS.filter((m) => padded.includes(' ' + normalizeText(m) + ' '));
  const contextual = contextHits.length >= 2;
  const dampening = contextual ? 0.5 : 1;

  const hits = [];
  const categories = {};
  let survive = 1; // product of (1 - contribution)

  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    const ruleHits = [];
    for (const t of [...(rule.terms || []), ...(rule.phrases || [])]) {
      const seq = normalizeText(t).split(' ').filter(Boolean);
      for (const i of findSequence(tokens, seq)) ruleHits.push({ ruleId: rule.id, term: t, snippet: snippet(tokens, i, seq.length) });
    }
    if (rule.combo?.length) {
      const window = rule.window || 8;
      const positions = rule.combo.map((group) =>
        group.flatMap((t) => findSequence(tokens, normalizeText(t).split(' ')).map((i) => ({ i, t }))));
      if (positions.every((p) => p.length)) {
        for (const first of positions[0]) {
          const ok = positions.slice(1).every((g) => g.some((x) => Math.abs(x.i - first.i) <= window));
          if (ok) { ruleHits.push({ ruleId: rule.id, term: rule.combo.map((g) => g[0]).join(' + '), snippet: snippet(tokens, first.i, 1) }); break; }
        }
      }
    }
    if (ruleHits.length < (rule.minHits || 1)) continue; // isolated keywords do not count
    const damp = rule.category === 'spam' ? 1 : dampening;
    const contribution = Math.min(0.9, (rule.weight || 0.2) * Math.sqrt(ruleHits.length)) * damp;
    survive *= 1 - contribution;
    hits.push(...ruleHits.slice(0, 5));
    const c = (categories[rule.category] ||= { score: 0, severity: rule.severity, hits: 0 });
    c.score = Math.round(Math.max(c.score, contribution * 100));
    c.hits += ruleHits.length;
    if (rank(rule.severity) > rank(c.severity)) c.severity = rule.severity;
  }

  for (const s of spamSignals(raw)) {
    survive *= 0.8; hits.push(s);
    const c = (categories.spam ||= { score: 0, severity: 'low', hits: 0 });
    c.score = Math.max(c.score, 20); c.hits++;
  }

  const riskScore = Math.round((1 - survive) * 100);
  const severity = riskScore >= 70 ? 'high' : riskScore >= 40 ? 'medium' : riskScore >= flagThreshold ? 'low' : 'none';
  return {
    flagged: riskScore >= flagThreshold,
    riskScore,
    severity,
    categories,
    hits: hits.slice(0, 40),
    contextNotes: contextual ? `Journalistic/educational context markers found (${contextHits.slice(0, 4).join(', ')}); scores reduced by 50%.` : '',
    recommendedStatus: riskScore >= flagThreshold ? 'needs_review' : 'clear',
    method: 'rule-based screening (not an AI classifier); human review required',
  };
}

function rank(s) { return { none: 0, low: 1, medium: 2, high: 3 }[s] ?? 0; }

/** Validate an administrator-edited rule before saving. Returns an array of error strings. */
export function validateRule(rule) {
  const errors = [];
  if (!rule || typeof rule !== 'object') return ['Rule must be an object'];
  if (!/^[a-z0-9-]{3,60}$/.test(rule.id || '')) errors.push('id must be 3-60 chars: a-z, 0-9, dash');
  if (!CATEGORIES.includes(rule.category)) errors.push('Unknown category');
  if (!['low', 'medium', 'high'].includes(rule.severity)) errors.push('Severity must be low, medium or high');
  if (!(rule.weight > 0 && rule.weight <= 0.9)) errors.push('Weight must be > 0 and <= 0.9');
  if (!Array.isArray(rule.terms) || !Array.isArray(rule.phrases)) errors.push('terms and phrases must be arrays');
  else if (!rule.terms.length && !rule.phrases.length && !(rule.combo || []).length) errors.push('Rule needs at least one term, phrase or combo');
  return errors;
}
