// 存储适配器：上传仍沿用「服务端签发 URL → 浏览器直接 PUT → 服务端校验」的流程，
// 下载走 /api/files 的无状态签名 URL。
import { signMediaPath } from './media.mjs';

const UPLOAD_TTL_SECONDS = 600;

export function createBlobStorage(store, { origin = '' } = {}) {
  const absolute = (path) => (origin && path.startsWith('/') ? `${origin}${path}` : path);

  return {
    async createSignedUploadUrl(path, options = {}) {
      const signed = await store.createUploadUrl(path, {
        expireSeconds: UPLOAD_TTL_SECONDS,
        ...(options.contentType ? { contentType: options.contentType } : {}),
      });
      return { signedUrl: signed.url };
    },

    async createSignedUrl(path, ttlSeconds = 300) {
      return { signedUrl: absolute(await signMediaPath(store, path, ttlSeconds)) };
    },

    async download(path) {
      const metadata = await store.getMetadata(path, { consistency: 'strong' });
      if (!metadata) {
        const error = new Error('storage_object_not_found');
        error.code = 'storage_object_not_found';
        throw error;
      }
      const stream = await store.get(path, { type: 'stream', consistency: 'strong' });
      if (!stream) {
        const error = new Error('storage_object_not_found');
        error.code = 'storage_object_not_found';
        throw error;
      }
      return new Response(stream, {
        headers: { 'content-type': metadata.contentType ?? 'application/octet-stream' },
      });
    },

    async remove(paths) {
      for (const path of paths) await store.delete(path);
      return { ok: true };
    },
  };
}
