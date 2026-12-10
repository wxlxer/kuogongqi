import { Button, Text, View } from "@tarojs/components";

import { formatMonthDay, formatTime, formatWeekday } from "@/lib/dates";
import { JAW_LABEL, summarize } from "@/lib/summary";
import type { Adjustment, Child, Jaw } from "@/lib/types";

import "./JawCard.scss";

function StatusPill({ diff }: { diff: number }) {
  if (diff < 0) return <Text className="pill pill-danger">逾期 {-diff} 天</Text>;
  if (diff === 0) return <Text className="pill pill-warn">今天该调整</Text>;
  return <Text className="pill">还差 {diff} 天</Text>;
}

export function JawCard({
  child,
  adjustments,
  jaw,
  onRecord,
  onSetStart,
}: {
  child: Child;
  adjustments: Adjustment[];
  jaw: Jaw;
  onRecord: () => void;
  onSetStart: () => void;
}) {
  const summary = summarize(child, adjustments, jaw);
  const step = jaw === "upper" ? child.upperStep : child.lowerStep;

  return (
    <View className={`jaw-card ${jaw}`}>
      <View className="jaw-bar" />
      <View className="jaw-head">
        <View className="row">
          <View className="jaw-dot" />
          <Text className="jaw-name">{JAW_LABEL[jaw]}</Text>
          <Text className="jaw-meta">
            每 {child.intervalDays} 天 · {step} 格
          </Text>
        </View>
        {summary.started ? <StatusPill diff={summary.diff} /> : null}
      </View>

      {summary.started ? (
        <View>
          <View className="due-block">
            <Text className="due-label">下次调整</Text>
            <View className="due-line">
              <Text className="due-date tnum">{formatMonthDay(summary.due)}</Text>
              <Text className="due-week">{formatWeekday(summary.due)}</Text>
            </View>
            <Text className="due-hint">
              {summary.last
                ? `上次调整 ${formatMonthDay(new Date(summary.last.occurredAt))} ${formatTime(new Date(summary.last.occurredAt))} · ${summary.last.notches} 格`
                : "尚无调整记录，按起始日推算"}
            </Text>
          </View>

          <View className="total-row">
            <Text className="total-label">矫正总时间（起始于 {formatMonthDay(summary.start)}）</Text>
            <Text className="total-value tnum">{summary.dayNumber} 天</Text>
          </View>

          <View className="stats">
            <View className="stat">
              <Text className="stat-label">已进行</Text>
              <Text className="stat-value tnum">{summary.dayNumber} 天</Text>
            </View>
            <View className="stat stat-mid">
              <Text className="stat-label">调整次数</Text>
              <Text className="stat-value tnum">{summary.totalSessions} 次</Text>
            </View>
            <View className="stat">
              <Text className="stat-label">累计格数</Text>
              <Text className="stat-value tnum">{summary.totalNotches} 格</Text>
            </View>
          </View>

          <View className="jaw-actions">
            <Button className="btn btn-primary jaw-btn" onClick={onRecord}>
              记录调整
            </Button>
            <Button className="btn btn-ghost jaw-btn" onClick={onSetStart}>
              起始日
            </Button>
          </View>
        </View>
      ) : (
        <View className="jaw-empty">
          <Text className="muted">{jaw === "upper" ? "上颌" : "下颌"}还没设置起始日期，设置后才能计算下次调整时间。</Text>
          <View className="jaw-empty-row">
            <Text className="jaw-empty-meta">
              已有 {summary.totalSessions} 次记录 · {summary.totalNotches} 格
            </Text>
            <Button className="btn btn-sm btn-primary" onClick={onSetStart}>
              设置起始日
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
