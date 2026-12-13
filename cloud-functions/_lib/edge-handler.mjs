// 把持久化与存储注入同一套业务路由；EdgeOne 入口和本地验证服务器共用这里。
import { createApplication } from './router.mjs';
import { createBlobDatabase } from './blob-db.mjs';
import { createBlobStorage } from './blob-storage.mjs';
import { serveMedia } from './media.mjs';

export function createEdgeHandler({ store, origin = '', cronSecret = '', wxpusherToken = '' }) {
  const db = createBlobDatabase(store);
  const storage = createBlobStorage(store);
  const app = createApplication({ db, storage, origin, cronSecret, wxpusherToken });

  return async function handle(request) {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/files') return serveMedia(store, request);
    return app({ request });
  };
}
