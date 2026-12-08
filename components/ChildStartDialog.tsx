import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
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
import { api, messageFor } from "@/lib/api";
import { parseYmd, today, ymd } from "@/lib/dates";
import type { Child, Jaw } from "@/lib/types";

const JAW_LABEL: Record<Jaw, string> = { upper: "上颌", lower: "下颌" };

export function ChildStartDialog({
  open,
  onOpenChange,
  child,
  jaw,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  child: Child;
  jaw?: Jaw;
  onChanged: () => void;
}) {
  const [upperStartedOn, setUpperStartedOn] = useState("");
  const [lowerStartedOn, setLowerStartedOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const maxDate = ymd(today());

  useEffect(() => {
    if (!open) return;
    setUpperStartedOn(child.upperStartedOn ?? "");
    setLowerStartedOn(child.lowerStartedOn ?? "");
    setError("");
    setBusy(false);
  }, [open, child.id, child.upperStartedOn, child.lowerStartedOn]);

  async function save() {
    setError("");
    const changes: { upperStartedOn?: string | null; lowerStartedOn?: string | null } = {};
    if (jaw !== "lower") {
      if (upperStartedOn && (!parseYmd(upperStartedOn) || upperStartedOn > maxDate)) {
        setError("上颌起始日期无效。");
        return;
      }
      changes.upperStartedOn = upperStartedOn || null;
    }
    if (jaw !== "upper") {
      if (lowerStartedOn && (!parseYmd(lowerStartedOn) || lowerStartedOn > maxDate)) {
        setError("下颌起始日期无效。");
        return;
      }
      changes.lowerStartedOn = lowerStartedOn || null;
    }
    setBusy(true);
    try {
      await api.updateChild(child.id, changes);
      toast.success("起始日期已更新");
      onChanged();
      onOpenChange(false);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{jaw ? `设置${JAW_LABEL[jaw]}起始日` : "扩弓起始日期"}</DialogTitle>
          <DialogDescription>
            用于计算「第几天」和下次调整时间；清空表示该侧尚未开始。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {jaw !== "lower" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="upperStartedOn">上颌开始日期</Label>
              <Input
                id="upperStartedOn"
                type="date"
                max={maxDate}
                value={upperStartedOn}
                onChange={(event) => setUpperStartedOn(event.target.value)}
              />
            </div>
          ) : null}
          {jaw !== "upper" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lowerStartedOn">下颌开始日期</Label>
              <Input
                id="lowerStartedOn"
                type="date"
                max={maxDate}
                value={lowerStartedOn}
                onChange={(event) => setLowerStartedOn(event.target.value)}
              />
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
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
  );
}
