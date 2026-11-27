// Firestore document schemas (required fields + types) and the validator used before every write.
// Types: string, number, boolean, array, map, timestamp. A trailing "?" means nullable.

export const COLLECTIONS = {
  users: { uid: 'string', email: 'string', createdAt: 'timestamp' },
  admins: { uid: 'string', email: 'string', role: 'string', active: 'boolean', createdAt: 'timestamp' },
  articles: {
    url: 'string', canonicalUrl: 'string', urlHash: 'string', title: 'string', content: 'string', contentHash: 'string',
    versionCount: 'number', status: 'string', source: 'string', moderationStatus: 'string',
    firstSeenAt: 'timestamp', lastSyncedAt: 'timestamp', lastChangedAt: 'timestamp', createdAt: 'timestamp', updatedAt: 'timestamp',
  },
  articleVersions: { articleId: 'string', version: 'number', title: 'string', contentHash: 'string', content: 'string', createdAt: 'timestamp' },
  articleFingerprints: { articleId: 'string', sha256: 'string', tokenCount: 'number', shingleK: 'number', minhash: 'array', createdAt: 'timestamp' },
  copyrightReports: {
    articleId: 'string', articleTitle: 'string', matchedUrl: 'string', domain: 'string', textSimilarity: 'number',
    classification: 'string', status: 'string', firstDetectedAt: 'timestamp', createdAt: 'timestamp',
  },
  externalSources: { url: 'string', urlHash: 'string', domain: 'string', title: 'string', contentHash: 'string', firstDetectedAt: 'timestamp', createdAt: 'timestamp' },
  similarityMatches: {
    articleId: 'string', externalSourceId: 'string', matchedUrl: 'string', textSimilarity: 'number',
    classification: 'string', status: 'string', detectedAt: 'timestamp', createdAt: 'timestamp',
  },
  moderationReports: {
    targetType: 'string', targetId: 'string', title: 'string', riskScore: 'number', severity: 'string', status: 'string', createdAt: 'timestamp',
  },
  moderationRules: { category: 'string', severity: 'string', weight: 'number', enabled: 'boolean', terms: 'array', phrases: 'array', createdAt: 'timestamp' },
  monitoredWebsites: {
    name: 'string', baseUrl: 'string', domain: 'string', enabled: 'boolean', crawlIntervalMinutes: 'number',
    maxPages: 'number', status: 'string', createdAt: 'timestamp',
  },
  scanJobs: { type: 'string', targetId: 'string', status: 'string', retryCount: 'number', maxRetries: 'number', dedupeKey: 'string', createdAt: 'timestamp' },
  scanHistory: { jobId: 'string', type: 'string', status: 'string', pagesScanned: 'number', matchesFound: 'number', createdAt: 'timestamp' },
  imageFingerprints: { url: 'string', urlHash: 'string', owner: 'string', aHash: 'string', dHash: 'string', byteSha256: 'string', createdAt: 'timestamp' },
  imageMatches: { imageId: 'string', otherImageId: 'string', similarity: 'number', classification: 'string', status: 'string', createdAt: 'timestamp' },
  notifications: { type: 'string', title: 'string', message: 'string', severity: 'string', read: 'boolean', createdAt: 'timestamp' },
  adminLogs: { uid: 'string', email: 'string', action: 'string', createdAt: 'timestamp' },
  systemSettings: { thresholds: 'map', shingleSize: 'number', notifyThreshold: 'number', reportThreshold: 'number', createdAt: 'timestamp' },
};

function typeOk(value, type) {
  const nullable = type.endsWith('?');
  const t = nullable ? type.slice(0, -1) : type;
  if (value === null) return nullable;
  switch (t) {
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'array': return Array.isArray(value);
    case 'map': return typeof value === 'object' && !Array.isArray(value);
    case 'timestamp': return value instanceof Date || (typeof value === 'object' && value !== null); // Date, Timestamp or serverTimestamp() sentinel
    default: return false;
  }
}

/** Returns an array of human-readable errors (empty when valid). */
export function validateDocument(collection, data) {
  const schema = COLLECTIONS[collection];
  if (!schema) return [`Unknown collection: ${collection}`];
  if (!data || typeof data !== 'object') return ['Document must be an object'];
  const errors = [];
  for (const [field, type] of Object.entries(schema)) {
    if (!(field in data) || data[field] === undefined) errors.push(`Missing required field: ${field}`);
    else if (!typeOk(data[field], type)) errors.push(`Field ${field} must be ${type}`);
  }
  return errors;
}

/** Remove undefined values recursively (Firestore rejects undefined). */
export function stripUndefined(v) {
  if (Array.isArray(v)) return v.map(stripUndefined);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, stripUndefined(x)]));
  }
  return v;
}
