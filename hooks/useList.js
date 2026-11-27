'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Generic paginated list hook. `fetcher({cursor, ...extra})` must return {items, cursor}.
 * Re-fetches from page 1 whenever `deps` change; loadMore() appends the next page.
 */
export function useList(fetcher, deps = []) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0);

  const load = useCallback(async (more = false, cur = null) => {
    const my = ++seq.current;
    setLoading(true); setError('');
    try {
      const res = await fetcher({ cursor: more ? cur : null });
      if (my !== seq.current) return;
      setItems((prev) => (more ? [...prev, ...res.items] : res.items));
      setCursor(res.cursor);
    } catch (e) {
      if (my === seq.current) setError(e.message || 'Failed to load');
    } finally {
      if (my === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { load(false); }, [load]);
  return { items, loading, error, hasMore: !!cursor, loadMore: () => load(true, cursor), reload: () => load(false), setItems };
}
