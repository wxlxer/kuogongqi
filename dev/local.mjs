// 本地开发专用：内存数据库与存储，运行真实业务路由（cloud-functions/_lib/router.mjs）。
// 该目录不会进入发布产物（webDirectory=dist, functionDirectory=functions）。
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { hashPassword } from '../cloud-functions/_lib/passwords.mjs';

export class LocalError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

const PHOTO_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5kAAAAASUVORK5CYII=';
const nowISO = () => new Date().toISOString();
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);
const localDate = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

function createMemoryDb(tables) {
  return {
    from(table) {
      if (!(table in tables)) throw new LocalError('invalid_table', 400);
      const filters = [];
      const order = [];
      let mode = 'read';
      let values;
      let conflict;
      let columns;
      let count = 1000;
      const query = {
        select(value) { columns = value; return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        order(key, options = {}) { order.push([key, options.ascending !== false]); return query; },
        limit(value) { count = value; return query; },
        insert(value) { mode = 'insert'; values = value; return query; },
        insertIfAbsent(value, options) { mode = 'insert'; values = value; conflict = options.onConflict.split(','); return query; },
        update(value) { mode = 'update'; values = value; return query; },
        then(fulfilled, rejected) {
          return Promise.resolve().then(() => {
            let result;
            if (mode === 'insert') {
              if (conflict && tables[table].some((row) => conflict.every((key) => row[key] === values[key]))) {
                result = [];
              } else {
                const row = { ...values };
                tables[table].push(row);
                result = [row];
              }
            } else {
              result = tables[table].filter((row) => filters.every(([key, value]) => row[key] === value));
              if (mode === 'update') result.forEach((row) => Object.assign(row, values));
            }
            for (const [key, asc] of [...order].reverse()) {
              result = [...result].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (asc ? 1 : -1));
            }
            result = result.slice(0, count).map((row) => (columns
              ? Object.fromEntries(columns.split(',').map((key) => [key, row[key]]))
              : { ...row }));
            return { data: result, error: null };
          }).then(fulfilled, rejected);
        },
      };
      return query;
    },
  };
}

export async function createMemoryRuntime() {
  const tables = {
    users: [], sessions: [], auth_limiter: [], children: [],
    child_members: [], child_invites: [],
    adjustments: [], checkups: [], photos: [],
    notify_targets: [],
  };
  const objects = new Map();
  const signatures = new Map();
  const state = { failReads: false };
  const db = createMemoryDb(tables);

  function sign(path, operation) {
    const token = randomUUID();
    signatures.set(token, { path, operation, expires: Date.now() + 10 * 60_000 });
    return { signedUrl: `/storage/v1/object/${operation === 'upload' ? 'upload/sign' : 'sign'}/11111111-1111-4111-8111-111111111111/${path}?token=${token}` };
  }

  const storage = {
    async createSignedUploadUrl(path) { return sign(path, 'upload'); },
    async createSignedUrl(path) { return sign(path, 'download'); },
    async download(path) {
      const object = objects.get(path);
      if (!object) throw new LocalError('storage_object_not_found', 404);
      return new Response(object.bytes, { headers: { 'content-type': object.type, 'content-length': String(object.bytes.length) } });
    },
    async remove(paths) {
      for (const path of paths) objects.delete(path);
      return { ok: true };
    },
  };

  async function seedUser({ username, password, displayName }) {
    const derived = await hashPassword(password);
    const id = randomUUID();
    tables.users.push({
      id, username, display_name: displayName,
      password_salt: derived.salt, password_hash: derived.hash, password_iterations: derived.iterations,
      created_at: nowISO(),
    });
    return id;
  }

  async function seed() {
    for (const key of Object.keys(tables)) tables[key].length = 0;
    objects.clear();
    signatures.clear();

    const userId = await seedUser({ username: 'demo', password: 'demo1234', displayName: '演示家长' });
    const childId = randomUUID();
    const upperStart = daysAgo(14);
    const lowerStart = daysAgo(10);
    tables.children.push({
      id: childId, owner_id: userId, name: '乐乐',
      upper_started_on: localDate(upperStart), lower_started_on: localDate(lowerStart),
      interval_days: 3, upper_step: 1, lower_step: 2, created_at: nowISO(),
    });
    for (const offset of [14, 11, 8, 5, 2]) {
      const at = daysAgo(offset);
      at.setHours(20, 30, 0, 0);
      tables.adjustments.push({
        id: randomUUID(), owner_id: userId, child_id: childId, jaw: 'upper',
        occurred_at: at.toISOString(), notches: 1, note: offset === 14 ? '第一次调整' : null,
        voided: 0, created_at: nowISO(),
      });
    }
    for (const offset of [10, 7, 4]) {
      const at = daysAgo(offset);
      at.setHours(21, 0, 0, 0);
      tables.adjustments.push({
        id: randomUUID(), owner_id: userId, child_id: childId, jaw: 'lower',
        occurred_at: at.toISOString(), notches: 2, note: null,
        voided: 0, created_at: nowISO(),
      });
    }
    const checkupId = randomUUID();
    tables.checkups.push({
      id: checkupId, owner_id: userId, child_id: childId,
      taken_on: localDate(daysAgo(7)), note: '复诊：扩弓器佩戴正常，牙缝略有变大。',
      voided: 0, created_at: nowISO(),
    });
    const photoId = randomUUID();
    const photoPath = `photos/${photoId}`;
    objects.set(photoPath, { bytes: new Uint8Array(Buffer.from(PHOTO_1PX, 'base64')), type: 'image/png' });
    tables.photos.push({
      id: photoId, owner_id: userId, child_id: childId, checkup_id: checkupId,
      object_path: photoPath, content_type: 'image/png', byte_size: Buffer.from(PHOTO_1PX, 'base64').length,
      status: 'ready', voided: 0, created_at: nowISO(),
    });
  }

  await seed();

  return {
    db, storage, state, tables, seed,
    BackendError: LocalError,
    async transfer(request) {
      const url = new URL(request.url);
      const signed = signatures.get(url.searchParams.get('token'));
      if (!signed || signed.expires < Date.now()) throw new LocalError('signature_expired', 403);
      if (signed.operation === 'download' && request.method === 'GET') return storage.download(signed.path);
      if (signed.operation !== 'upload' || request.method !== 'PUT') throw new LocalError('method_not_allowed', 405);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > 5 * 1024 * 1024) throw new LocalError('payload_too_large', 413);
      objects.set(signed.path, { bytes, type: request.headers.get('content-type') ?? 'application/octet-stream' });
      return Response.json({ ok: true });
    },
  };
}

