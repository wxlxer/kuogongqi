import { useState } from "react";
import { ChevronRight, ListChecks, Plus } from "lucide-react";

import { AdjustmentDialog } from "@/components/AdjustmentDialog";
import { Button } from "@/components/ui/button";
import { formatMonthTitle, formatTime, formatWeekday } from "@/lib/dates";
import type { Adjustment, Child, Jaw, Records } from "@/lib/types";

const JAW_LABEL: Record<Jaw, string> = { upper: "上颌", lower: "下颌" };

export function HistoryScreen({ child, records, onChanged }: { child: Child; records: Records; onChanged: () => void }) {
  const [jaw, setJaw] = useState<Jaw>("upper");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const own = records.adjustments.filter((item) => item.jaw === jaw);
  const totalNotches = own.reduce((sum, item) => sum + item.notches, 0);
  const editing = editingId ? records.adjustments.find((item) => item.id === editingId) ?? null : null;

  const groups: { title: string; items: Adjustment[] }[] = [];
  for (const item of own) {
    const title = formatMonthTitle(new Date(item.occurredAt));
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.items.push(item);
    else groups.push({ title, items: [item] });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex rounded-full border bg-card p-1">
          {(["upper", "lower"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setJaw(value)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                jaw === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              {JAW_LABEL[value]}
            </button>
          ))}
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus />
          新增
        </Button>
      </div>

      <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm shadow-sm">
        <span className="text-muted-foreground">{JAW_LABEL[jaw]}累计</span>
        <span className="tnum font-semibold">
          {own.length} 次 · {totalNotches} 格
        </span>
      </div>

      {own.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/60 px-6 py-12 text-center">
          <ListChecks className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">还没有{JAW_LABEL[jaw]}调整记录</p>
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            记录第一次调整
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((group) => (
            <section key={group.title} className="flex flex-col gap-2">
              <h3 className="px-1 text-xs font-medium text-muted-foreground">{group.title}</h3>
              <div className="flex flex-col gap-2">
                {group.items.map((item) => {
                  const date = new Date(item.occurredAt);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setEditingId(item.id)}
                      className="flex w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors active:bg-muted/60"
                    >
                      <div className="w-11 shrink-0 text-center">
                        <div className="tnum text-lg leading-tight font-semibold">{date.getDate()}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {date.getMonth() + 1}月 · {formatWeekday(date)}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="tnum text-sm font-medium" style={{ color: "var(--jaw)" }}>
                          +{item.notches} 格
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {item.note || `${formatTime(date)} 调整`}
                        </p>
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <p className="px-1 text-xs text-muted-foreground">点击任意记录可以修改时间、格数或备注。</p>

      {creating ? (
        <AdjustmentDialog
          open={creating}
          onOpenChange={setCreating}
          child={child}
          jaw={jaw}
          lastAdjustment={own[0] ?? null}
          onChanged={onChanged}
        />
      ) : null}

      {editing ? (
        <AdjustmentDialog
          open={editing !== null}
          onOpenChange={(open) => { if (!open) setEditingId(null); }}
          child={child}
          jaw={editing.jaw}
          editing={editing}
          lastAdjustment={own[0] ?? null}
          onChanged={onChanged}
        />
      ) : null}
    </div>
  );
}
