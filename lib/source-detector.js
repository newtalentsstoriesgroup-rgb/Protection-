// Original-source investigation. Collects evidence and keeps three notions of "date" strictly separate:
//   claimed    - what the page says about itself (meta tags, JSON-LD, <time>)
//   verified   - a date corroborated by an independent signal (HTTP Last-Modified / sitemap lastmod on the same day)
//   firstSeen  - when THIS system first detected the page
// The earliest-looking site is never assumed to be the original author.

const day = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : null);

/** Evidence record for one page (own article or external). */
export function describeSource(src = {}) {
  const claimed = src.claimedPublishedAt || null;
  const independent = [src.httpLastModified, src.sitemapLastmod].filter(Boolean);
  const corroborated = claimed && independent.some((d) => day(d) === day(claimed));
  return {
    url: src.url || '',
    canonicalUrl: src.canonicalUrl || '',
    domain: src.domain || '',
    author: src.author || null,
    claimedPublishedAt: claimed,
    claimedModifiedAt: src.claimedModifiedAt || null,
    verifiedPublishedAt: corroborated ? claimed : null,
    verificationBasis: corroborated ? 'claimed date matches an independent signal (HTTP Last-Modified or sitemap lastmod); this still does not prove authorship' : 'no independent corroboration',
    firstDetectedAt: src.firstDetectedAt || null,
    contentHash: src.contentHash || null,
    externalReferences: src.externalReferences || [],
  };
}

/**
 * Build the investigation report comparing the New Talents article with a matching page.
 * `original` and `match` are article / externalSource records.
 */
export function buildSourceInvestigation({ original, match, result }) {
  const o = describeSource(original);
  const m = describeSource(match);
  const notes = [];
  const oc = Date.parse(o.claimedPublishedAt || '');
  const mc = Date.parse(m.claimedPublishedAt || '');

  let claimedOrder = 'unknown';
  if (!Number.isNaN(oc) && !Number.isNaN(mc)) {
    claimedOrder = oc < mc ? 'newtalents_claims_earlier' : oc > mc ? 'match_claims_earlier' : 'same_day_or_time';
    if (claimedOrder === 'match_claims_earlier') notes.push('The matching page CLAIMS an earlier publication date. Dates can be edited, so check archives and CMS history before concluding anything.');
  } else {
    notes.push('At least one page has no claimed publication date; chronology cannot be assessed from metadata.');
  }
  if (o.claimedPublishedAt && !o.verifiedPublishedAt) notes.push('The New Talents date is not independently corroborated.');
  if (m.claimedPublishedAt && !m.verifiedPublishedAt) notes.push('The matching page date is not independently corroborated.');
  if (m.canonicalUrl && m.canonicalUrl !== m.url) notes.push(`Matching page declares a different canonical URL: ${m.canonicalUrl}`);
  if (m.canonicalUrl && o.url && m.canonicalUrl.replace(/\/$/, '') === o.url.replace(/\/$/, '')) {
    notes.push('The matching page declares the New Talents article as its canonical URL, which suggests licensed or syndicated republication.');
  }
  const refs = (match?.externalReferences || []).filter((r) => String(r).includes(o.domain || '@@')).length;
  if (refs) notes.push('The matching page links to the New Talents domain (possible attribution).');
  if (result?.exactMatch) notes.push('Normalized text is identical (SHA-256 equal).');
  if (result?.flags?.titleModified) notes.push('Title differs slightly from the original.');
  if (result?.crossLanguageSignal) notes.push(result.crossLanguageSignal.note);

  return {
    generatedAt: new Date().toISOString(),
    original: o,
    match: m,
    claimedOrder,
    notes,
    conclusion: 'Inconclusive by design: this system gathers evidence, it does not determine the original author.',
  };
}