export async function startLocalBackend(application, { port = 0 } = {}) {
  const runtime = await createMemoryRuntime();
  const handle = application(runtime);
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, `http://${incoming.headers.host}`);
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new LocalError('invalid_host', 403);
      if (!['GET', 'HEAD'].includes(incoming.method) && incoming.headers.origin && incoming.headers.origin !== url.origin) {
        throw new LocalError('invalid_origin', 403);
      }
      let size = 0;
      const chunks = [];
      for await (const chunk of incoming) { size += chunk.length; if (size > 6 * 1024 * 1024) throw new LocalError('payload_too_large', 413); chunks.push(chunk); }
      const request = new Request(url, {
        method: incoming.method,
        headers: incoming.headers,
        ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Buffer.concat(chunks) }),
      });
      let response;
      if (url.pathname === '/__local/reset' && incoming.method === 'POST') {
        await runtime.seed();
        response = Response.json({ ok: true });
      } else if (url.pathname.startsWith('/storage/v1/')) {
        response = await runtime.transfer(request);
      } else {
        response = await handle({ request });
      }
      outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), 'cache-control': 'no-store' });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      const status = error instanceof LocalError ? error.status : 500;
      const code = error instanceof LocalError ? error.code : 'local_failure';
      outgoing.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      outgoing.end(JSON.stringify({ error: code }));
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { runtime, server, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { createApplication } = await import('../cloud-functions/_lib/router.mjs');
  const backend = await startLocalBackend((runtime) => createApplication({
    db: runtime.db,
    storage: runtime.storage,
    origin: '',
    cronSecret: () => process.env.CRON_SECRET || 'local-cron-secret',
    wxpusherToken: () => process.env.WXPUSHER_APP_TOKEN || '',
  }));
  process.env.RECORDS_LOCAL_API = backend.origin;
  const vite = await import('vite');
  let frontend;
  try {
    frontend = await vite.createServer();
    await frontend.listen();
    frontend.printUrls();
  } catch (error) {
    await backend.close();
    throw error;
  }
  console.log(`本地演示账号：demo / demo1234（仅内存数据，重启后恢复）。后端 ${backend.origin}`);
  const stop = async () => { await frontend.close(); await backend.close(); process.exit(0); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
