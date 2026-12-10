import { addDays, calendarDaysBetween, parseYmd, startOfDay, today } from "@/lib/dates";
import type { Adjustment, Child, Jaw } from "@/lib/types";

export const JAW_LABEL: Record<Jaw, string> = { upper: "上颌扩弓", lower: "下颌扩弓" };

export type Summary =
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

export function summarize(child: Child, adjustments: Adjustment[], jaw: Jaw): Summary {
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
