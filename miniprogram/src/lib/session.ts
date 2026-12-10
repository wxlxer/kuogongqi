import Taro from "@tarojs/taro";

import { api } from "@/lib/api";
import type { Child, User } from "@/lib/types";

const SELECTED_KEY = "kuogongji.selectedChildId";

let cached: { user: User | null; children: Child[] } | null = null;
let inflight: Promise<{ user: User | null; children: Child[] }> | null = null;

export async function loadSession(force = false): Promise<{ user: User | null; children: Child[] }> {
  if (force) {
    cached = null;
    inflight = null;
  }
  if (cached) return cached;
  if (!inflight) {
    inflight = api
      .bootstrap()
      .then((result) => {
        cached = result;
        return result;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function invalidateSession(): void {
  cached = null;
  inflight = null;
}

export function selectedChild(children: Child[]): Child | null {
  if (children.length === 0) return null;
  const stored = Taro.getStorageSync(SELECTED_KEY);
  const found = children.find((child) => child.id === stored);
  return found ?? children[0];
}

export function selectChild(childId: string): void {
  Taro.setStorageSync(SELECTED_KEY, childId);
}

export function forgetSelectedChild(): void {
  Taro.removeStorageSync(SELECTED_KEY);
}

// 页面级守卫：没有微信身份或孩子档案时跳去建立档案。
export async function requireActiveChild(): Promise<{ user: User; child: Child } | null> {
  const session = await loadSession(true);
  if (!session.user) {
    Taro.redirectTo({ url: "/pages/setup/index?mode=first" });
    return null;
  }
  const child = selectedChild(session.children);
  if (!child) {
    Taro.redirectTo({ url: "/pages/setup/index?mode=guard" });
    return null;
  }
  selectChild(child.id);
  return { user: session.user, child };
}
