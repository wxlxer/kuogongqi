import { useState } from "react";
import { CalendarDays, CheckCircle2, Plus } from "lucide-react";

import { AdjustmentDialog } from "@/components/AdjustmentDialog";
import { ChildStartDialog } from "@/components/ChildStartDialog";
import { Button } from "@/components/ui/button";
import {
  addDays,
  calendarDaysBetween,
  formatMonthDay,
  formatTime,
  formatWeekday,
  parseYmd,
  startOfDay,
  today,
} from "@/lib/dates";
import type { Adjustment, Child, Jaw, Records } from "@/lib/types";

const JAW_LABEL: Record<Jaw, string> = { upper: "上颌扩弓", lower: "下颌扩弓" };

type Summary =
  | { started: false; totalSessions: number; totalNotches: number }
  | {
      started: true;
      start: Date;
      last: Adjustment | null;
      due: Date;
      diff: number;
      dayNumber: number;
      totalSessions: number;
      totalNotches: number;
    };

function summarize(child: Child, adjustments: Adjustment[], jaw: Jaw): Summary {
  const startedOn = jaw === "upper" ? child.upperStartedOn : child.lowerStartedOn;
  const own = adjustments.filter((item) => item.jaw === jaw);
  const totalSessions = own.length;
  const totalNotches = own.reduce((sum, item) => sum + item.notches, 0);
  if (!startedOn) return { started: false, totalSessions, totalNotches };
  const start = parseYmd(startedOn);
  if (!start) return { started: false, totalSessions, totalNotches };
  const last = own[0] ?? null;
  const base = last ? startOfDay(new Date(last.occurredAt)) : start;
  const due = addDays(base, child.intervalDays);
  const diff = calendarDaysBetween(due, today());
  const dayNumber = Math.max(1, calendarDaysBetween(today(), start) + 1);
  return { started: true, start, last, due, diff, dayNumber, totalSessions, totalNotches };
}

function StatusPill({ diff }: { diff: number }) {
  if (diff < 0) {
    return (
      <span className="rounded-full px-2.5 py-1 text-xs font-medium" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
        逾期 {-diff} 天
      </span>
    );
  }
  if (diff === 0) {
    return (
      <span className="rounded-full px-2.5 py-1 text-xs font-medium" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
        今天该调整
      </span>
    );
  }
  return (
    <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
      还差 {diff} 天
    </span>
  );
}

function JawCard({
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
    <section className={`relative overflow-hidden rounded-2xl border bg-card p-5 shadow-sm ${jaw === "upper" ? "jaw-upper" : "jaw-lower"}`}>
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: "var(--jaw)" }} />
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: "var(--jaw)" }} />
          <h2 className="text-base font-semibold">{JAW_LABEL[jaw]}</h2>
          <span className="text-xs text-muted-foreground">
            每 {child.intervalDays} 天 · {step} 格
          </span>
        </div>
        {summary.started ? <StatusPill diff={summary.diff} /> : null}
      </header>

      {summary.started ? (
        <>
          <div className="mt-4">
            <p className="text-xs text-muted-foreground">下次调整</p>
            <p className="tnum mt-1 flex items-baseline gap-2">
              <span className="text-3xl font-semibold tracking-tight">{formatMonthDay(summary.due)}</span>
              <span className="text-sm text-muted-foreground">{formatWeekday(summary.due)}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.last
                ? `上次调整 ${formatMonthDay(new Date(summary.last.occurredAt))} ${formatTime(new Date(summary.last.occurredAt))} · ${summary.last.notches} 格`
                : "尚无调整记录，按起始日推算"}
            </p>
          </div>

          <div className="mt-3 flex items-center justify-between rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2 text-xs">
            <span className="text-muted-foreground">矫正总时间（起始于 {formatMonthDay(summary.start)}）</span>
            <span className="tnum text-sm font-semibold text-foreground">{summary.dayNumber} 天</span>
          </div>

          <dl className="mt-3 grid grid-cols-3 divide-x rounded-xl bg-muted/50 py-2.5 text-center">
            <div>
              <dt className="text-[11px] text-muted-foreground">已进行</dt>
              <dd className="tnum mt-0.5 text-base font-semibold">{summary.dayNumber} 天</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">调整次数</dt>
              <dd className="tnum mt-0.5 text-base font-semibold">{summary.totalSessions} 次</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">累计格数</dt>
              <dd className="tnum mt-0.5 text-base font-semibold">{summary.totalNotches} 格</dd>
            </div>
          </dl>

          <div className="mt-4 flex gap-2">
            <Button className="flex-1" onClick={onRecord}>
              <Plus />
              记录调整
            </Button>
            <Button variant="outline" onClick={onSetStart}>
              <CalendarDays />
              起始日
            </Button>
          </div>
        </>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {jaw === "upper" ? "上颌" : "下颌"}还没设置起始日期，设置后才能计算下次调整时间。
          </p>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              已有 {summary.totalSessions} 次记录 · {summary.totalNotches} 格
            </p>
            <Button onClick={onSetStart}>
              <CalendarDays />
              设置起始日
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

export function Dashboard({ child, records, onChanged }: { child: Child; records: Records; onChanged: () => void }) {
  const [recordJaw, setRecordJaw] = useState<Jaw | null>(null);
  const [startJaw, setStartJaw] = useState<Jaw | null>(null);

  const adjustments = records.adjustments;
  const lastOf = (jaw: Jaw) => adjustments.find((item) => item.jaw === jaw) ?? null;
  const activeRecordJaw = recordJaw ?? "upper";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between px-1">
        <p className="text-sm text-muted-foreground">{child.name} 的扩弓进度</p>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <CheckCircle2 className="size-3.5" style={{ color: "var(--ok)" }} />
          数据已同步
        </p>
      </div>

      <JawCard
        child={child}
        adjustments={adjustments}
        jaw="upper"
        onRecord={() => setRecordJaw("upper")}
        onSetStart={() => setStartJaw("upper")}
      />
      <JawCard
        child={child}
        adjustments={adjustments}
        jaw="lower"
        onRecord={() => setRecordJaw("lower")}
        onSetStart={() => setStartJaw("lower")}
      />

      {recordJaw ? (
        <AdjustmentDialog
          open={recordJaw !== null}
          onOpenChange={(open) => { if (!open) setRecordJaw(null); }}
          child={child}
          jaw={activeRecordJaw}
          lastAdjustment={lastOf(activeRecordJaw)}
          onChanged={onChanged}
        />
      ) : null}

      {startJaw ? (
        <ChildStartDialog
          open={startJaw !== null}
          onOpenChange={(open) => { if (!open) setStartJaw(null); }}
          child={child}
          jaw={startJaw}
          onChanged={onChanged}
        />
      ) : null}
    </div>
  );
}
