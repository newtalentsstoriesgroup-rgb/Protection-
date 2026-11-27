import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, tokenize, splitParagraphs } from '../lib/text-normalizer.js';
import { sha256Hex, buildContentFingerprint, minHashSignature, minHashSimilarity, wordShingles } from '../lib/fingerprint.js';
import { jaccard, levenshtein, levenshteinSimilarity, classifySimilarity } from '../lib/similarity.js';
import { compareContent } from '../lib/copyright-engine.js';
import { screenText, DEFAULT_RULES, validateRule } from '../lib/moderation-engine.js';
import { validateUrl } from '../lib/validation.js';
import { isPrivateIp, isBlockedHostname, createRateLimiter } from '../lib/security.js';
import { validateDocument } from '../lib/schema.js';
import { buildCopyrightReport } from '../lib/report-builder.js';
import { buildSourceInvestigation } from '../lib/source-detector.js';
import { toCsv } from '../lib/csv.js';
import { averageHash, differenceHash, hammingDistance, compareImageFingerprints } from '../lib/image-engine.js';

const P1 = 'The Ministry of Education announced a new scholarship programme for young artists across Rwanda this week, targeting students in Kigali, Huye and Musanze.';
const P2 = 'Applications open on the first of March and close on the thirtieth of April, according to a statement published by the national youth council on Monday.';
const P3 = 'Organizers said that more than two hundred talented performers are expected to participate in workshops, auditions and public showcases during the year.';
const P4 = 'Previous winners have gone on to perform at international festivals and to start their own creative companies that now employ dozens of local people.';
const ARTICLE = [P1, P2, P3, P4].join('\n');

// ---- Text normalization
test('normalizeText handles case, unicode, punctuation and whitespace', () => {
  assert.equal(normalizeText('  Héllo,   WORLD!!  '), 'hello world');
  assert.equal(normalizeText('Ｆｕｌｌ​width'), 'full width'.replace(' ', ''));
  assert.equal(normalizeText('a—b\t\nc'), 'a b c');
  assert.equal(normalizeText(null), '');
});
test('tokenize and splitParagraphs', () => {
  assert.deepEqual(tokenize('One, two; three'), ['one', 'two', 'three']);
  assert.equal(splitParagraphs(ARTICLE).length, 4);
  assert.equal(splitParagraphs('short\n' + P1).length, 1);
});

// ---- SHA-256
test('sha256Hex matches known vector', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('fingerprint ignores punctuation/case/whitespace', async () => {
  const a = await buildContentFingerprint('Hello, World!  This is   a test.');
  const b = await buildContentFingerprint('hello world this is a test');
  assert.equal(a.sha256, b.sha256);
  assert.equal(a.minhash.length, 64);
});

// ---- Similarity primitives
test('jaccard, levenshtein and thresholds', () => {
  assert.equal(jaccard(new Set(['a', 'b']), new Set(['b', 'c'])), 1 / 3);
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshteinSimilarity('abc', 'abc'), 1);
  assert.equal(classifySimilarity(95), 'very_high');
  assert.equal(classifySimilarity(75), 'high');
  assert.equal(classifySimilarity(50), 'moderate');
  assert.equal(classifySimilarity(25), 'low');
  assert.equal(classifySimilarity(5), 'weak');
});
test('minhash estimates track real jaccard', () => {
  const a = wordShingles(tokenize(ARTICLE));
  const b = wordShingles(tokenize(ARTICLE));
  assert.equal(minHashSimilarity(minHashSignature(a), minHashSignature(b)), 1);
  const c = wordShingles(tokenize('completely different text about football and weather in the northern hemisphere during winter months'));
  assert.ok(minHashSimilarity(minHashSignature(a), minHashSignature(c)) < 0.2);
});

// ---- Exact / partial / modified matching
test('exact match after formatting changes', async () => {
  const r = await compareContent({ title: 'Scholarship', content: ARTICLE }, { title: 'SCHOLARSHIP!', content: ARTICLE.toUpperCase().replace(/\./g, ' .') });
  assert.equal(r.exactMatch, true);
  assert.equal(r.textSimilarity, 100);
  assert.equal(r.classification, 'very_high');
});
test('partial copy (two of four paragraphs inside other text)', async () => {
  const other = 'Local news roundup.\n' + 'Weather will stay dry across the region for most of the coming week, forecasters say today.\n' + P1 + '\n' + P3 + '\nSports results follow below with the league tables and the latest transfer rumours from clubs.';
  const r = await compareContent({ title: 'A', content: ARTICLE }, { title: 'B', content: other });
  assert.equal(r.exactMatch, false);
  assert.ok(r.metrics.matchedParagraphs >= 2);
  assert.ok(r.textSimilarity >= 30 && r.textSimilarity < 90, `score ${r.textSimilarity}`);
  assert.equal(r.flags.partialCopy, true);
  assert.ok(r.passages.length >= 2);
});
test('rearranged paragraphs are detected', async () => {
  const reordered = [P3, P1, P4, P2].join('\n');
  const r = await compareContent({ title: 'x', content: ARTICLE }, { title: 'x', content: reordered });
  assert.equal(r.exactMatch, false);
  assert.equal(r.flags.reordered, true);
  assert.ok(r.paragraphSimilarity >= 90);
});
test('word replacement still scores high; title modification flagged', async () => {
  const edited = ARTICLE.replace('announced', 'revealed').replace('young', 'emerging').replace('talented', 'gifted').replace('dozens', 'many');
  const r = await compareContent({ title: 'New scholarship for young artists', content: ARTICLE }, { title: 'New scholarship for emerging artists', content: edited });
  assert.ok(r.textSimilarity >= 60, `score ${r.textSimilarity}`);
  assert.equal(r.flags.titleModified, true);
});
test('unrelated text scores weak', async () => {
  const r = await compareContent({ title: 'a', content: ARTICLE }, { title: 'b', content: 'Football clubs prepared for the weekend fixtures with several injuries reported across the squads and managers discussing tactics at length before kickoff.' });
  assert.ok(r.textSimilarity < 20);
  assert.equal(r.classification, 'weak');
});

