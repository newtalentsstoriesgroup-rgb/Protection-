import { createDoc, listPage, patchDoc, commitBatch, countWhere } from '../firebase/firestore.js';

/** Create an internal notification. severity: info | warning | critical. */
export async function notify({ type, title, message, severity = 'info', link = '', relatedId = '' }) {
  try {
    return await createDoc('notifications', { type, title, message, severity, link, relatedId, read: false });
  } catch { return null; } // notifications must never break the main flow
}

export const listNotifications = (opts = {}) => listPage('notifications', { order: ['createdAt', 'desc'], pageSize: 30, ...opts });
export const markRead = (id) => patchDoc('notifications', id, { read: true });
export const unreadCount = () => countWhere('notifications', [['read', '==', false]]);

export async function markAllRead() {
  const { items } = await listPage('notifications', { filters: [['read', '==', false]], pageSize: 100 });
  if (items.length) await commitBatch(items.map((n) => ({ type: 'update', col: 'notifications', id: n.id, data: { read: true } })));
  return items.length;
}
