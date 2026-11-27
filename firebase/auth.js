// Open-access mode: there is no login. The app signs every visitor in ANONYMOUSLY so Firestore rules
// and the API can still require a real Firebase session (which blocks bots that only know the URL).
// Enable it in Firebase console -> Authentication -> Sign-in method -> Anonymous.
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { app } from './config.js';

export const auth = getAuth(app);
export const watchAuth = (cb) => onAuthStateChanged(auth, cb);
export const ensureSignedIn = async () => auth.currentUser || (await signInAnonymously(auth)).user;

export function friendlyAuthError(e) {
  if (e?.code === 'auth/admin-restricted-operation' || e?.code === 'auth/operation-not-allowed') return 'Enable Anonymous sign-in in Firebase Authentication.';
  if (e?.code === 'auth/invalid-api-key') return 'Firebase is not configured. Edit firebase/config.js.';
  return 'Could not start a session. Check your connection and Firebase configuration.';
}
