// Builds copyright report documents from engine output (pure, easily testable).

/** Hostname without "www." */
export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * @param {object} p
 * @param {object} p.article   Own article record
 * @param {object} p.candidate External source record {url,title,claimedPublishedAt,...}
 * @param {object} p.result    Output of compareContent()
 * @param {object} [p.investigation] Output of buildSourceInvestigation()
 */
export function buildCopyrightReport({ article, candidate, result, investigation = null }) {
  if (!article || !candidate || !result) throw new Error('article, candidate and result are required');
  return {
    articleId: article.id,
    articleTitle: article.title || '',
    articleUrl: article.url || article.canonicalUrl || '',
    articlePublishedAt: article.claimedPublishedAt || null,
    matchedTitle: candidate.title || '',
    matchedUrl: candidate.url || '',
    domain: candidate.domain || domainOf(candidate.url),
    matchedPublishedAt: candidate.claimedPublishedAt || null,
    textSimilarity: result.textSimilarity,
    titleSimilarity: result.titleSimilarity,
    paragraphSimilarity: result.paragraphSimilarity,
    exactMatch: !!result.exactMatch,
    classification: result.classification,
    flags: result.flags || {},
    passages: (result.passages || []).slice(0, 10),
    evidence: {
      contentHashOriginal: article.contentHash || null,
      contentHashMatch: candidate.contentHash || null,
      metrics: result.metrics || {},
      detectedAt: result.detectedAt,
      disclaimer: result.disclaimer,
      crossLanguageSignal: result.crossLanguageSignal || null,
    },
    sourceInvestigation: investigation,
    status: 'open',
    adminNotes: '',
  };
}
