// Firestore access layer: paginated queries (never unbounded), validated writes, counts, audit logging.
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, limit,
  startAfter, serverTimestamp, writeBatch, runTransaction, getCountFromServer,
} from 'firebase/firestore';
import { app } from './config.js';
import { validateDocument, stripUndefined } from '../lib/schema.js';

export const db = getFirestore(app);
export { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, orderBy, limit, startAfter, serverTimestamp, writeBatch, runTransaction };

export const MAX_PAGE = 100;

/** Get one document as {id, ...data} or null. */
export async function getById(col, id) {
  const snap = await getDoc(doc(db, col, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Cursor-paginated list. filters: [[field, op, value]], order: [field, 'asc'|'desc'].
 * Composite indexes needed for filter+order combos are declared in firestore.indexes.json.
 * Returns {items, cursor} - pass `cursor` back for the next page (null when exhausted).
 */
export async function listPage(col, { filters = [], order = ['createdAt', 'desc'], pageSize = 20, cursor = null } = {}) {
  const size = Math.min(pageSize, MAX_PAGE);
  const cs = filters.map(([f, op, v]) => where(f, op, v));
  if (order) cs.push(orderBy(order[0], order[1]));
  if (cursor) cs.push(startAfter(cursor));
  cs.push(limit(size));
  const snap = await getDocs(query(collection(db, col), ...cs));
  return { items: snap.docs.map((d) => ({ id: d.id, ...d.data() })), cursor: snap.docs.length === size ? snap.docs[snap.docs.length - 1] : null };
}

/** Create a validated document. Adds createdAt/updatedAt. Uses `id` when provided (idempotent). */
export async function createDoc(col, data, id) {
  const payload = stripUndefined({ ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  const errors = validateDocument(col, payload);
  if (errors.length) throw new Error(`Invalid ${col} document: ${errors.join('; ')}`);
  if (id) { await setDoc(doc(db, col, id), payload); return id; }
  return (await addDoc(collection(db, col), payload)).id;
}

export async function patchDoc(col, id, data) {
  await updateDoc(doc(db, col, id), stripUndefined({ ...data, updatedAt: serverTimestamp() }));
}

export async function removeDoc(col, id) {
  await deleteDoc(doc(db, col, id));
}

/** Server-side count (one cheap aggregation read, not a full scan). */
export async function countWhere(col, filters = []) {
  const snap = await getCountFromServer(query(collection(db, col), ...filters.map(([f, op, v]) => where(f, op, v))));
  return snap.data().count;
}

/** Commit up to 450 operations in one batch: ops = [{type:'set'|'update', col, id, data}]. */
export async function commitBatch(ops) {
  const batch = writeBatch(db);
  ops.slice(0, 450).forEach((o) => {
    const ref = doc(db, o.col, o.id);
    const data = stripUndefined(o.data);
    if (o.type === 'update') batch.update(ref, { ...data, updatedAt: serverTimestamp() });
    else batch.set(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: !!o.merge });
  });
  await batch.commit();
}

/** Append-only audit log (rules forbid update/delete). */
export async function writeAdminLog(user, action, target = '', details = {}) {
  try {
    await addDoc(collection(db, 'adminLogs'), stripUndefined({
      uid: user?.uid || 'unknown', email: user?.email || '', action, target, details, createdAt: serverTimestamp(),
    }));
  } catch { /* audit logging must never break the user action */ }
}
