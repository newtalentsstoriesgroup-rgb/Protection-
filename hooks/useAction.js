'use client';
import { useCallback, useState } from 'react';

/** Runs an async action with busy/error/success state and an optional progress log. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [log, setLog] = useState([]);
  const progress = useCallback((line) => setLog((l) => [...l.slice(-40), line]), []);
  const run = useCallback(async (fn, successText = '') => {
    setBusy(true); setError(''); setOk(''); setLog([]);
    try {
      const r = await fn(progress);
      setOk(typeof successText === 'function' ? successText(r) : successText);
      return r;
    } catch (e) {
      setError(e?.message || 'Something went wrong');
      return undefined;
    } finally { setBusy(false); }
  }, [progress]);
  return { busy, error, ok, log, run, setError, setOk };
}
