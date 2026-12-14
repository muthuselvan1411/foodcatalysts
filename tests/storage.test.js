const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { safeKey, LocalStorageProvider, R2StorageProvider } = require('../lib/storage');

test('local private storage streams files and rejects path traversal', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-storage-'));
  try {
    const storage = new LocalStorageProvider(root);
    assert.throws(() => safeKey('../secret'), /Invalid/);
    assert.throws(() => safeKey('videos//key'), /Invalid/);
    await storage.upload('videos/1/seg00001.ts', Readable.from(Buffer.from('protected')));
    assert.equal((await storage.getMetadata('videos/1/seg00001.ts')).size, 9);
    assert.equal(await storage.exists('videos/1/seg00001.ts'), true);
    const chunks = []; for await (const chunk of await storage.download('videos/1/seg00001.ts')) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString(), 'protected');
    assert.equal((await storage.list('videos/1')).length, 1);
    await storage.delete('videos/1/seg00001.ts');
    assert.equal(await storage.exists('videos/1/seg00001.ts'), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('R2 adapter signs private GET URLs without contacting Cloudflare', async () => {
  assert.throws(() => new R2StorageProvider({ accountId: '', accessKeyId: '', secretAccessKey: '', bucket: '' }), /incomplete/);
  const storage = new R2StorageProvider({ accountId: 'test', accessKeyId: 'test', secretAccessKey: 'test', bucket: 'private' });
  assert.equal(storage.bucket, 'private');
  const url = new URL(await storage.createDownloadUrl('videos/12/v1/seg00001.ts', { expiresIn: 90 }));
  assert.equal(url.hostname, 'test.r2.cloudflarestorage.com');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '90');
  assert.ok(url.searchParams.get('X-Amz-Signature'));
  await assert.rejects(storage.createDownloadUrl('../secret'), /Invalid/);
  const part = new URL(await storage.signPart('uploads/video.mp4', 'test-upload-id', 1));
  assert.equal(part.searchParams.get('partNumber'), '1');
  assert.equal(part.searchParams.get('uploadId'), 'test-upload-id');
});
