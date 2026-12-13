// PushPlus 微信推送：接口地址固定，不接受用户提供的 URL（没有 SSRF 面）。
// Token 只存在于服务端数据库，调用方只拿到脱敏提示。
const ENDPOINT = 'https://www.pushplus.plus/send';

export class NotifyError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.name = 'NotifyError';
    this.code = code;
    this.detail = detail;
  }
}

// PushPlus 返回码 → 稳定应用错误码（不把 Provider 文案透给前端）。
const CODE_MAP = {
  900: 'notify_restricted',
  903: 'invalid_token',
  905: 'notify_unverified',
  888: 'notify_quota',
  999: 'notify_rate_limited',
};

export function maskToken(token) {
  const text = String(token ?? '');
  if (text.length < 12) return '****';
  return `${text.slice(0, 4)}****${text.slice(-4)}`;
}

export async function sendPushplus(token, { title, content, template = 'markdown' }) {
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, title, content, template }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new NotifyError('notify_unavailable');
  }
  if (!response.ok) throw new NotifyError('notify_unavailable');
  let data;
  try {
    data = await response.json();
  } catch {
    throw new NotifyError('notify_unavailable');
  }
  const code = Number(data?.code);
  if (code === 200) return { ok: true };
  throw new NotifyError(CODE_MAP[code] ?? 'notify_failed', `code ${Number.isFinite(code) ? code : 'unknown'}`);
}
