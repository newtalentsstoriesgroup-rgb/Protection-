'use client';
import { useEffect, useState } from 'react';
import { collection, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/firestore.js';

/** Live unread notifications (max 50) for the top-bar indicator. */
export function useUnreadNotifications(enabled) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!enabled) return undefined;
    const q = query(collection(db, 'notifications'), where('read', '==', false), orderBy('createdAt', 'desc'), limit(50));
    return onSnapshot(q, (s) => setItems(s.docs.map((d) => ({ id: d.id, ...d.data() }))), () => setItems([]));
  }, [enabled]);
  return items;
}
