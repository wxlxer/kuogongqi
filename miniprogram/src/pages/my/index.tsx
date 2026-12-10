import { useState } from "react";
import { Button, Image, Input, Text, View } from "@tarojs/components";
import Taro, { useDidShow, useShareAppMessage } from "@tarojs/taro";

import { api, uploadAvatar } from "@/lib/api";
import { formatMonthDay } from "@/lib/dates";
import { RequestError, messageFor } from "@/lib/errors";
import { requestReminder } from "@/lib/reminders";
import { invalidateSession, requireActiveChild, selectChild } from "@/lib/session";
import type { Child, Invite, User } from "@/lib/types";

import "./my.scss";

export default function MyPage() {
  const [user, setUser] = useState<User | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [child, setChild] = useState<Child | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [qrFileID, setQrFileID] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [reminderLeft, setReminderLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadReminder = (childId: string) => {
    api
      .reminderStatus(childId)
      .then((result) => setReminderLeft(result.remaining))
      .catch(() => setReminderLeft(null));
  };

  const refresh = async () => {
    try {
      const active = await requireActiveChild();
      if (!active) return;
      setUser(active.user);
      setDisplayName(active.user.displayName);
      setChild(active.child);
      const session = await api.bootstrap();
      setChildren(session.children);
      const result = await api.getInvite(active.child.id);
      setInvite(result.invite);
      setQrFileID("");
      loadReminder(active.child.id);
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setLoading(false);
    }
  };

  useDidShow(() => {
    refresh();
  });

  useShareAppMessage(() => ({
    title: child ? `一起记录 ${child.name} 的扩弓进度` : "扩弓记",
    path: invite ? `/pages/invite/index?code=${invite.code}` : "/pages/index/index",
  }));

  const saveName = async () => {
    const name = displayName.trim();
    if (!name) {
      Taro.showToast({ title: "称呼不能为空", icon: "none" });
      return;
    }
    setBusy(true);
    try {
      const result = await api.updateProfile(name, user?.avatarFileID ?? null);
      setUser(result.user);
      invalidateSession();
      Taro.showToast({ title: "已保存", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  const onChooseAvatar = async (event: any) => {
    const url = event?.detail?.avatarUrl;
    if (!url || !user || avatarBusy) return;
    setAvatarBusy(true);
    Taro.showLoading({ title: "上传头像…", mask: true });
    try {
      const fileID = await uploadAvatar(url);
      const result = await api.updateProfile(displayName.trim() || user.displayName, fileID);
      setUser(result.user);
      setDisplayName(result.user.displayName);
      invalidateSession();
      Taro.showToast({ title: "头像已更新", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      Taro.hideLoading();
      setAvatarBusy(false);
    }
  };

  const switchChild = (next: Child) => {
    selectChild(next.id);
    setChild(next);
    setInvite(null);
    setQrFileID("");
    setRenaming(false);
    setReminderLeft(null);
    loadReminder(next.id);
    api
      .getInvite(next.id)
      .then((result) => setInvite(result.invite))
      .catch(() => {});
  };

  const enableReminder = async () => {
    if (!child) return;
    setBusy(true);
    try {
      const remaining = await requestReminder(child.id);
      setReminderLeft(remaining);
      Taro.showToast({ title: "已开启到期提醒", icon: "success" });
    } catch (err) {
      if (err instanceof RequestError && err.code === "subscribe_cancelled") return;
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  const saveChildName = async () => {
    if (!child) return;
    const name = renameDraft.trim();
    if (!name) {
      Taro.showToast({ title: "请填写孩子的名字", icon: "none" });
      return;
    }
    setBusy(true);
    try {
      const result = await api.updateChild(child.id, { name });
      setChild(result.child);
      setChildren((list) => list.map((item) => (item.id === result.child.id ? { ...item, name: result.child.name } : item)));
      setRenaming(false);
      invalidateSession();
      Taro.showToast({ title: "已更新", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  const makeInvite = async (rotate: boolean) => {
    if (!child) return;
    setBusy(true);
    try {
      const result = await api.createInvite(child.id, rotate);
      setInvite(result.invite);
      setQrFileID("");
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  const showQr = async () => {
    if (!child) return;
    if (!invite) {
      Taro.showToast({ title: "先生成邀请码", icon: "none" });
      return;
    }
    if (qrFileID) return;
    setQrLoading(true);
    try {
      const result = await api.qrcode(child.id);
      setQrFileID(result.fileID);
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setQrLoading(false);
    }
  };

  if (loading) {
    return (
      <View className="page">
        <View className="empty">正在读取…</View>
      </View>
    );
  }

  return (
    <View className="page">
      <View className="profile card">
        <View className="profile-head">
          <Button className="profile-avatar" openType="chooseAvatar" onChooseAvatar={onChooseAvatar}>
            {user?.avatarFileID ? (
              <Image className="profile-avatar-img" src={user.avatarFileID} mode="aspectFill" />
            ) : (
              <View className="profile-avatar-fallback">
                <Text className="profile-avatar-letter">{user?.displayName?.slice(0, 1) || "家"}</Text>
              </View>
            )}
          </Button>
          <View className="grow">
            <Text className="profile-name">{user?.displayName || "家长"}</Text>
            <Text className="profile-label">点击头像可更换微信头像</Text>
          </View>
        </View>
        <View className="profile-row">
          <Input
            className="input grow"
            type="nickname"
            value={displayName}
            onInput={(event) => setDisplayName(event.detail.value)}
            maxlength={20}
            placeholder="点这里，可直接使用微信昵称"
          />
          <Button className="btn btn-sm btn-primary profile-save" disabled={busy} onClick={saveName}>
            保存
          </Button>
        </View>
      </View>

      <View className="card">
        <Text className="section-title">孩子档案</Text>
        {children.map((item) => (
          <View key={item.id} className={`child-row ${child?.id === item.id ? "child-row-active" : ""}`} onClick={() => switchChild(item)}>
            <View className="grow">
              <Text className="child-name">{item.name}</Text>
              <Text className="child-meta">
                {item.role === "owner" ? "我创建的" : "共同关注"} · 每 {item.intervalDays} 天 · 上 {item.upperStep} 格 / 下 {item.lowerStep} 格
              </Text>
            </View>
            {child?.id === item.id ? <Text className="child-current">当前</Text> : null}
          </View>
        ))}
        <Button className="btn btn-ghost add-child" onClick={() => Taro.navigateTo({ url: "/pages/setup/index?mode=child" })}>
          ＋ 添加孩子档案
        </Button>
        {child ? (
          renaming ? (
            <View className="rename-box">
              <Input
                className="input grow"
                value={renameDraft}
                onInput={(event) => setRenameDraft(event.detail.value)}
                maxlength={20}
                focus
              />
              <Button className="btn btn-sm btn-primary" disabled={busy} onClick={saveChildName}>
                保存
              </Button>
              <Button className="btn btn-sm btn-ghost" onClick={() => setRenaming(false)}>
                取消
              </Button>
            </View>
          ) : (
            <Text
              className="rename-link"
              onClick={() => {
                setRenameDraft(child.name);
                setRenaming(true);
              }}
            >
              修改当前孩子的名字
            </Text>
          )
        ) : null}
      </View>

      {child ? (
        <View className="card">
          <Text className="section-title">到期提醒</Text>
          <Text className="invite-hint">到达调整日当天 9:00，通过微信「服务通知」提醒你。每次授权可收到一次提醒。</Text>
          <View className="reminder-row">
            <Text className="reminder-count">
              {reminderLeft === null ? "提醒次数：—" : `可提醒次数：${reminderLeft}`}
            </Text>
            <Button className="btn btn-sm btn-primary" disabled={busy} onClick={enableReminder}>
              {reminderLeft && reminderLeft > 0 ? "补充提醒" : "开启提醒"}
            </Button>
          </View>
        </View>
      ) : null}

      {child ? (
        <View className="card">
          <Text className="section-title">邀请家人一起记录</Text>
          {invite ? (
            <View>
              <Text className="invite-hint">
                把小程序分享给家人，或用下面的小程序码邀请。加入后可以看到并修改 {child.name} 的同一份记录。
              </Text>
              <View className="invite-code-box">
                <Text className="invite-code tnum">{invite.code}</Text>
                <Text className="invite-code-label">
                  邀请码 · {formatMonthDay(new Date(invite.createdAt))} 生成
                </Text>
              </View>
              {qrFileID ? <Image className="invite-qr" src={qrFileID} mode="aspectFit" showMenuByLongpress /> : null}
              <View className="invite-actions">
                <Button className="btn btn-sm btn-primary invite-btn" openType="share">
                  分享给家人
                </Button>
                <Button className="btn btn-sm btn-ghost invite-btn" disabled={qrLoading} onClick={showQr}>
                  {qrLoading ? "生成中…" : qrFileID ? "已显示小程序码" : "显示小程序码"}
                </Button>
              </View>
              <Text className="invite-rotate" onClick={() => makeInvite(true)}>
                重新生成邀请码（旧码失效）
              </Text>
            </View>
          ) : (
            <View>
              <Text className="invite-hint">还没有邀请码。生成后，家人扫码即可共同记录 {child.name} 的进度。</Text>
              <Button className="btn btn-sm btn-primary" disabled={busy} onClick={() => makeInvite(false)}>
                生成邀请码
              </Button>
            </View>
          )}
        </View>
      ) : null}

      <View className="about">
        <Text className="about-line">扩弓记 · 微信小程序版</Text>
        <Text className="about-line">数据保存在微信云开发环境，只有共同关注的家庭成员可以访问。</Text>
      </View>
    </View>
  );
}
