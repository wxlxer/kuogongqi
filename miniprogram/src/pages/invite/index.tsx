import { useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import Taro, { useLoad, useShareAppMessage } from "@tarojs/taro";

import { api } from "@/lib/api";
import { messageFor } from "@/lib/errors";
import { invalidateSession, selectChild } from "@/lib/session";

import "./invite.scss";

type InviteInfo = { child: { id: string; name: string }; role: "owner" | "member" | "none"; joined: boolean };

export default function InvitePage() {
  const [code, setCode] = useState("");
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "invalid">("loading");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async (raw: string) => {
    if (!raw) {
      setStatus("invalid");
      setDetail("邀请码为空，请让家人重新分享。");
      return;
    }
    try {
      const result = (await api.previewInvite(raw)) as InviteInfo;
      setInfo(result);
      setStatus("ready");
    } catch (err) {
      setStatus("invalid");
      setDetail(messageFor(err));
    }
  };

  useLoad((params) => {
    let raw = String(params.code || params.scene || "");
    try {
      raw = decodeURIComponent(raw);
    } catch {
      // 保留原值，交给校验处理
    }
    setCode(raw);
    load(raw);
  });

  useShareAppMessage(() => ({
    title: info ? `一起记录 ${info.child.name} 的扩弓进度` : "扩弓记",
    path: code ? `/pages/invite/index?code=${code}` : "/pages/index/index",
  }));

  const enter = (childId: string) => {
    invalidateSession();
    selectChild(childId);
    Taro.switchTab({ url: "/pages/index/index" });
  };

  const accept = async () => {
    if (!info || !code) return;
    setBusy(true);
    try {
      await api.acceptInvite(code);
      Taro.showToast({ title: "已加入", icon: "success" });
      setTimeout(() => enter(info.child.id), 400);
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="page">
      <View className="invite-hero">
        <Text className="invite-hero-title">扩弓记</Text>
        <Text className="invite-hero-sub">和家人一起记录孩子的扩弓进度</Text>
      </View>

      {status === "loading" ? <View className="empty">正在读取邀请…</View> : null}

      {status === "invalid" ? (
        <View className="card">
          <Text className="invite-error">{detail}</Text>
          <Button className="btn btn-ghost invite-enter" onClick={() => Taro.switchTab({ url: "/pages/index/index" })}>
            回到我的进度
          </Button>
        </View>
      ) : null}

      {status === "ready" && info ? (
        <View className="card">
          <Text className="invite-child-label">邀请你关注</Text>
          <Text className="invite-child-name">{info.child.name}</Text>

          {info.role === "owner" ? (
            <View>
              <Text className="invite-desc">这是你自己创建的档案。</Text>
              <Button className="btn btn-primary invite-enter" onClick={() => enter(info.child.id)}>
                查看进度
              </Button>
            </View>
          ) : info.joined ? (
            <View>
              <Text className="invite-desc">你已经在这个家庭里，可以直接查看共同记录。</Text>
              <Button className="btn btn-primary invite-enter" onClick={() => enter(info.child.id)}>
                查看进度
              </Button>
            </View>
          ) : (
            <View>
              <Text className="invite-desc">
                加入后，你可以查看并记录 {info.child.name} 的上下颌调整、复诊照片和备注。家人之间共享同一份数据。
              </Text>
              <Button className="btn btn-primary invite-enter" disabled={busy} onClick={accept}>
                {busy ? "正在加入…" : "加入并关注"}
              </Button>
            </View>
          )}

          <Text className="invite-code-note">邀请码 {code}</Text>
        </View>
      ) : null}
    </View>
  );
}
