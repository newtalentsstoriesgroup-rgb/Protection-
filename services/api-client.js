// Calls our protected Route Handlers with the signed-in administrator's Firebase ID token.
import { auth } from '../firebase/auth.js';

async function request(path, body) {
  const user = auth.currentUser;
  if (!user) throw new Error('You are signed out. Please sign in again.');
  const token = await user.getIdToken();
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).error || msg; } catch { /* non-JSON error */ }
    throw new Error(msg);
  }
  return res;
}

export const apiJson = async (path, body) => (await request(path, body)).json();
export const apiBlob = async (path, body) => (await request(path, body)).blob();
