// 本地 EdgeOne 验证用的文件存储：实现与 @edgeone/pages-blob 相同的最小接口，
// 数据落在 .tmp/edgeone-data，重启后仍在，可用 POST /__local/reset 清空。
import { mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const PUT_TTL_SECONDS = 600;
const MAX_OBJECT_BYTES = 6 * 1024 * 1024;

const signPut = (secret, key, expires, contentType) =>
  createHmac('sha256', secret).update(`put\n${key}\n${expires}\n${contentType}`).digest('base64url');

function sameSignature(expected, actual) {
  if (typeof actual !== 'string' || actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

export async function createFileStore(root) {
  const objectsDir = join(root, 'objects');
  const secretFile = join(root, 'put-secret');
  await mkdir(objectsDir, { recursive: true });
  let secret;
  try { secret = (await readFile(secretFile, 'utf8')).trim(); } catch { /* 首次启动 */ }
  if (!secret) {
    secret = randomBytes(32).toString('base64url');
    await writeFile(secretFile, secret);
  }

  const fileFor = (key) => join(objectsDir, encodeURIComponent(key));
  const metaFor = (key) => `${fileFor(key)}.meta.json`;

  const store = {
    async get(key, options = {}) {
      const type = options.type ?? 'text';
      let bytes;
      try { bytes = await readFile(fileFor(key)); } catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw error;
      }
      if (type === 'stream') return new Blob([bytes]).stream();
      if (type === 'arrayBuffer') return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      if (type === 'blob') return new Blob([bytes]);
      const text = bytes.toString('utf8');
      if (type === 'json') return JSON.parse(text);
      return text;
    },

    async set(key, value, options = {}) {
      await mkdir(objectsDir, { recursive: true });
      let bytes;
      if (typeof value === 'string') bytes = Buffer.from(value);
      else if (value instanceof ArrayBuffer) bytes = Buffer.from(value);
      else if (value instanceof Blob) bytes = Buffer.from(await value.arrayBuffer());
      else bytes = Buffer.from(await new Response(value).arrayBuffer());
      await writeFile(fileFor(key), bytes);
      if (options.contentType) await writeFile(metaFor(key), JSON.stringify({ contentType: options.contentType }));
    },

    async setJSON(key, value, options = {}) {
      await store.set(key, JSON.stringify(value), { ...options, contentType: 'application/json' });
    },

    async getMetadata(key) {
      try { await stat(fileFor(key)); } catch { return null; }
      let meta = {};
      try { meta = JSON.parse(await readFile(metaFor(key), 'utf8')); } catch { /* 无元数据 */ }
      if (!meta.contentType) meta.contentType = undefined;
      return { contentType: meta.contentType, headers: {} };
    },

    async delete(key) {
      await rm(fileFor(key), { force: true });
      await rm(metaFor(key), { force: true });
    },

    async createUploadUrl(key, options = {}) {
      const expires = Math.floor(Date.now() / 1000) + (options.expireSeconds ?? PUT_TTL_SECONDS);
      const contentType = options.contentType ?? '';
      const signature = signPut(secret, key, expires, contentType);
      return {
        key,
        expiresAt: expires * 1000,
        url: `/__edge/put?key=${encodeURIComponent(key)}&exp=${expires}&ct=${encodeURIComponent(contentType)}&sig=${signature}`,
      };
    },

    async acceptPut(url, request) {
      const key = url.searchParams.get('key') ?? '';
      const expires = Number(url.searchParams.get('exp'));
      const contentType = url.searchParams.get('ct') ?? '';
      const signature = url.searchParams.get('sig') ?? '';
      if (!key.startsWith('photos/') || !Number.isSafeInteger(expires)) return { status: 403 };
      if (expires <= Math.floor(Date.now() / 1000)) return { status: 403 };
      if (!sameSignature(signPut(secret, key, expires, contentType), signature)) return { status: 403 };
      const headerType = (request.headers.get('content-type') ?? '').split(';')[0].trim();
      if (contentType && headerType !== contentType) return { status: 415 };
      const bytes = Buffer.from(await request.arrayBuffer());
      if (bytes.length === 0) return { status: 400 };
      if (bytes.length > MAX_OBJECT_BYTES) return { status: 413 };
      await store.set(key, bytes, contentType ? { contentType } : {});
      return { status: 200 };
    },

    async reset() {
      await rm(root, { recursive: true, force: true });
      await mkdir(objectsDir, { recursive: true });
      secret = randomBytes(32).toString('base64url');
      await writeFile(secretFile, secret);
    },
  };

  return store;
}

export const edgeDataRoot = () => resolve('.tmp/edgeone-data');
