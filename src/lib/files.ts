import { File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';

/**
 * Writes text to a file in the app's cache and opens the share sheet, so the
 * user can save it to Files / Google Drive or send it on WhatsApp or email.
 * Nothing leaves the phone unless the user chooses where it goes.
 */
export async function shareTextFile(name: string, content: string, mimeType: string, uti?: string): Promise<void> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(file.uri, { mimeType, UTI: uti, dialogTitle: name });
}

/** Lets the user pick one file and returns its text, or null if they cancelled. */
export async function pickTextFile(types: string[] = ['application/json', 'text/plain', '*/*']): Promise<{ name: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  const text = await new File(asset.uri).text();
  return { name: asset.name ?? 'backup.json', text };
}

/** "dukaan360-backup-2026-12-05-1430.json" */
export function stampedName(prefix: string, ext: string, d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
}

/** Keeps a private copy in the app's own storage (e.g. the data as it was before a restore). Returns its location. */
export async function saveLocalCopy(name: string, content: string): Promise<string> {
  const file = new File(Paths.document, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  return file.uri;
}
