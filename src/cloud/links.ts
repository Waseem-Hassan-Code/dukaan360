/**
 * Public pages Google Play asks for. Host docs/privacy-policy.html and
 * docs/delete-account.html (e.g. on GitHub Pages) and put their addresses in .env.
 */
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL || 'https://example.com/dukaan360/privacy-policy.html';
export const DELETE_ACCOUNT_URL = process.env.EXPO_PUBLIC_DELETE_ACCOUNT_URL || 'https://example.com/dukaan360/delete-account.html';
