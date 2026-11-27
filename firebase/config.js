// FIREBASE WEB CONFIGURATION
// Replace every YOUR_* placeholder with the values from:
//   Firebase console -> Project settings -> General -> Your apps -> Web app -> SDK setup and configuration
// These web values are public identifiers, not secrets. No .env files and no process.env are used.
// NEVER put a service-account / Admin SDK key in this project.
import { initializeApp, getApps, getApp } from 'firebase/app';

export const firebaseConfig = {
  apiKey: 'YOUR_FIREBASE_WEB_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
  appId: 'YOUR_APP_ID',
};

export const isFirebaseConfigured = !firebaseConfig.projectId.startsWith('YOUR_');

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
