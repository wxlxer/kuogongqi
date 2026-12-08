import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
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
import type { Child } from "@/lib/types";

export function InviteDialog({
  open,
  onOpenChange,
  child,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  child: Child;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [rotating, setRotating] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    setError("");
    setCode(null);
    (async () => {
      try {
        let { invite } = await api.getChildInvite(child.id);
        if (!invite) invite = (await api.createChildInvite(child.id, false)).invite;
        if (live) setCode(invite.code);
      } catch (err) {
        if (live) setError(messageFor(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [open, child.id, attempt]);

  const link = code ? `${window.location.origin}/?invite=${code}` : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("邀请链接已复制");
    } catch {
      toast.error("复制失败，可以让对方直接扫码");
    }
  }

  async function rotate() {
    setRotating(true);
    try {
      const { invite } = await api.createChildInvite(child.id, true);
      setCode(invite.code);
      toast.success("已生成新二维码，旧二维码失效");
    } catch (err) {
      toast.error(messageFor(err));
    } finally {
      setRotating(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>邀请家人一起记录</DialogTitle>
            <DialogDescription>
              对方用手机扫码，登录后即可关注「{child.name}」，看到同一份计时和检查记录。
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-14">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
              <p className="text-sm text-muted-foreground">正在准备二维码…</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-10 text-center">
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
                重试
              </Button>
            </div>
          ) : code ? (
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-2xl border bg-white p-3 shadow-sm">
                <QRCodeSVG
                  value={link}
                  size={200}
                  level="M"
                  marginSize={2}
                  bgColor="#ffffff"
                  fgColor="#0c231e"
                  title={`邀请关注${child.name}`}
                />
              </div>
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                扫码后在应用内登录或注册，确认即可共同记录。
                <br />
                二维码长期有效，发给信任的家人即可。
              </p>
              <div className="w-full rounded-lg bg-muted px-3 py-2">
                <p className="text-[11px] break-all text-muted-foreground select-all">{link}</p>
              </div>
              <button
                type="button"
                disabled={rotating}
                onClick={() => setConfirmRotate(true)}
                className="flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline"
              >
                {rotating ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
                二维码泄露了？重新生成
              </button>
            </div>
          ) : null}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
            <Button type="button" disabled={!code} onClick={copyLink}>
              <Copy />
              复制链接
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmRotate}
        onOpenChange={setConfirmRotate}
        title="重新生成二维码？"
        description="之前发出的二维码会立即失效，对方需要扫新码才能关注。"
        confirmText="重新生成"
        destructive
        onConfirm={rotate}
      />
    </>
  );
}
