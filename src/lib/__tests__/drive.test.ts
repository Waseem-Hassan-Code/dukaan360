import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  backupFileName,
  downloadBackup,
  DriveError,
  fitBytes,
  listAll,
  listBackups,
  prune,
  removeAll,
  uploadBackup,
  type DriveDeps,
  type NewBackupInfo,
} from '../../cloud/drive';

type StoredFile = { id: string; name: string; createdTime: string; appProperties: Record<string, string>; content: Buffer | null; parents: string[] };

/** A small stand-in for the Drive REST API, enough for the calls Dukaan360 makes. */
function fakeDrive(opts: { expireFirstToken?: boolean; corruptUpload?: boolean; failUpload?: number } = {}) {
  const files = new Map<string, StoredFile>();
  const local = new Map<string, Buffer>();
  let n = 0;
  let clock = Date.parse('2026-12-01T10:00:00Z');
  const tokens: string[] = [];
  let valid = opts.expireFirstToken ? 'tok-2' : 'tok-1';
  const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');
  const ok = (headers: Record<string, string>) => headers.Authorization === `Bearer ${valid}`;
  const meta = (f: StoredFile) => ({
    id: f.id,
    name: f.name,
    createdTime: f.createdTime,
    appProperties: f.appProperties,
    size: f.content ? String(f.content.length) : undefined,
    md5Checksum: f.content ? md5(f.content) : undefined,
  });
  const res = (status: number, body: unknown = '') => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const deps: DriveDeps = {
    async getToken(fresh) {
      const tok = fresh || !tokens.length ? `tok-${tokens.length + 1}` : tokens[tokens.length - 1];
      if (fresh || !tokens.length) tokens.push(tok);
      return tok;
    },
    async request(url, init) {
      if (!ok(init.headers)) return res(401, { error: { code: 401, message: 'Invalid Credentials', status: 'UNAUTHENTICATED' } });
      const u = new URL(url);
      const id = decodeURIComponent(u.pathname.split('/files/')[1] ?? '');
      if (init.method === 'POST') {
        const b = JSON.parse(init.body!) as { name: string; parents: string[]; appProperties: Record<string, string> };
        const f: StoredFile = { id: `f${++n}`, name: b.name, parents: b.parents, appProperties: b.appProperties, createdTime: new Date((clock += 60_000)).toISOString(), content: null };
        files.set(f.id, f);
        return res(200, meta(f));
      }
      if (init.method === 'GET' && !id) {
        assert.equal(u.searchParams.get('spaces'), 'appDataFolder');
        const q = u.searchParams.get('q') ?? '';
        const list = [...files.values()].filter((f) => q.includes(`value='${f.appProperties.app}'`));
        return res(200, { files: list.map(meta) });
      }
      const f = files.get(id);
      if (!f) return res(404, { error: { code: 404, message: 'File not found', errors: [{ reason: 'notFound' }] } });
      if (init.method === 'PATCH') {
        const b = JSON.parse(init.body!) as { appProperties: Record<string, string> };
        f.appProperties = { ...f.appProperties, ...b.appProperties };
        return res(200, meta(f));
      }
      if (init.method === 'DELETE') {
        files.delete(id);
        return res(204);
      }
      return res(400);
    },
    async uploadFile(url, fileUri, headers) {
      if (!ok(headers)) return { status: 401, body: '' };
      if (opts.failUpload) return { status: opts.failUpload, body: JSON.stringify({ error: { code: opts.failUpload, message: 'The user has exceeded their Drive storage quota', errors: [{ reason: 'storageQuotaExceeded' }] } }) };
      assert.match(url, /uploadType=media/);
      const id = decodeURIComponent(new URL(url).pathname.split('/files/')[1]);
      const f = files.get(id)!;
      const body = Buffer.from(local.get(fileUri)!);
      if (opts.corruptUpload) body[0] ^= 0xff;
      f.content = body;
      return { status: 200, body: JSON.stringify(meta(f)) };
    },
    async downloadFile(url, fileUri, headers) {
      if (!ok(headers)) return 401;
      const id = decodeURIComponent(new URL(url).pathname.split('/files/')[1]);
      const f = files.get(id);
      if (!f?.content) return 404;
      local.set(fileUri, Buffer.from(f.content));
      return 200;
    },
    async md5(fileUri) {
      return md5(local.get(fileUri)!);
    },
  };
  return {
    deps,
    files,
    local,
    tick: (ms: number) => (clock += ms),
    now: () => clock,
    expire: () => (valid = `tok-${tokens.length + 1}`),
    addForeign: () => files.set('other', { id: 'other', name: 'x', parents: ['appDataFolder'], appProperties: { app: 'someone-else' }, createdTime: new Date().toISOString(), content: Buffer.from('x') }),
  };
}

