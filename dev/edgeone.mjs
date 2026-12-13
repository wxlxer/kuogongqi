// 本地 EdgeOne 验证：真实业务路由 + Blob 适配层 + 文件持久化，外加 Vite 前端。
// 与云端差异只有：存储换成文件系统、上传/下载走本机回环。
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createFileStore, edgeDataRoot } from './edge-store.mjs';
import { createEdgeHandler } from '../cloud-functions/_lib/edge-handler.mjs';

const BODY_LIMIT = 6 * 1024 * 1024;

async function readBody(incoming) {
  let size = 0;
  const chunks = [];
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw Object.assign(new Error('payload_too_large'), { status: 413 });
    chunks.push(chunk);
  }
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

export async function startEdgeBackend({ port = 0 } = {}) {
  const store = await createFileStore(edgeDataRoot());
  const handle = createEdgeHandler({
    store,
    cronSecret: () => process.env.CRON_SECRET || 'local-cron-secret',
    wxpusherToken: () => process.env.WXPUSHER_APP_TOKEN || '',
  });

  const server = createServer(async (incoming, outgoing) => {
    try {
      if (process.env.EDGE_DEBUG) console.log('[edge]', incoming.method, incoming.url);
      const url = new URL(incoming.url, `http://${incoming.headers.host}`);
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
        throw Object.assign(new Error('invalid_host'), { status: 403 });
      }
      const body = ['GET', 'HEAD'].includes(incoming.method) ? undefined : await readBody(incoming);
      const request = new Request(url, { method: incoming.method, headers: incoming.headers, body });

      let response;
      if (url.pathname === '/__local/reset' && incoming.method === 'POST') {
        await store.reset();
        response = Response.json({ ok: true });
      } else if (url.pathname === '/__edge/put' && incoming.method === 'PUT') {
        const result = await store.acceptPut(url, request);
        response = Response.json({ ok: result.status === 200 }, { status: result.status });
      } else {
        response = await handle(request);
      }
      outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), 'cache-control': 'no-store' });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      outgoing.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      outgoing.end(JSON.stringify({ error: status === 413 ? 'payload_too_large' : status === 403 ? 'invalid_host' : 'local_failure' }));
    }
  });

  await new Promise((resolveListen, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolveListen); });
  return {
    store,
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose())),
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const backend = await startEdgeBackend();
  process.env.RECORDS_LOCAL_API = backend.origin;
  const vite = await import('vite');
  const frontend = await vite.createServer();
  await frontend.listen();
  frontend.printUrls();
  console.log(`EdgeOne 本地验证后端 ${backend.origin}，数据目录 .tmp/edgeone-data（POST /__local/reset 清空）。`);
  const stop = async () => { await frontend.close(); await backend.close(); process.exit(0); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
