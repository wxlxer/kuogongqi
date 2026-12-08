// 照片下载的无状态凭证：HMAC 签名把「对象路径 + 过期时间」绑在一起，
// URL 本身即授权，不需要 Cookie，也不会把下载请求打回应用路由。
// 密钥首次使用时生成并存进 Blob，多个实例重读后取同一个值。
import { errorJson } from './http.mjs';

const SECRET_KEY = 'app/media-secret';
const SECRET_CACHE = new WeakMap();
const TTL_MAX_SECONDS = 3600;
const PHOTO_PATH = /^photos\/[0-9a-f-]{36}$/;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function hmacKey(secret) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function sign(secret, data) {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return base64url(new Uint8Array(signature));
}

async function verify(secret, data, signature) {
  const key = await hmacKey(secret);
  return crypto.subtle.verify('HMAC', key, fromBase64url(signature), new TextEncoder().encode(data));
}

function loadSecret(store) {
  const cached = SECRET_CACHE.get(store);
  if (cached) return cached;
  const pending = (async () => {
    const existing = await store.get(SECRET_KEY, { type: 'text', consistency: 'strong' });
    if (typeof existing === 'string' && existing.length >= 32) return existing;
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const candidate = base64url(bytes);
    await store.set(SECRET_KEY, candidate, { cacheControl: 'no-store' });
    const stored = await store.get(SECRET_KEY, { type: 'text', consistency: 'strong' });
    return typeof stored === 'string' && stored.length >= 32 ? stored : candidate;
  })().catch((error) => {
    SECRET_CACHE.delete(store);
    throw error;
  });
  SECRET_CACHE.set(store, pending);
  return pending;
}

export async function signMediaPath(store, path, ttlSeconds = 300) {
  const secret = await loadSecret(store);
  const ttl = Math.min(TTL_MAX_SECONDS, Math.max(30, Math.floor(Number(ttlSeconds) || 300)));
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const signature = await sign(secret, `media\n${path}\n${expires}`);
  return `/api/files?path=${encodeURIComponent(path)}&exp=${expires}&sig=${signature}`;
}

const HEADERS_BASE = {
  'cache-control': 'private, max-age=300',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export async function serveMedia(store, request) {
  if (!['GET', 'HEAD'].includes(request.method)) return errorJson('method_not_allowed', 405);
  const url = new URL(request.url);
  const path = url.searchParams.get('path') ?? '';
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') ?? '';
  const now = Math.floor(Date.now() / 1000);
  if (!PHOTO_PATH.test(path) || !SIGNATURE_PATTERN.test(sig) || !Number.isSafeInteger(exp)) {
    return errorJson('invalid_signature', 403);
  }
  if (exp <= now || exp > now + TTL_MAX_SECONDS + 60) return errorJson('signature_expired', 403);

  let object;
  try {
    const secret = await loadSecret(store);
    if (!(await verify(secret, `media\n${path}\n${exp}`, sig))) return errorJson('invalid_signature', 403);
    const metadata = await store.getMetadata(path, { consistency: 'strong' });
    if (!metadata) return errorJson('not_found', 404);
    object = { metadata };
    if (request.method === 'GET') {
      const stream = await store.get(path, { type: 'stream', consistency: 'strong' });
      if (!stream) return errorJson('not_found', 404);
      object.stream = stream;
    }
  } catch {
    return errorJson('storage_unavailable', 503);
  }

  const headers = {
    ...HEADERS_BASE,
    'content-type': object.metadata.contentType ?? 'application/octet-stream',
    'content-disposition': 'inline',
  };
  if (object.metadata.headers?.['content-length']) headers['content-length'] = object.metadata.headers['content-length'];
  return new Response(object.stream ?? null, { status: 200, headers });
}