const info = (over: Partial<NewBackupInfo> = {}): NewBackupInfo => ({
  createdAt: '2026-12-01T10:00:00.000Z',
  schemaVersion: 6,
  appVersion: '1.0.0',
  device: 'Pixel 7',
  businessName: 'Ali Kiryana Store',
  rawBytes: 4096,
  counts: { products: 120, sales: 3400, parties: 18 },
  ...over,
});

test('drive: upload, list newest first, keep the 3 newest, download intact', async () => {
  const d = fakeDrive();
  d.addForeign();
  for (let i = 1; i <= 5; i++) {
    d.local.set(`file:///b${i}`, Buffer.from(`backup number ${i} `.repeat(50)));
    const b = await uploadBackup(d.deps, `file:///b${i}`, info({ createdAt: `2026-12-0${i}T10:00:00.000Z` }));
    assert.equal(b.complete, true);
    assert.equal(b.businessName, 'Ali Kiryana Store');
    assert.equal(b.counts.sales, 3400);
    assert.equal(b.device, 'Pixel 7');
    assert.equal(b.name, backupFileName(`2026-12-0${i}T10:00:00.000Z`));
  }
  const list = await listBackups(d.deps);
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((b) => d.files.get(b.id)!.content!.toString().slice(0, 15)), ['backup number 5', 'backup number 4', 'backup number 3']);
  assert.ok(d.files.has('other'), 'files of other apps are never touched');
  assert.ok([...d.files.values()].every((f) => f.parents.includes('appDataFolder')));

  await downloadBackup(d.deps, list[1], 'file:///restore');
  assert.equal(d.local.get('file:///restore')!.toString(), d.local.get('file:///b4')!.toString());

  // A file damaged in Drive (or on the way down) is refused.
  d.files.get(list[0].id)!.content![3] ^= 1;
  await assert.rejects(downloadBackup(d.deps, list[0], 'file:///restore2'), /damaged/);

  assert.equal(await removeAll(d.deps), 3);
  assert.deepEqual(await listAll(d.deps), []);
  assert.ok(d.files.has('other'));
});

test('drive: an expired token is refreshed once; failed uploads leave nothing behind', async () => {
  const d = fakeDrive({ expireFirstToken: true });
  d.local.set('file:///a', Buffer.from('hello'));
  const b = await uploadBackup(d.deps, 'file:///a', info());
  assert.equal(b.complete, true);

  // Damaged on the way up: not kept, and older backups are untouched.
  const bad = fakeDrive({ corruptUpload: true });
  bad.local.set('file:///a', Buffer.from('hello world'));
  await assert.rejects(uploadBackup(bad.deps, 'file:///a', info()), (e: unknown) => e instanceof DriveError && e.reason === 'checksum');
  assert.equal(bad.files.size, 0);

  // Drive full: the reason reaches the app so it can say so plainly.
  const full = fakeDrive({ failUpload: 403 });
  full.local.set('file:///a', Buffer.from('hello'));
  await assert.rejects(uploadBackup(full.deps, 'file:///a', info()), (e: unknown) => e instanceof DriveError && e.reason === 'storageQuotaExceeded' && e.status === 403);
  assert.equal(full.files.size, 0);
});

test('drive: unfinished uploads are cleaned up later, finished ones never early', async () => {
  const d = fakeDrive();
  d.local.set('file:///a', Buffer.from('a'));
  await uploadBackup(d.deps, 'file:///a', info());
  // An upload that was cut off halfway (app closed): metadata only.
  const half = await d.deps.request('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await d.deps.getToken(false)}` },
    body: JSON.stringify({ name: 'x', parents: ['appDataFolder'], appProperties: { app: 'dukaan360', complete: '0' } }),
  });
  const halfId = JSON.parse(await half.text()).id as string;
  assert.equal((await listBackups(d.deps)).length, 1, 'unfinished uploads are not offered for restore');
  assert.equal(await prune(d.deps, 3, d.now()), 0, 'too new to remove: it may still be uploading');
  assert.equal(await prune(d.deps, 3, d.now() + 7 * 3_600_000), 1);
  assert.ok(!d.files.has(halfId));
  assert.equal((await listBackups(d.deps)).length, 1);
});

test('drive: property values fit Google’s byte limit without breaking letters', () => {
  assert.equal(fitBytes('abc', 2), 'ab');
  const urdu = 'علی کریانہ اسٹور'.repeat(10);
  const fitted = fitBytes(urdu, 110);
  assert.ok(Buffer.byteLength(fitted) <= 110);
  assert.ok(urdu.startsWith(fitted));
  assert.equal(fitBytes('😀😀', 5), '😀');
});
