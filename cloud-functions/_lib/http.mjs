// HTTP 基础工具：同源校验、有界 JSON 读取、稳定错误码。
// 应用身份只来自本应用自己的会话校验，绝不使用平台身份回退。

export const BODY_LIMIT_BYTES = 8192;

export class AppError extends Error {
  constructor(code, status) {
    super(code);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}

const NO_STORE = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' };

export function json(value, status = 200, extra = {}) {
  return Response.json(value, { status, headers: { ...NO_STORE, ...extra } });
}

export function errorJson(code, status, extra = {}) {
  return json({ error: code }, status, extra);
}

// EdgeOne 文件路由直接暴露 /api/*；旧网关会把 app 段替换成部署的物理函数名，
// 也可能先剥掉 /functions/v1。两种前缀都归一成同一条应用路径。
export function applicationPath(request) {
  const { pathname } = new URL(request.url);
  if (pathname === '/api' || pathname.startsWith('/api/')) return pathname;
  const match = pathname.match(/^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(\/.*)?$/);
  if (!match) throw new AppError('not_found', 404);
  return match[1] || '/';
}

// 不安全方法必须与页面同源（SameSite Cookie 之外的第二道 CSRF 防线）。
// 未显式配置 APP_ORIGIN 时使用请求自身的 origin：生产为 HTTPS 站点，
// 本地开发为 Vite 的 loopback 地址，两处都与浏览器 Origin 一致。
export function requireTrustedOrigin(request, configuredOrigin = '') {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  // 浏览器对同源请求会带 Sec-Fetch-Site: same-origin，页面脚本无法伪造。
  // CDN 回源改写的 Host/转发头不在我们控制内时，这条是可靠的同源依据。
  if (request.headers.get('sec-fetch-site') === 'same-origin') return;
  const origin = request.headers.get('origin');
  if (!origin) throw new AppError('origin_forbidden', 403);
  let expected;
  if (configuredOrigin) {
    let url;
    try { url = new URL(configuredOrigin); } catch { throw new AppError('application_auth_not_configured', 503); }
    expected = url.origin;
  } else {
    // CDN 回源会把 request.url 换成内部地址。EdgeOne 默认只补 X-Forwarded-Proto，
    // Host 头仍是浏览器访问的域名；两者组合即可还原浏览器看到的同源。
    const url = new URL(request.url);
    const allowed = new Set([url.origin]);
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
    const scheme = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : url.protocol.slice(0, -1);
    const hosts = [request.headers.get('x-forwarded-host'), request.headers.get('host')]
      .flatMap((value) => (value ?? '').split(','))
      .map((value) => value.trim())
      .filter(Boolean);
    for (const host of hosts) {
      allowed.add(`${scheme}://${host}`);
      if (url.protocol === 'http:') allowed.add(`https://${host}`);
    }
    if (!allowed.has(origin)) throw new AppError('origin_forbidden', 403);
    return;
  }
  if (origin !== expected) throw new AppError('origin_forbidden', 403);
}

// 按实际读取的字节数设上限，不信任 Content-Length。
async function readBodyBytes(request, maxBytes) {
  const body = request.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          await reader.cancel();
          throw new AppError('payload_too_large', 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }
  // Node 运行时可能给的是普通流/Buffer/字符串，而不是 Web ReadableStream。
  if (body && typeof body[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let size = 0;
    for await (const chunk of body) {
      const part = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk);
      size += part.length;
      if (size > maxBytes) throw new AppError('payload_too_large', 413);
      chunks.push(part);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }
  let bytes;
  if (typeof request.arrayBuffer === 'function') {
    bytes = new Uint8Array(await request.arrayBuffer());
  } else if (typeof request.text === 'function') {
    bytes = new TextEncoder().encode(await request.text());
  } else if (typeof body === 'string') {
    bytes = new TextEncoder().encode(body);
  } else if (body && ArrayBuffer.isView(body)) {
    bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  } else {
    throw new AppError('invalid_input', 400);
  }
  if (bytes.length > maxBytes) throw new AppError('payload_too_large', 413);
  return bytes;
}

export async function readJson(request, maxBytes = BODY_LIMIT_BYTES) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new AppError('invalid_input', 400);
  }
  const bytes = await readBodyBytes(request, maxBytes);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new AppError('invalid_input', 400);
  }
}

// 把数据层结果转换成业务结果：错误保留为稳定的应用错误码，不泄露 Provider 细节。
export function rows(result) {
  if (result?.error || !Array.isArray(result?.data)) throw new AppError('database_unavailable', 503);
  return result.data;
}
