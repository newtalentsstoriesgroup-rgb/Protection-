// FIREBASE WEB CONFIGURATION
// Replace every YOUR_* placeholder with the values from:
//   Firebase console -> Project settings -> General -> Your apps -> Web app -> SDK setup and configuration
// These web values are public identifiers, not secrets. No .env files and no process.env are used.
// NEVER put a service-account / Admin SDK key in this project.
import { initializeApp, getApps, getApp } from 'firebase/app';

export const firebaseConfig = {
  apiKey: 'AIzaSyAKXGjVJXwjzW2DjcJtMvDRikwm3Yc9wzI',
  authDomain: 'pushhub-fe172.firebaseapp.com',
  projectId: 'pushhub-fe172',
  storageBucket: 'pushhub-fe172.firebasestorage.app',
  messagingSenderId: '271413929582',
  appId: '1:271413929582:web:ea21b05a32e46aba52687f',
};

export const isFirebaseConfigured = !firebaseConfig.projectId.startsWith('YOUR_');

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
