// WxPusher 微信推送：固定接口，appToken 只放服务端环境变量，用户侧只提交自己的 UID。
// 注意：整体 code=1000 只代表请求被受理，每个接收人的结果在 data[] 里单独给出。
const ENDPOINT = 'https://wxpusher.zjiecode.com/api/send/message';

export class NotifyError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.name = 'NotifyError';
    this.code = code;
    this.detail = detail;
  }
}

export function maskUid(uid) {
  const text = String(uid ?? '');
  if (text.length < 10) return '****';
  return `${text.slice(0, 6)}****${text.slice(-4)}`;
}

export async function sendWxpusher(appToken, uid, { title, content }) {
  if (!appToken) throw new NotifyError('notify_not_configured');
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appToken, summary: title, content, contentType: 1, uids: [uid] }),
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
  if (code !== 1000) {
    if (/apptoken/i.test(String(data?.msg ?? ''))) throw new NotifyError('notify_app_token_invalid');
    throw new NotifyError('notify_failed', `code ${Number.isFinite(code) ? code : 'unknown'}`);
  }
  const item = Array.isArray(data?.data) ? data.data.find((entry) => entry?.uid === uid) : null;
  if (!item) throw new NotifyError('notify_failed', 'no_receipt');
  if (Number(item.code) !== 1000) {
    throw new NotifyError('invalid_uid', typeof item.status === 'string' ? item.status : 'rejected');
  }
  return { ok: true };
}
