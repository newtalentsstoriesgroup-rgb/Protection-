// Shared constants.
export const SITE_URL = 'https://newtalentsg.co.rw';
export const SITE_DOMAIN = 'newtalentsg.co.rw';
export const BOT_NAME = 'NewTalentsMonitorBot';
export const USER_AGENT = `${BOT_NAME}/1.0 (+${SITE_URL}; content-protection monitor)`;

// Default extraction selectors. The site's structure is unknown, so these are generic and
// editable in System Settings (and per monitored website).
export const DEFAULT_SELECTORS = {
  content: 'article, [itemprop=articleBody], .entry-content, .post-content, .article-content, .td-post-content, main',
  title: 'h1',
};

export const DEFAULT_SETTINGS = {
  thresholds: { veryHigh: 90, high: 70, moderate: 40, low: 20 },
  shingleSize: 5,
  notifyThreshold: 70,
  reportThreshold: 40,
  maxPagesPerScan: 25,
  minCandidateChars: 400,
  autoRunWhileOpen: false,
  selectors: DEFAULT_SELECTORS,
  articleUrlPattern: '',
};

export const REPORT_STATUSES = ['open', 'investigating', 'resolved', 'false_positive'];
export const MODERATION_STATUSES = ['needs_review', 'approved', 'rejected', 'false_positive'];
