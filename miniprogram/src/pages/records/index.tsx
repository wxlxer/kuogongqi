import { useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import Taro, { useDidShow } from "@tarojs/taro";

import { api } from "@/lib/api";
import { formatTime, formatWeekday } from "@/lib/dates";
import { messageFor } from "@/lib/errors";
import { requireActiveChild } from "@/lib/session";
import type { Adjustment, Child, Jaw } from "@/lib/types";

import "./records.scss";

function formatOccurred(value: string): string {
  const date = new Date(value);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${formatWeekday(date)} ${formatTime(date)}`;
}

export default function RecordsPage() {
  const [child, setChild] = useState<Child | null>(null);
  const [items, setItems] = useState<Adjustment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = async () => {
    setError("");
    try {
      const active = await requireActiveChild();
      if (!active) return;
      setChild(active.child);
      const records = await api.records(active.child.id);
      setItems(records.adjustments);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  };

  useDidShow(() => {
    refresh();
  });

  const record = (jaw: Jaw) => {
    if (!child) return;
    Taro.navigateTo({ url: `/pages/adjustment/index?childId=${child.id}&jaw=${jaw}` });
  };

  const remove = async (item: Adjustment) => {
    const confirm = await Taro.showModal({
      title: "删除这条调整？",
      content: `${formatOccurred(item.occurredAt)} · ${item.notches} 格`,
      confirmText: "删除",
      confirmColor: "#b23a32",
    });
    if (!confirm.confirm) return;
    try {
      await api.voidAdjustment(item.id);
      setItems((list) => list.filter((entry) => entry.id !== item.id));
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    }
  };

  if (loading) {
    return (
      <View className="page">
        <View className="empty">正在读取记录…</View>
      </View>
    );
  }

  return (
    <View className="page">
      <View className="records-head">
        <Text className="records-title">{child ? `${child.name} 的调整记录` : "调整记录"}</Text>
        <Text className="muted records-count">共 {items.length} 次</Text>
      </View>

      <View className="records-actions">
        <Button className="btn btn-primary flex-btn" onClick={() => record("upper")}>
          记录上颌调整
        </Button>
        <Button className="btn btn-ghost flex-btn" onClick={() => record("lower")}>
          记录下颌调整
        </Button>
      </View>

      {error ? <View className="card error-text">{error}</View> : null}

      {items.length === 0 ? (
        <View className="empty">还没有调整记录，点上面的按钮记下第一次调整。</View>
      ) : (
        <View className="card records-card">
          {items.map((item) => (
            <View key={item.id} className="list-item">
              <View className={`jaw-tag ${item.jaw}`}>{item.jaw === "upper" ? "上" : "下"}</View>
              <View className="grow">
                <Text className="record-time tnum">{formatOccurred(item.occurredAt)}</Text>
                <Text className="record-meta">
                  {item.notches} 格{item.note ? ` · ${item.note}` : ""}
                </Text>
              </View>
              <Text className="record-delete" onClick={() => remove(item)}>
                删除
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
