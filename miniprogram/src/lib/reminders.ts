import { REMINDER_TEMPLATE_ID } from "@/config";
import { api } from "@/lib/api";
import { RequestError } from "@/lib/errors";

declare const wx: any;

export async function requestReminder(childId: string): Promise<number> {
  if (typeof wx === "undefined" || !wx.requestSubscribeMessage) {
    throw new RequestError("subscribe_unavailable");
  }
  const result: any = await new Promise((resolve, reject) => {
    wx.requestSubscribeMessage({
      tmplIds: [REMINDER_TEMPLATE_ID],
      success: resolve,
      fail: (error: any) => {
        const detail = String(error?.errMsg ?? "");
        reject(new RequestError(detail.includes("cancel") ? "subscribe_cancelled" : "subscribe_failed"));
      },
    });
  });
  if (result?.[REMINDER_TEMPLATE_ID] !== "accept") {
    throw new RequestError("subscribe_cancelled");
  }
  const granted = await api.grantReminder(childId);
  return granted.remaining;
}
