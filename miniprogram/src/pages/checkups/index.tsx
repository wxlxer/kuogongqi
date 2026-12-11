import { useState } from "react";
import { Button, Image, Picker, Text, View } from "@tarojs/components";
import Taro, { useDidShow } from "@tarojs/taro";

import { api } from "@/lib/api";
import { calendarDaysBetween, formatMonthDay, formatTime, formatWeekday, parseYmd, today, ymd } from "@/lib/dates";
import { messageFor } from "@/lib/errors";
import { requireActiveChild } from "@/lib/session";
import type { Checkup, Child } from "@/lib/types";

import "./checkups.scss";

export default function CheckupsPage() {
  const [child, setChild] = useState<Child | null>(null);
  const [items, setItems] = useState<Checkup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [visitDate, setVisitDate] = useState(ymd(today()));
  const [visitTime, setVisitTime] = useState("09:00");
  const [saving, setSaving] = useState(false);

  const refresh = async () => {
    setError("");
    try {
      const active = await requireActiveChild();
      if (!active) return;
      setChild(active.child);
      const records = await api.records(active.child.id);
      setItems(records.checkups);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  };

  useDidShow(() => {
    refresh();
  });

  const openNew = () => {
    if (!child) return;
    Taro.navigateTo({ url: `/pages/checkup/index?childId=${child.id}&mode=new` });
  };

  const openDetail = (id: string) => {
    if (!child) return;
    Taro.navigateTo({ url: `/pages/checkup/index?id=${id}&childId=${child.id}` });
  };

  const nextAt = child?.nextVisitAt ? new Date(child.nextVisitAt) : null;

  const visitDays = (at: Date) => {
    const diff = calendarDaysBetween(at, today());
    if (diff === 0) return "就是今天";
    return diff > 0 ? `还有 ${diff} 天` : `已过 ${-diff} 天`;
  };

  const startEdit = () => {
    if (!child) return;
    const at = nextAt && !Number.isNaN(nextAt.getTime()) ? nextAt : null;
    setVisitDate(at ? ymd(at) : ymd(today()));
    setVisitTime(at ? formatTime(at) : "09:00");
    setEditing(true);
  };

  const saveVisit = async () => {
    if (!child) return;
    const at = new Date(`${visitDate}T${visitTime}:00`);
    if (Number.isNaN(at.getTime())) {
      Taro.showToast({ title: "请选择有效的时间", icon: "none" });
      return;
    }
    setSaving(true);
    try {
      const result = await api.updateChild(child.id, { nextVisitAt: at.toISOString() });
      setChild(result.child);
      setEditing(false);
      Taro.showToast({ title: "已记录下次就医时间", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setSaving(false);
    }
  };

  const clearVisit = async () => {
    if (!child) return;
    setSaving(true);
    try {
      const result = await api.updateChild(child.id, { nextVisitAt: null });
      setChild(result.child);
      setEditing(false);
      Taro.showToast({ title: "已清除", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View className="page">
        <View className="empty">正在读取检查记录…</View>
      </View>
    );
  }

  return (
    <View className="page">
      <View className="checkups-head">
        <Text className="checkups-title">{child ? `${child.name} 的复诊记录` : "复诊记录"}</Text>
        <Text className="muted checkups-count">共 {items.length} 次</Text>
      </View>

      {child ? (
        <View className={`card visit-card${nextAt ? " visit-set" : ""}`}>
          {editing ? (
            <View>
              <View className="visit-row">
                <View className="visit-slot">
                  <Picker mode="date" value={visitDate} start={ymd(today())} onChange={(event) => setVisitDate(String(event.detail.value))}>
                    <View className="visit-picker">
                      <Text className="visit-caption">日期</Text>
                      <Text className="visit-value tnum">
                        {formatMonthDay(new Date(visitDate))} {formatWeekday(new Date(visitDate))}
                      </Text>
                    </View>
                  </Picker>
                </View>
                <View className="visit-slot">
                  <Picker mode="time" value={visitTime} onChange={(event) => setVisitTime(String(event.detail.value))}>
                    <View className="visit-picker">
                      <Text className="visit-caption">时间</Text>
                      <Text className="visit-value tnum">{visitTime}</Text>
                    </View>
                  </Picker>
                </View>
              </View>
              <View className="visit-actions">
                {nextAt ? (
                  <Button className="btn btn-sm btn-ghost" disabled={saving} onClick={clearVisit}>
                    清除
                  </Button>
                ) : null}
                <Button className="btn btn-sm" disabled={saving} onClick={() => setEditing(false)}>
                  取消
                </Button>
                <Button className="btn btn-sm btn-primary" disabled={saving} onClick={saveVisit}>
                  {saving ? "保存中…" : "保存"}
                </Button>
              </View>
            </View>
          ) : (
            <View className="visit-view" onClick={startEdit}>
              <View className="grow">
                <Text className="visit-caption">下次就医</Text>
                {nextAt ? (
                  <Text className="visit-value tnum">
                    {formatMonthDay(nextAt)} {formatWeekday(nextAt)} {formatTime(nextAt)}
                  </Text>
                ) : (
                  <Text className="visit-empty">还没有安排，点这里记录</Text>
                )}
              </View>
              {nextAt ? <Text className="visit-days">{visitDays(nextAt)}</Text> : <Text className="visit-add">＋</Text>}
            </View>
          )}
        </View>
      ) : null}

      <View className="new-checkup" onClick={openNew}>
        <Text className="new-checkup-title">＋ 记录一次检查</Text>
        <Text className="new-checkup-sub">拍下牙齿照片，留一份可回看的复诊档案</Text>
      </View>

      {error ? <View className="card error-text">{error}</View> : null}

      {items.length === 0 ? (
        <View className="empty">还没有检查记录。复诊时可以先拍照再记录日期。</View>
      ) : (
        items.map((item) => {
          const date = parseYmd(item.takenOn);
          const cover = item.photos[0];
          return (
            <View key={item.id} className="card checkup-card" onClick={() => openDetail(item.id)}>
              <View className="checkup-cover">
                {cover ? (
                  <Image className="checkup-cover-img" src={cover.fileID} mode="aspectFill" />
                ) : (
                  <Text className="checkup-cover-empty">无照片</Text>
                )}
              </View>
              <View className="grow checkup-body">
                <Text className="checkup-date tnum">
                  {date ? `${formatMonthDay(date)} ${formatWeekday(date)}` : item.takenOn}
                </Text>
                <Text className="checkup-meta">{item.photos.length} 张照片</Text>
                {item.note ? <Text className="checkup-note">{item.note}</Text> : null}
              </View>
              <Text className="checkup-arrow">›</Text>
            </View>
          );
        })
      )}
    </View>
  );
}
