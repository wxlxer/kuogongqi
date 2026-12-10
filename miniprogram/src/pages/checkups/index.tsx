import { useState } from "react";
import { Image, Text, View } from "@tarojs/components";
import Taro, { useDidShow } from "@tarojs/taro";

import { api } from "@/lib/api";
import { formatMonthDay, formatWeekday, parseYmd } from "@/lib/dates";
import { messageFor } from "@/lib/errors";
import { requireActiveChild } from "@/lib/session";
import type { Checkup, Child } from "@/lib/types";

import "./checkups.scss";

export default function CheckupsPage() {
  const [child, setChild] = useState<Child | null>(null);
  const [items, setItems] = useState<Checkup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
