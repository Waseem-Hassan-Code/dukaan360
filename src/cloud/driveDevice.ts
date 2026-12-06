import { File, Paths, UploadType } from 'expo-file-system';
import type { DriveDeps } from './drive';
import { googleAccessToken } from './google';

/** The real Drive connection: fetch for small JSON calls, expo-file-system for the backup file itself. */
export const deviceDrive: DriveDeps = {
  getToken: (fresh) => googleAccessToken(fresh),
  async request(url, init) {
    const res = await fetch(url, init);
    return { status: res.status, text: () => res.text() };
  },
  async uploadFile(url, fileUri, headers, onProgress) {
    const r = await new File(fileUri).upload(url, {
      httpMethod: 'PATCH',
      uploadType: UploadType.BINARY_CONTENT,
      headers,
      onProgress: onProgress ? ({ bytesSent, totalBytes }) => totalBytes > 0 && onProgress(bytesSent / totalBytes) : undefined,
    });
    return { status: r.status, body: r.body };
  },
  async downloadFile(url, fileUri, headers, onProgress) {
    const dest = new File(fileUri);
    if (dest.exists) dest.delete();
    try {
      await File.downloadFileAsync(url, dest, {
        headers,
        idempotent: true,
        onProgress: onProgress ? ({ bytesWritten, totalBytes }) => totalBytes > 0 && onProgress(bytesWritten / totalBytes) : undefined,
      });
      return 200;
    } catch (e) {
      // expo-file-system reports a failed download as "... response has status: 401".
      const code = /status:\s*(\d{3})/.exec(e instanceof Error ? e.message : String(e))?.[1];
      if (code) return Number(code);
      throw e;
    }
  },
  async md5(fileUri) {
    return (await new File(fileUri).digest('MD5')).toLowerCase();
  },
};

/** A fresh file in the app's cache (any old one with that name is removed). */
export function cacheFile(name: string): File {
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  return f;
}

/** SQLite wants a plain path, not a file:// URI. */
export function toPath(uri: string): string {
  return decodeURIComponent(uri.replace(/^file:\/\//, ''));
}

type NetworkModule = { getNetworkStateAsync(): Promise<{ type?: string; isConnected?: boolean; isInternetReachable?: boolean | null }> };
let network: NetworkModule | null | undefined;

/** Wi-Fi and online state (expo-network). Unknown values are null. */
export async function connection(): Promise<{ onWifi: boolean | null; online: boolean | null }> {
  if (network === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      network = require('expo-network') as NetworkModule;
    } catch {
      network = null;
    }
  }
  if (!network) return { onWifi: null, online: null };
  try {
    const s = await network.getNetworkStateAsync();
    const type = String(s.type ?? '').toUpperCase();
    return {
      onWifi: type ? type === 'WIFI' || type === 'ETHERNET' : null,
      online: s.isConnected === false ? false : s.isInternetReachable === false ? false : s.isConnected ? true : null,
    };
  } catch {
    return { onWifi: null, online: null };
  }
}