// ---- Moderation
test('moderation flags hate/violence combination and spam, ignores isolated keywords', () => {
  const bad = screenText('They want to kill all of them. Click here, buy now, limited offer!');
  assert.equal(bad.flagged, true);
  assert.ok(bad.categories.hate_speech);
  assert.ok(bad.categories.spam);
  assert.equal(bad.recommendedStatus, 'needs_review');
  const isolated = screenText('The film described how a character was shot once in the final scene.');
  assert.equal(isolated.flagged, false);
});
test('moderation dampens journalistic context, validates rules', () => {
  const t = 'He was stabbed, shot and beaten.';
  const plain = screenText(t);
  const news = screenText(t + ' According to police, the investigation continues, prosecutors said in a statement.');
  assert.ok(news.riskScore < plain.riskScore);
  assert.ok(news.contextNotes);
  assert.deepEqual(validateRule(DEFAULT_RULES[0]), []);
  assert.ok(validateRule({ id: 'x' }).length > 0);
});

// ---- URL validation / SSRF
test('validateUrl blocks unsafe targets', () => {
  assert.equal(validateUrl('https://newtalentsg.co.rw/news').ok, true);
  for (const u of ['http://localhost/x', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://169.254.169.254/latest', 'http://[::1]/', 'ftp://example.com', 'https://user:pw@example.com', 'https://example.com:8080/', 'http://intranet/', 'javascript:alert(1)', 'http://[::ffff:127.0.0.1]/']) {
    assert.equal(validateUrl(u).ok, false, u);
  }
});
test('isPrivateIp covers v4/v6 ranges', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:10.0.0.1', '::ffff:7f00:1']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '172.32.0.1']) assert.equal(isPrivateIp(ip), false, ip);
  assert.equal(isBlockedHostname('foo.internal'), true);
  assert.equal(isBlockedHostname('example.com'), false);
});
test('rate limiter blocks after max', () => {
  const rl = createRateLimiter({ windowMs: 1000, max: 2 });
  assert.equal(rl('u').ok, true); assert.equal(rl('u').ok, true); assert.equal(rl('u').ok, false); assert.equal(rl('other').ok, true);
});

// ---- Firestore data validation
test('validateDocument reports missing and mistyped fields', () => {
  const ok = { type: 'x', title: 't', message: 'm', severity: 'low', read: false, createdAt: new Date() };
  assert.deepEqual(validateDocument('notifications', ok), []);
  const errs = validateDocument('notifications', { ...ok, read: 'no', title: undefined });
  assert.ok(errs.some((e) => e.includes('read')) && errs.some((e) => e.includes('title')));
  assert.ok(validateDocument('nope', {})[0].includes('Unknown'));
});

// ---- Reports, source investigation, CSV
test('copyright report generation and source investigation', async () => {
  const article = { id: 'a1', title: 'T', url: 'https://newtalentsg.co.rw/t', claimedPublishedAt: '2026-03-02T08:00:00Z', contentHash: 'h1' };
  const candidate = { url: 'https://copy.example/t', title: 'T2', claimedPublishedAt: '2026-03-01T08:00:00Z', httpLastModified: '2026-03-01T09:00:00Z', domain: 'copy.example', contentHash: 'h2' };
  const result = await compareContent({ title: 'T', content: ARTICLE }, { title: 'T2', content: ARTICLE });
  const inv = buildSourceInvestigation({ original: article, match: candidate, result });
  assert.equal(inv.claimedOrder, 'match_claims_earlier');
  assert.equal(inv.match.verifiedPublishedAt, '2026-03-01T08:00:00Z');
  assert.equal(inv.original.verifiedPublishedAt, null);
  const rep = buildCopyrightReport({ article, candidate, result, investigation: inv });
  assert.equal(rep.status, 'open'); assert.equal(rep.textSimilarity, 100); assert.equal(rep.domain, 'copy.example');
  assert.ok(rep.evidence.disclaimer.includes('not legal proof'));
  assert.throws(() => buildCopyrightReport({}));
  const csv = toCsv([{ a: '=SUM(A1)', b: 'x,"y"' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
  assert.ok(csv.includes("'=SUM(A1)") && csv.includes('"x,""y"""'));
});

// ---- Image hashing
function gradient(w, h, f = (x, y) => x * 8 + y * 2) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = Math.min(255, f(x, y)); const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  return d;
}
test('image hashes: identical, resized and different', () => {
  const big = gradient(128, 128, (x, y) => (x * 2 + (y > 64 ? 90 : 0)));
  const small = gradient(64, 64, (x, y) => (x * 4 + (y > 32 ? 90 : 0)));
  const other = gradient(128, 128, (x, y) => ((x + y) % 32) * 8);
  const fp = (d, w, h) => ({ aHash: averageHash(d, w, h), dHash: differenceHash(d, w, h) });
  assert.equal(compareImageFingerprints(fp(big, 128, 128), fp(big, 128, 128)).classification, 'visually_identical');
  assert.ok(['visually_identical', 'resized_or_compressed'].includes(compareImageFingerprints(fp(big, 128, 128), fp(small, 64, 64)).classification));
  assert.equal(compareImageFingerprints(fp(big, 128, 128), fp(other, 128, 128)).classification, 'different');
  assert.equal(hammingDistance('ff', '00'), 8);
});
