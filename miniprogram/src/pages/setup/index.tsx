import { useState } from "react";
import { Button, Image, Input, Text, View } from "@tarojs/components";
import Taro, { useLoad } from "@tarojs/taro";

import { api, uploadAvatar } from "@/lib/api";
import { messageFor } from "@/lib/errors";
import { invalidateSession, selectChild } from "@/lib/session";

import "./setup.scss";

export default function SetupPage() {
  const [mode, setMode] = useState<"first" | "child" | "guard">("child");
  const [displayName, setDisplayName] = useState("");
  const [avatarPath, setAvatarPath] = useState("");
  const [childName, setChildName] = useState("");
  const [busy, setBusy] = useState(false);

  useLoad((params) => {
    if (params.mode === "first") setMode("first");
    else if (params.mode === "guard") setMode("guard");
    else setMode("child");
  });

  const onChooseAvatar = (event: any) => {
    const url = event?.detail?.avatarUrl;
    if (typeof url === "string" && url) setAvatarPath(url);
  };

  const submit = async () => {
    const name = childName.trim();
    if (!name) {
      Taro.showToast({ title: "请填写孩子的名字", icon: "none" });
      return;
    }
    setBusy(true);
    try {
      if (mode === "first") {
        const nick = displayName.trim() || "家长";
        let avatarFileID: string | undefined;
        if (avatarPath) {
          Taro.showLoading({ title: "上传头像…", mask: true });
          try {
            avatarFileID = await uploadAvatar(avatarPath);
          } finally {
            Taro.hideLoading();
          }
        }
        await api.login(nick, avatarFileID);
      }
      const { child } = await api.createChild(name);
      invalidateSession();
      selectChild(child.id);
      if (mode === "child") {
        Taro.navigateBack();
      } else {
        Taro.switchTab({ url: "/pages/index/index" });
      }
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="page">
      <View className="setup-head">
        <Text className="setup-title">{mode === "first" ? "开始记录扩弓进度" : "添加孩子档案"}</Text>
        <Text className="setup-sub">
          {mode === "first"
            ? "上颌和下颌各有独立的时间线，记录每次调整后自动推算下次时间。"
            : "新档案会保存在你的微信身份下，也可以再邀请家人一起记录。"}
        </Text>
      </View>

      <View className="card">
        {mode === "first" ? (
          <View className="first-block">
            <View className="avatar-field">
              <Button className="avatar-button" openType="chooseAvatar" onChooseAvatar={onChooseAvatar}>
                {avatarPath ? (
                  <Image className="avatar-img" src={avatarPath} mode="aspectFill" />
                ) : (
                  <View className="avatar-placeholder">
                    <Text className="avatar-plus">＋</Text>
                    <Text className="avatar-placeholder-text">选择微信头像</Text>
                  </View>
                )}
              </Button>
              <Text className="avatar-caption">点击头像，可直接使用微信头像</Text>
            </View>

            <View className="field">
              <Text className="field-label">你的称呼</Text>
              <Input
                className="input"
                type="nickname"
                value={displayName}
                onInput={(event) => setDisplayName(event.detail.value)}
                placeholder="点这里，可直接使用微信昵称"
                maxlength={20}
              />
              <Text className="field-hint">点击输入框，键盘上方会出现「使用微信昵称」</Text>
            </View>
          </View>
        ) : null}

        <View className="field">
          <Text className="field-label">孩子名字</Text>
          <Input
            className="input"
            value={childName}
            onInput={(event) => setChildName(event.detail.value)}
            placeholder="比如：小满"
            maxlength={20}
            focus={mode === "child"}
          />
        </View>

        <Button className="btn btn-primary" disabled={busy} onClick={submit}>
          {busy ? "正在保存…" : mode === "first" ? "创建档案" : "保存"}
        </Button>
      </View>

      {mode === "first" ? (
        <Text className="setup-note">
          小程序使用微信身份识别，不需要注册账号密码；邀请家人后，大家看到的是同一份记录。
        </Text>
      ) : null}
    </View>
  );
}
