// Server-side verification of Firebase ID tokens WITHOUT the Admin SDK or any secret.
// Open-access mode: ANY valid Firebase user (including anonymous sessions created automatically by the app)
// may call the API. The token proves a real Firebase session; abuse is limited by rate limits (see api-handler.js).
import crypto from 'node:crypto';
import { firebaseConfig } from '../firebase/config.js';
import { safeError } from './security.js';

const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let certCache = { at: 0, ttl: 0, certs: null };

async function getCerts() {
  if (certCache.certs && Date.now() - certCache.at < certCache.ttl) return certCache.certs;
  const res = await fetch(CERT_URL, { cache: 'no-store' });
  if (!res.ok) throw safeError('Authentication service unavailable', 503);
  const cc = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  certCache = { at: Date.now(), ttl: (cc ? Number(cc[1]) : 3600) * 1000, certs: await res.json() };
  return certCache.certs;
}

const b64 = (s) => Buffer.from(s, 'base64url');

export async function verifyIdToken(token) {
  const projectId = firebaseConfig.projectId;
  if (!projectId || projectId.startsWith('YOUR_')) throw safeError('Firebase is not configured (edit firebase/config.js)', 503);
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw safeError('Invalid token', 401);
  let header, payload;
  try { header = JSON.parse(b64(parts[0]).toString()); payload = JSON.parse(b64(parts[1]).toString()); } catch { throw safeError('Invalid token', 401); }
  if (header.alg !== 'RS256' || !header.kid) throw safeError('Invalid token', 401);
  const pem = (await getCerts())[header.kid];
  if (!pem) throw safeError('Invalid token', 401);
  const key = new crypto.X509Certificate(pem).publicKey;
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, b64(parts[2]));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}` || !payload.sub || payload.exp < now || payload.iat > now + 60) {
    throw safeError('Invalid or expired token', 401);
  }
  return { uid: payload.sub, email: payload.email || null };
}

/** Throws 401 unless the request carries a valid Firebase ID token (anonymous sessions are accepted). */
export async function requireUser(request) {
  const h = request.headers.get('authorization') || '';
  return verifyIdToken(h.startsWith('Bearer ') ? h.slice(7) : '');
}
