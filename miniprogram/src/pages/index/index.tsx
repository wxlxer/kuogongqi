import { useState } from "react";
import { Button, Picker, Text, View } from "@tarojs/components";
import Taro, { useDidShow } from "@tarojs/taro";

import { JawCard } from "@/components/JawCard";
import { api } from "@/lib/api";
import { formatMonthDay, today, ymd } from "@/lib/dates";
import { messageFor } from "@/lib/errors";
import { loadSession, selectedChild, selectChild } from "@/lib/session";
import type { Child, Jaw, Records, User } from "@/lib/types";

import "./index.scss";

export default function IndexPage() {
  const [user, setUser] = useState<User | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [child, setChild] = useState<Child | null>(null);
  const [records, setRecords] = useState<Records | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [startEdit, setStartEdit] = useState<{ jaw: Jaw; value: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const refresh = async () => {
    setError("");
    try {
      const session = await loadSession(true);
      if (!session.user) {
        Taro.redirectTo({ url: "/pages/setup/index?mode=first" });
        return;
      }
      if (session.children.length === 0) {
        Taro.redirectTo({ url: "/pages/setup/index?mode=guard" });
        return;
      }
      const active = selectedChild(session.children);
      if (!active) {
        Taro.redirectTo({ url: "/pages/setup/index?mode=guard" });
        return;
      }
      selectChild(active.id);
      const data = await api.records(active.id);
      setUser(session.user);
      setChildren(session.children);
      setChild(active);
      setRecords(data);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  };

  useDidShow(() => {
    refresh();
  });

  const switchChild = async (next: Child) => {
    selectChild(next.id);
    setChild(next);
    setRecords(null);
    try {
      setRecords(await api.records(next.id));
    } catch (err) {
      setError(messageFor(err));
    }
  };

  const saveStart = async () => {
    if (!startEdit || !child) return;
    setSaving(true);
    try {
      const field = startEdit.jaw === "upper" ? "upperStartedOn" : "lowerStartedOn";
      await api.updateChild(child.id, { [field]: startEdit.value || null });
      setStartEdit(null);
      await refresh();
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setSaving(false);
    }
  };

  const clearStart = async () => {
    if (!startEdit || !child) return;
    setSaving(true);
    try {
      const field = startEdit.jaw === "upper" ? "upperStartedOn" : "lowerStartedOn";
      await api.updateChild(child.id, { [field]: null });
      setStartEdit(null);
      await refresh();
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View className="page">
        <View className="empty">正在读取进度…</View>
      </View>
    );
  }

  if (error) {
    return (
      <View className="page">
        <View className="card">
          <Text className="error-text">{error}</Text>
          <Button className="btn btn-primary retry-btn" onClick={refresh}>
            重新加载
          </Button>
        </View>
      </View>
    );
  }

  if (!child || !records) return null;

  return (
    <View className="page">
      <View className="top-row">
        <Text className="muted top-hint">{child.name} 的扩弓进度</Text>
        {child.role === "member" ? <Text className="pill">共同关注</Text> : null}
      </View>

      {children.length > 1 ? (
        <View className="child-tabs">
          {children.map((item) => (
            <View
              key={item.id}
              className={`chip ${item.id === child.id ? "chip-active" : ""}`}
              onClick={() => switchChild(item)}
            >
              {item.name}
            </View>
          ))}
        </View>
      ) : null}

      <JawCard
        child={child}
        adjustments={records.adjustments}
        jaw="upper"
        onRecord={() => Taro.navigateTo({ url: `/pages/adjustment/index?childId=${child.id}&jaw=upper` })}
        onSetStart={() =>
          setStartEdit({ jaw: "upper", value: child.upperStartedOn ?? ymd(today()) })
        }
      />
      <JawCard
        child={child}
        adjustments={records.adjustments}
        jaw="lower"
        onRecord={() => Taro.navigateTo({ url: `/pages/adjustment/index?childId=${child.id}&jaw=lower` })}
        onSetStart={() =>
          setStartEdit({ jaw: "lower", value: child.lowerStartedOn ?? ymd(today()) })
        }
      />

      {startEdit ? (
        <View className="overlay" onClick={() => setStartEdit(null)}>
          <View className="sheet" onClick={(event) => event.stopPropagation()}>
            <Text className="sheet-title">
              设置{startEdit.jaw === "upper" ? "上颌" : "下颌"}起始日
            </Text>
            <Picker
              mode="date"
              value={startEdit.value}
              end={ymd(today())}
              onChange={(event) => setStartEdit({ ...startEdit, value: String(event.detail.value) })}
            >
              <View className="picker-value">
                <Text className="tnum">{formatMonthDay(new Date(startEdit.value))}</Text>
                <Text className="link">选择日期</Text>
              </View>
            </Picker>
            <Text className="sheet-hint">起始日是矫正第 1 天，用于计算总时长。</Text>
            <View className="sheet-actions">
              <Button className="btn btn-ghost sheet-btn" disabled={saving} onClick={clearStart}>
                清除起始日
              </Button>
              <Button className="btn btn-primary sheet-btn" disabled={saving} onClick={saveStart}>
                保存
              </Button>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
