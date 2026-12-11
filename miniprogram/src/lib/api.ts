import { FUNCTION_NAME } from "@/config";
import { RequestError } from "@/lib/errors";
import { newId } from "@/lib/id";
import type { Adjustment, Checkup, Child, Invite, Jaw, Records, User } from "@/lib/types";

declare const wx: any;

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

type CallResult<T> = { ok: true; data: T } | { ok: false; error?: string };

async function call<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (typeof wx === "undefined") throw new RequestError("cloud_not_ready");
  if (!wx.cloud) throw new RequestError("cloud_not_ready");
  let response: any;
  try {
    response = await wx.cloud.callFunction({ name: FUNCTION_NAME, data: { action, ...payload } });
  } catch (error) {
    console.error("[cloud] callFunction failed", action, error);
    const detail = String((error as any)?.errMsg ?? (error as any)?.message ?? error ?? "");
    if (/FunctionName|FUNCTION_NOT_FOUND|-501000|Function not found/i.test(detail)) {
      throw new RequestError("cloud_function_missing");
    }
    if (/env|environment|CLOUD_INIT|cloud init/i.test(detail)) {
      throw new RequestError("cloud_env_missing");
    }
    throw new RequestError("network_error");
  }
  const result = response?.result as CallResult<T> | undefined;
  if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
    console.error("[cloud] unexpected result", action, response);
    throw new RequestError("invalid_response");
  }
  if (!result.ok) throw new RequestError(typeof result.error === "string" ? result.error : "invalid_response");
  return result.data;
}

export const api = {
  bootstrap: () => call<{ user: User | null; children: Child[] }>("bootstrap"),
  login: async (displayName: string, avatarFileID?: string) => {
    const result = await call<{ user: User; children: Child[] }>("login", { displayName, ...(avatarFileID ? { avatarFileID } : {}) });
    if (avatarFileID && result.user.avatarFileID !== avatarFileID) {
      throw new RequestError("cloud_function_outdated");
    }
    return result;
  },
  updateProfile: async (displayName: string, avatarFileID?: string | null) => {
    const result = await call<{ user: User }>("updateProfile", { displayName, ...(avatarFileID !== undefined ? { avatarFileID } : {}) });
    if (typeof avatarFileID === "string" && avatarFileID && result.user.avatarFileID !== avatarFileID) {
      throw new RequestError("cloud_function_outdated");
    }
    return result;
  },
  createChild: (name: string) => call<{ child: Child }>("createChild", { name }),
  updateChild: (
    id: string,
    changes: Partial<Record<"name" | "intervalDays" | "upperStep" | "lowerStep" | "upperStartedOn" | "lowerStartedOn" | "nextVisitAt", string | number | null>>,
  ) => call<{ child: Child }>("updateChild", { id, changes }),
  records: (childId: string) => call<Records>("records", { childId }),
  createAdjustment: (payload: { id: string; childId: string; jaw: Jaw; occurredAt: string; notches: number; note: string | null }) =>
    call<{ adjustment: Adjustment }>("createAdjustment", payload),
  updateAdjustment: (id: string, changes: { occurredAt?: string; notches?: number; note?: string | null }) =>
    call<{ adjustment: Adjustment }>("updateAdjustment", { id, changes }),
  voidAdjustment: (id: string) => call<{ ok: true }>("voidAdjustment", { id }),
  createCheckup: (payload: { id: string; childId: string; takenOn: string; note: string | null }) =>
    call<{ checkup: Checkup }>("createCheckup", payload),
  updateCheckup: (id: string, changes: { takenOn?: string; note?: string | null }) =>
    call<{ checkup: Checkup }>("updateCheckup", { id, changes }),
  voidCheckup: (id: string) => call<{ ok: true }>("voidCheckup", { id }),
  addPhoto: (payload: { checkupId: string; fileID: string; byteSize: number; contentType: string }) =>
    call<{ photo: unknown }>("addPhoto", payload),
  voidPhoto: (id: string) => call<{ ok: true }>("voidPhoto", { id }),
  getInvite: (childId: string) => call<{ invite: Invite | null }>("getInvite", { childId }),
  createInvite: (childId: string, rotate = false) => call<{ invite: Invite }>("createInvite", { childId, rotate }),
  previewInvite: (code: string) =>
    call<{ child: { id: string; name: string }; role: "owner" | "member" | "none"; joined: boolean }>("previewInvite", { code }),
  acceptInvite: (code: string) => call<{ child: { id: string; name: string } }>("acceptInvite", { code }),
  qrcode: (childId: string) => call<{ fileID: string }>("qrcode", { childId }),
  reminderStatus: (childId: string) => call<{ remaining: number }>("reminderStatus", { childId }),
  grantReminder: (childId: string) => call<{ remaining: number }>("grantReminder", { childId }),
};

function extOf(filePath: string): string {
  const match = /\.([a-zA-Z0-9]+)(?:\?|$)/.exec(filePath);
  const ext = (match?.[1] ?? "jpg").toLowerCase();
  return ext === "jpeg" ? "jpg" : ext;
}

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function uploadPhoto(checkupId: string, filePath: string, byteSize: number): Promise<void> {  const ext = extOf(filePath);
  const contentType = CONTENT_TYPES[ext];
  if (!contentType || byteSize > PHOTO_MAX_BYTES) throw new RequestError("invalid_upload");
  let fileID: string;
  try {
    const uploaded = await wx.cloud.uploadFile({
      cloudPath: `checkups/${checkupId}/${newId()}.${ext}`,
      filePath,
    });
    fileID = uploaded.fileID;
  } catch {
    throw new RequestError("upload_failed");
  }
  try {
    await api.addPhoto({ checkupId, fileID, byteSize, contentType });
  } catch (error) {
    wx.cloud.deleteFile({ fileList: [fileID] }).catch(() => {});
    throw error;
  }
}

export async function uploadAvatar(filePath: string): Promise<string> {
  if (filePath.startsWith("cloud://")) return filePath;
  const ext = extOf(filePath);
  try {
    const uploaded = await wx.cloud.uploadFile({
      cloudPath: `avatars/${newId()}.${ext}`,
      filePath,
    });
    if (!uploaded?.fileID) throw new Error("no fileID");
    return uploaded.fileID;
  } catch {
    throw new RequestError("upload_failed");
  }
}

export function chooseAndUploadPhotos(checkupId: string, count: number, onProgress?: (done: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    wx.chooseMedia({
      count: Math.max(1, Math.min(count, 9)),
      mediaType: ["image"],
      sizeType: ["compressed"],
      sourceType: ["album", "camera"],
      success: async (res: any) => {
        const files: any[] = res.tempFiles ?? [];
        let done = 0;
        try {
          for (const file of files) {
            await uploadPhoto(checkupId, file.tempFilePath, file.size ?? 0);
            done += 1;
            onProgress?.(done);
          }
          resolve(done);
        } catch (error) {
          reject(error);
        }
      },
      fail: (error: any) => {
        if (String(error?.errMsg ?? "").includes("cancel")) resolve(0);
        else reject(new RequestError("upload_failed"));
      },
    });
  });
}
