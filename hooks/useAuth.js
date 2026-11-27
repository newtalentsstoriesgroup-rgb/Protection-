'use client';
import { useEffect, useState } from 'react';
import { watchAuth, ensureSignedIn, friendlyAuthError } from '../firebase/auth.js';

/** Open access: creates an anonymous Firebase session automatically. */
export function useAuth() {
  const [state, setState] = useState({ user: null, loading: true, error: '' });
  useEffect(() => {
    const unsub = watchAuth((user) => { if (user) setState({ user, loading: false, error: '' }); });
    ensureSignedIn().catch((e) => setState({ user: null, loading: false, error: friendlyAuthError(e) }));
    return unsub;
  }, []);
  return state;
}
