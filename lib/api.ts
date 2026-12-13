import { preparePhoto } from "./compress-image";
import type { WechatNotify } from "./types";

export class RequestError extends Error {
  constructor(public code: string, public status = 0, public uncertain = false) {
    super(code);
  }
}

export async function requestJson(path: string, init?: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      signal: init?.signal ?? AbortSignal.timeout(20_000),
    });
  } catch {
    throw new RequestError("network_error", 0, true);
  }
  let body: any;
  try {
    body = await response.json();
  } catch {
    throw new RequestError("invalid_response", response.status, true);
  }
  if (!response.ok) {
    throw new RequestError(
      typeof body?.error === "string" ? body.error : "request_failed",
      response.status,
      response.status >= 500 || response.status === 408,
    );
  }
  return body;
}

const post = (path: string, payload: unknown) => requestJson(path, { method: "POST", body: JSON.stringify(payload) });
const patch = (path: string, payload: unknown) => requestJson(path, { method: "PATCH", body: JSON.stringify(payload) });

export const api = {
  register: (username: string, displayName: string, password: string) =>
    post("/api/register", { username, displayName, password }),
  login: (username: string, password: string) => post("/api/login", { username, password }),
  logout: () => post("/api/logout", {}),
  bootstrap: () => requestJson("/api/bootstrap"),
  createChild: (name: string) => post("/api/children", { name }),
  updateChild: (id: string, changes: Partial<Record<"name" | "upperStartedOn" | "lowerStartedOn" | "nextVisitAt", string | null>>) =>
    patch(`/api/children/${id}`, changes),
  records: (childId: string) => requestJson(`/api/children/${childId}/records`),
  getChildInvite: (childId: string): Promise<{ invite: { code: string; createdAt: string } | null }> =>
    requestJson(`/api/children/${childId}/invite`),
  createChildInvite: (childId: string, rotate = false): Promise<{ invite: { code: string; createdAt: string } }> =>
    post(`/api/children/${childId}/invite`, { rotate }),
  previewInvite: (code: string): Promise<{ child: { id: string; name: string }; isOwner: boolean }> =>
    requestJson(`/api/invites/${code}`),
  acceptInvite: (code: string): Promise<{ child: { id: string; name: string } }> =>
    post(`/api/invites/${code}/accept`, {}),
  createAdjustment: (payload: {
    id: string;
    childId: string;
    jaw: "upper" | "lower";
    occurredAt: string;
    notches: number;
    note: string | null;
  }) => post("/api/adjustments", payload),
  updateAdjustment: (id: string, changes: { occurredAt?: string; notches?: number; note?: string | null }) =>
    patch(`/api/adjustments/${id}`, changes),
  voidAdjustment: (id: string) => post(`/api/adjustments/${id}/void`, {}),
  createCheckup: (payload: { id: string; childId: string; takenOn: string; note: string | null }) =>
    post("/api/checkups", payload),
  updateCheckup: (id: string, changes: { takenOn?: string; note?: string | null }) =>
    patch(`/api/checkups/${id}`, changes),
  voidCheckup: (id: string) => post(`/api/checkups/${id}/void`, {}),
  notifyStatus: (): Promise<{ pushplus: WechatNotify }> => requestJson("/api/notify"),
  setPushplus: (token: string | null): Promise<{ pushplus: WechatNotify; test: { ok: boolean; error?: string } | null }> =>
    requestJson("/api/notify/pushplus", { method: "PUT", body: JSON.stringify({ token }) }),
  testPushplus: (): Promise<{ ok: true }> => post("/api/notify/pushplus/test", {}),
  signPhoto: async (id: string): Promise<string> => {
    const result = await post(`/api/photos/${id}/sign`, {});
    const url = result?.signedUrl;
    if (typeof url !== "string" || !url.startsWith("/")) throw new RequestError("invalid_response");
    return url;
  },
  voidPhoto: (id: string) => post(`/api/photos/${id}/void`, {}),
  uploadPhoto: async (checkupId: string, file: File): Promise<void> => {
    let prepared: File;
    try {
      prepared = await preparePhoto(file);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      throw new RequestError(code === "invalid_upload" ? "invalid_upload" : "upload_failed", 0, true);
    }
    const id = crypto.randomUUID();
    const init = await post(`/api/checkups/${checkupId}/photos`, {
      id,
      size: prepared.size,
      contentType: prepared.type,
    });
    const signedUrl = init?.signedUrl;
    if (typeof signedUrl !== "string" || !(signedUrl.startsWith("/") || signedUrl.startsWith("https://"))) {
      throw new RequestError("invalid_response");
    }
    let upload: Response;
    try {
      upload = await fetch(signedUrl, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": prepared.type },
        body: prepared,
      });
    } catch {
      throw new RequestError("upload_failed", 0, true);
    }
    if (!upload.ok) throw new RequestError("upload_failed", upload.status, true);
    await post(`/api/photos/${init.photoId}/complete`, {});
  },
};

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

const MESSAGES: Record<string, string> = {
  network_error: "连接不稳定，请检查网络后重试。",
  invalid_response: "服务返回了无法识别的结果，请重新读取。",
  invalid_credentials: "用户名或密码不正确。",
  login_required: "登录已过期，请重新登录。",
  rate_limited: "尝试次数过多，请稍后再试。",
  username_taken: "这个用户名已被使用，换一个试试。",
  invalid_username: "用户名需为 3-24 位小写字母、数字、下划线或短横线。",
  invalid_password: "密码至少 8 位。",
  invalid_name: "请填写 1-20 个字的名字。",
  invalid_note: "备注最多 200 字。",
  invalid_date: "请选择有效的日期。",
  invalid_time: "请选择有效的调整时间。",
  invalid_notches: "格数需为 1-20 之间的整数。",
  upload_pending: "照片尚未上传完成，请重试。",
  invalid_upload: "仅支持 5MB 以内的 JPG / PNG / WebP 图片。",
  upload_failed: "照片上传失败，请重试。",
  photo_limit: "每次检查最多 12 张照片。",
  storage_unavailable: "照片服务暂时不可用，请稍后重试。",
  not_found: "记录不存在，或已被删除。",
  invalid_invite: "邀请码无效或已失效，请让对方重新生成二维码。",
  write_conflict: "数据有变化，请刷新后重试。",
  database_unavailable: "数据服务暂时不可用，请稍后重试。",
  origin_forbidden: "请通过应用页面访问。",
  invalid_token: "Token 格式不正确，请从 PushPlus 个人中心重新复制。",
  notify_not_configured: "还没有绑定微信提醒。",
  notify_unavailable: "微信推送服务暂时不可用，请稍后重试。",
  notify_unverified: "PushPlus 账号还未实名，请先在官网完成实名。",
  notify_quota: "PushPlus 今日额度已用完，请明天再试。",
  notify_restricted: "PushPlus 账号受到限制（可能触发了限流），请稍后再试。",
  notify_rate_limited: "发送太频繁，PushPlus 暂时拒绝，请稍后再试。",
  notify_failed: "微信推送失败，请检查 PushPlus 配置。",
};

export function messageFor(error: unknown): string {
  const code = error instanceof RequestError ? error.code : "";
  return MESSAGES[code] ?? "操作未完成，请稍后重试。";
}

export function isAuthError(error: unknown): boolean {
  return error instanceof RequestError && error.status === 401;
}
