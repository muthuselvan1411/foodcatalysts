// Private object storage. Public routes must authorize the student before using this module.
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const cfg = require('./config');

function safeKey(key) {
  if (typeof key !== 'string' || key.length > 512 || !/^[a-zA-Z0-9][a-zA-Z0-9/_ .-]*$/.test(key) ||
      key.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid storage key.');
  return key;
}

class LocalStorageProvider {
  constructor(root = path.join(cfg.DATA_DIR, 'objects')) { this.root = path.resolve(root); fs.mkdirSync(this.root, { recursive: true }); }
  file(key) { return path.join(this.root, safeKey(key)); }
  async upload(key, data, { contentType = 'application/octet-stream', metadata = {} } = {}) {
    const file = this.file(key); await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.upload-' + require('crypto').randomBytes(8).toString('hex');
    try {
      if (Buffer.isBuffer(data)) await fs.promises.writeFile(tmp, data);
      else if (typeof data === 'string') await fs.promises.copyFile(data, tmp);
      else await pipeline(data, fs.createWriteStream(tmp, { flags: 'wx' }));
      await fs.promises.rename(tmp, file);
      const stat = await fs.promises.stat(file); return { key, size: stat.size, contentType, metadata };
    } finally { await fs.promises.rm(tmp, { force: true }).catch(() => {}); }
  }
  async download(key) { return fs.createReadStream(this.file(key)); }
  async delete(key) { await fs.promises.rm(this.file(key), { force: true }); }
  async exists(key) { try { await fs.promises.access(this.file(key)); return true; } catch (_) { return false; } }
  async getMetadata(key) { const stat = await fs.promises.stat(this.file(key)); return { key, size: stat.size, modifiedAt: stat.mtime }; }
  async list(prefix = '') {
    if (prefix) safeKey(prefix.replace(/\/$/, ''));
    const out = [], root = this.root;
    async function walk(dir) { for (const d of await fs.promises.readdir(dir, { withFileTypes: true })) { const file = path.join(dir, d.name); if (d.isDirectory()) await walk(file); else { const key = path.relative(root, file).replace(/\\/g, '/'); if (key.startsWith(prefix)) out.push({ key, size: (await fs.promises.stat(file)).size }); } } }
    await walk(root); return out;
  }
  async createUploadUrl() { throw new Error('Direct upload URLs require R2 storage.'); }
}

class R2StorageProvider {
  constructor({ accountId = process.env.R2_ACCOUNT_ID, accessKeyId = process.env.R2_ACCESS_KEY_ID,
    secretAccessKey = process.env.R2_SECRET_ACCESS_KEY, bucket = process.env.R2_MEDIA_BUCKET } = {}) {
    if (!accountId || !accessKeyId || !secretAccessKey || !bucket) throw new Error('R2 configuration is incomplete.');
    const sdk = require('@aws-sdk/client-s3');
    this.sdk = sdk; this.bucket = bucket;
    this.client = new sdk.S3Client({ region: 'auto', endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey }, forcePathStyle: true, maxAttempts: 3 });
  }
  async upload(key, data, { contentType = 'application/octet-stream', contentLength, metadata = {} } = {}) {
    safeKey(key);
    const Body = typeof data === 'string' ? fs.createReadStream(data) : data;
    const ContentLength = contentLength || (typeof data === 'string' ? (await fs.promises.stat(data)).size : Buffer.isBuffer(data) ? data.length : undefined);
    if (ContentLength === undefined) throw new Error('R2 streaming upload requires contentLength.');
    const result = await this.client.send(new this.sdk.PutObjectCommand({ Bucket: this.bucket, Key: key, Body, ContentType: contentType, ContentLength, Metadata: metadata }));
    return { key, size: ContentLength, etag: result.ETag, contentType };
  }
  async download(key) { const x = await this.client.send(new this.sdk.GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) })); return x.Body; }
  async delete(key) { await this.client.send(new this.sdk.DeleteObjectCommand({ Bucket: this.bucket, Key: safeKey(key) })); }
  async exists(key) { try { await this.getMetadata(key); return true; } catch (e) { if (e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return false; throw e; } }
  async getMetadata(key) { const x = await this.client.send(new this.sdk.HeadObjectCommand({ Bucket: this.bucket, Key: safeKey(key) })); return { key, size: x.ContentLength, etag: x.ETag, modifiedAt: x.LastModified, contentType: x.ContentType, metadata: x.Metadata || {} }; }
  async list(prefix = '') {
    if (prefix) safeKey(prefix.replace(/\/$/, ''));
    const out = []; let token;
    do { const x = await this.client.send(new this.sdk.ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      out.push(...(x.Contents || []).map(o => ({ key: o.Key, size: o.Size, etag: o.ETag }))); token = x.NextContinuationToken;
    } while (token); return out;
  }
  async createUploadUrl(key, { contentType = 'application/octet-stream', expiresIn = 600 } = {}) {
    const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
    return getSignedUrl(this.client, new this.sdk.PutObjectCommand({ Bucket: this.bucket, Key: safeKey(key), ContentType: contentType }), { expiresIn: Math.min(900, Math.max(60, expiresIn)) });
  }
  async createDownloadUrl(key, { expiresIn = 90 } = {}) {
    const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
    return getSignedUrl(this.client, new this.sdk.GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }), { expiresIn: Math.min(3600, Math.max(30, expiresIn)) });
  }
  async beginMultipart(key, { contentType = 'video/mp4' } = {}) {
    const x = await this.client.send(new this.sdk.CreateMultipartUploadCommand({ Bucket: this.bucket, Key: safeKey(key), ContentType: contentType }));
    return x.UploadId;
  }
  async signPart(key, uploadId, partNumber, { expiresIn = 900 } = {}) {
    if (!uploadId || !Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > 10000) throw new Error('Invalid upload part.');
    const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
    return getSignedUrl(this.client, new this.sdk.UploadPartCommand({ Bucket: this.bucket, Key: safeKey(key), UploadId: uploadId, PartNumber: partNumber }), { expiresIn: Math.min(900, Math.max(60, expiresIn)) });
  }
  async listParts(key, uploadId) {
    const parts = []; let marker;
    do { const x = await this.client.send(new this.sdk.ListPartsCommand({ Bucket: this.bucket, Key: safeKey(key), UploadId: uploadId, PartNumberMarker: marker }));
      parts.push(...(x.Parts || []).map(p => ({ number: p.PartNumber, etag: p.ETag, size: p.Size }))); marker = x.IsTruncated ? x.NextPartNumberMarker : undefined;
    } while (marker); return parts;
  }
  async finishMultipart(key, uploadId, parts) {
    if (!Array.isArray(parts) || !parts.length) throw new Error('No upload parts.');
    return this.client.send(new this.sdk.CompleteMultipartUploadCommand({ Bucket: this.bucket, Key: safeKey(key), UploadId: uploadId,
      MultipartUpload: { Parts: parts.map(p => ({ PartNumber: p.number, ETag: p.etag })) } }));
  }
  async abortMultipart(key, uploadId) { await this.client.send(new this.sdk.AbortMultipartUploadCommand({ Bucket: this.bucket, Key: safeKey(key), UploadId: uploadId })); }
}

function createStorage(kind = process.env.STORAGE_PROVIDER || 'local', options) {
  if (kind === 'local') return new LocalStorageProvider(options?.root);
  if (kind === 'r2') return new R2StorageProvider(options);
  throw new Error('Unsupported storage provider.');
}

module.exports = { safeKey, LocalStorageProvider, R2StorageProvider, createStorage };
