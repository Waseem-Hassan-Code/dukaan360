/**
 * Firebase project settings, read from the .env file at build time
 * (Expo inlines EXPO_PUBLIC_* variables). See .env.example and the README.
 * The web API key is not a secret: access is controlled by Firestore rules.
 */
export const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
};

/** False until the .env file has a Firebase project. Firebase is optional: Drive backups work without it. */
export function cloudConfigured(): boolean {
  return !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
}

/**
 * The OAuth "Web client" ID from Google Cloud (Firebase > Authentication >
 * Google > Web SDK configuration shows it too). Google sign-in needs it to
 * hand the app an ID token. Not a secret.
 */
export function googleWebClientId(): string {
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
}
