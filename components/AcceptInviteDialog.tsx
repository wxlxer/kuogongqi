import { useEffect, useState } from "react";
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
import { api, messageFor } from "@/lib/api";

export function AcceptInviteDialog({
  code,
  onDone,
}: {
  code: string | null;
  onDone: (child: { id: string; name: string } | null) => void;
}) {
  const [child, setChild] = useState<{ id: string; name: string } | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setBusy(false);
    if (!code) {
      setChild(null);
      setError("");
      setIsOwner(false);
      return;
    }
    let live = true;
    setLoading(true);
    setError("");
    api.previewInvite(code)
      .then((result) => {
        if (!live) return;
        setChild(result.child);
        setIsOwner(result.isOwner);
      })
      .catch((err) => {
        if (live) setError(messageFor(err));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => { live = false; };
  }, [code]);

  async function accept() {
    if (!code) return;
    setBusy(true);
    try {
      const result = await api.acceptInvite(code);
      onDone(result.child);
    } catch (err) {
      setError(messageFor(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open={code !== null} onOpenChange={(open) => { if (!open) onDone(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>收到邀请</DialogTitle>
          <DialogDescription>接受后你们会共同记录同一个孩子的扩弓情况。</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-col items-center gap-2 py-10">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">正在读取邀请…</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" onClick={() => onDone(null)}>
              关闭
            </Button>
          </div>
        ) : child ? (
          <div className="rounded-xl border bg-muted/40 px-4 py-5 text-center">
            <p className="text-sm text-muted-foreground">邀请你一起关注</p>
            <p className="mt-1 text-xl font-semibold">「{child.name}」</p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {isOwner
                ? "这是你自己创建的孩子档案，接受后直接打开即可。"
                : "接受后，调整记录、检查照片和下次时间都会与对方同步。"}
            </p>
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onDone(null)}>
            暂不
          </Button>
          <Button type="button" disabled={!child || loading || busy} onClick={accept}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {isOwner ? "打开记录" : "接受邀请"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
