import { useState } from "react";
import { Button, Input, Picker, Text, Textarea, View } from "@tarojs/components";
import Taro, { useLoad } from "@tarojs/taro";

import { api } from "@/lib/api";
import { formatMonthDay, formatWeekday, today, ymd } from "@/lib/dates";
import { messageFor } from "@/lib/errors";
import { newId } from "@/lib/id";
import { requestReminder } from "@/lib/reminders";
import { requireActiveChild } from "@/lib/session";
import type { Jaw } from "@/lib/types";

import "./adjustment.scss";

function nowTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export default function AdjustmentPage() {
  const [childId, setChildId] = useState("");
  const [jaw, setJaw] = useState<Jaw>("upper");
  const [date, setDate] = useState(ymd(today()));
  const [time, setTime] = useState(nowTime());
  const [notches, setNotches] = useState(1);
  const [note, setNote] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useLoad(async (params) => {
    try {
      const active = await requireActiveChild();
      if (!active) return;
      const id = params.childId || active.child.id;
      const nextJaw: Jaw = params.jaw === "lower" ? "lower" : "upper";
      const records = await api.records(id);
      setChildId(id);
      setJaw(nextJaw);
      setNotches(nextJaw === "upper" ? records.child.upperStep : records.child.lowerStep);
      setReady(true);
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    }
  });

  const changeNotches = (delta: number) => {
    setNotches((value) => Math.min(20, Math.max(1, value + delta)));
  };

  const submit = async () => {
    if (!childId) return;
    if (!Number.isInteger(notches) || notches < 1 || notches > 20) {
      Taro.showToast({ title: "格数需为 1-20 之间的整数", icon: "none" });
      return;
    }
    const occurred = new Date(`${date}T${time}:00`);
    if (Number.isNaN(occurred.getTime())) {
      Taro.showToast({ title: "请选择有效的时间", icon: "none" });
      return;
    }
    setBusy(true);
    try {
      await api.createAdjustment({
        id: newId(),
        childId,
        jaw,
        occurredAt: occurred.toISOString(),
        notches,
        note: note.trim() || null,
      });
      let reminderOn = false;
      try {
        await requestReminder(childId);
        reminderOn = true;
      } catch {
        // 拒绝订阅不影响这次记录的保存
      }
      Taro.showToast({ title: reminderOn ? "已记录，到期会提醒" : "已记录", icon: "success" });
      setTimeout(() => Taro.navigateBack(), reminderOn ? 800 : 400);
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return (
      <View className="page">
        <View className="empty">正在准备…</View>
      </View>
    );
  }

  return (
    <View className="page">
      <View className={`jaw-banner ${jaw}`}>
        <Text className="jaw-banner-title">{jaw === "upper" ? "上颌扩弓" : "下颌扩弓"}调整</Text>
        <Text className="jaw-banner-sub">记录后会自动推算下次调整日期</Text>
      </View>

      <View className="card">
        <View className="field">
          <Text className="field-label">调整日期</Text>
          <Picker mode="date" value={date} end={ymd(today())} onChange={(event) => setDate(String(event.detail.value))}>
            <View className="picker-value">
              <Text className="tnum">
                {formatMonthDay(new Date(date))} {formatWeekday(new Date(date))}
              </Text>
              <Text className="link">选择</Text>
            </View>
          </Picker>
        </View>

        <View className="field">
          <Text className="field-label">调整时间</Text>
          <Picker mode="time" value={time} onChange={(event) => setTime(String(event.detail.value))}>
            <View className="picker-value">
              <Text className="tnum">{time}</Text>
              <Text className="link">选择</Text>
            </View>
          </Picker>
        </View>

        <View className="field">
          <Text className="field-label">本次加力格数</Text>
          <View className="stepper">
            <View className="stepper-btn" onClick={() => changeNotches(-1)}>
              −
            </View>
            <Text className="stepper-value tnum">{notches} 格</Text>
            <View className="stepper-btn" onClick={() => changeNotches(1)}>
              ＋
            </View>
          </View>
        </View>

        <View className="field">
          <Text className="field-label">备注（可选）</Text>
          <Textarea
            className="textarea"
            value={note}
            onInput={(event) => setNote(event.detail.value)}
            placeholder="比如：孩子说有点酸"
            maxlength={200}
          />
        </View>
      </View>

      <Button className="btn btn-primary" disabled={busy} onClick={submit}>
        {busy ? "正在保存…" : "保存这次调整"}
      </Button>
    </View>
  );
}
