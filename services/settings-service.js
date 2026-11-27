import { getById, setDoc, doc, db, serverTimestamp, writeAdminLog } from '../firebase/firestore.js';
import { DEFAULT_SETTINGS } from '../lib/constants.js';
import { stripUndefined } from '../lib/schema.js';

/** Load settings (document systemSettings/main) merged over defaults. */
export async function loadSettings() {
  try {
    const s = await getById('systemSettings', 'main');
    return { ...DEFAULT_SETTINGS, ...(s || {}), thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(s?.thresholds || {}) }, selectors: { ...DEFAULT_SETTINGS.selectors, ...(s?.selectors || {}) } };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export async function saveSettings(user, settings) {
  const t = settings.thresholds;
  if (!(t.veryHigh > t.high && t.high > t.moderate && t.moderate > t.low && t.low >= 0 && t.veryHigh <= 100)) throw new Error('Thresholds must be strictly decreasing from 100 to 0');
  if (settings.shingleSize < 2 || settings.shingleSize > 10) throw new Error('Shingle size must be 2-10');
  await setDoc(doc(db, 'systemSettings', 'main'), stripUndefined({ ...settings, createdAt: settings.createdAt || serverTimestamp(), updatedAt: serverTimestamp() }));
  await writeAdminLog(user, 'settings.update', 'systemSettings/main');
}
