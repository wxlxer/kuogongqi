import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, messageFor } from "@/lib/api";
import { calendarDaysBetween, parseDateTimeInput, toDateTimeInput } from "@/lib/dates";
import type { Adjustment, Child, Jaw } from "@/lib/types";

const JAW_LABEL: Record<Jaw, string> = { upper: "上颌", lower: "下颌" };
const NOTE_MAX = 200;

export function AdjustmentDialog({
  open,
  onOpenChange,
  child,
  jaw,
  editing,
  lastAdjustment,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  child: Child;
  jaw: Jaw;
  editing?: Adjustment | null;
  lastAdjustment?: Adjustment | null;
  onChanged: () => void;
}) {
  const step = jaw === "upper" ? child.upperStep : child.lowerStep;
  const [when, setWhen] = useState("");
  const [notches, setNotches] = useState(step);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWhen(toDateTimeInput(editing ? new Date(editing.occurredAt) : new Date()));
    setNotches(editing ? editing.notches : step);
    setNote(editing?.note ?? "");
    setError("");
    setBusy(false);
  }, [open, editing, step]);

  const picked = parseDateTimeInput(when);
  const gapDays = picked && lastAdjustment && (!editing || editing.id !== lastAdjustment.id)
    ? calendarDaysBetween(picked, new Date(lastAdjustment.occurredAt))
    : null;

  async function save() {
    setError("");
    const date = parseDateTimeInput(when);
    if (!date) {
      setError("请选择有效的调整时间。");
      return;
    }
    if (!Number.isInteger(notches) || notches < 1 || notches > 20) {
      setError("格数需为 1-20 之间的整数。");
      return;
    }
    if (note.length > NOTE_MAX) {
      setError(`备注最多 ${NOTE_MAX} 字。`);
      return;
    }
    setBusy(true);
    try {
      const payload = { occurredAt: date.toISOString(), notches, note: note.trim() || null };
      if (editing) {
        await api.updateAdjustment(editing.id, payload);
        toast.success("已更新这次调整");
      } else {
        await api.createAdjustment({ id: crypto.randomUUID(), childId: child.id, jaw, ...payload });
        toast.success(`已记录${JAW_LABEL[jaw]}调整`);
      }
      onChanged();
      onOpenChange(false);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing) return;
    try {
      await api.voidAdjustment(editing.id);
      toast.success("已删除这条记录");
      onChanged();
      onOpenChange(false);
    } catch (err) {
      toast.error(messageFor(err));
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? "修改" : "记录"}
              {JAW_LABEL[jaw]}调整
            </DialogTitle>
            <DialogDescription>
              计划每 {child.intervalDays} 天调整 {step} 格，实际以这次操作为准。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="occurredAt">调整时间</Label>
              <Input
                id="occurredAt"
                type="datetime-local"
                value={when}
                onChange={(event) => setWhen(event.target.value)}
              />
              {gapDays !== null && gapDays >= 0 && gapDays < child.intervalDays ? (
                <p className="text-xs text-[color:var(--warn)]">
                  距上次调整只有 {gapDays} 天（计划间隔 {child.intervalDays} 天）。
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>调整格数</Label>
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  aria-label="减少一格"
                  onClick={() => setNotches((value) => Math.max(1, value - 1))}
                >
                  <Minus />
                </Button>
                <div className="flex flex-1 items-center justify-center gap-1 rounded-xl border bg-muted/40 py-1.5">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={20}
                    aria-label="格数"
                    className="tnum h-11 w-16 border-0 bg-transparent text-center text-3xl font-semibold shadow-none focus-visible:ring-0"
                    value={Number.isFinite(notches) ? notches : ""}
                    onChange={(event) => setNotches(Number(event.target.value))}
                  />
                  <span className="text-sm text-muted-foreground">格</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  aria-label="增加一格"
                  onClick={() => setNotches((value) => Math.min(20, value + 1))}
                >
                  <Plus />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">默认按计划填好，可改成实际操作格数。</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="note">备注（选填）</Label>
              <Textarea
                id="note"
                maxLength={NOTE_MAX}
                placeholder="例如：孩子说有点酸、医生让加快 / 放缓…"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>

            {error ? (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>

          <DialogFooter className="gap-2">
            {editing ? (
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" onClick={() => setConfirmDelete(true)}>
                <Trash2 />
                删除
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="button" onClick={save} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="删除这条调整记录？"
        description="删除后无法恢复，下次调整时间会按更早的记录重新计算。"
        confirmText="删除"
        destructive
        onConfirm={remove}
      />
    </>
  );
}
