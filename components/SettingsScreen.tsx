import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CalendarDays,
  Check,
  Download,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  Plus,
  QrCode,
  Send,
  Smartphone,
  Users,
} from "lucide-react";

import { ChildStartDialog } from "@/components/ChildStartDialog";
import { InviteDialog } from "@/components/InviteDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { BrandMark } from "@/components/AuthScreen";
import { Badge } from "@/components/ui/badge";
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
import { formatMonthDay, parseYmd, today, ymd } from "@/lib/dates";
import type { Child, EmailNotify, User } from "@/lib/types";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function startSummary(child: Child): string {
  const upper = child.upperStartedOn ? formatMonthDay(parseYmd(child.upperStartedOn)!) : "未开始";
  const lower = child.lowerStartedOn ? formatMonthDay(parseYmd(child.lowerStartedOn)!) : "未开始";
  return `上颌 ${upper} · 下颌 ${lower}`;
}

function RenameDialog({
  child,
  open,
  onOpenChange,
  onChanged,
}: {
  child: Child | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !child) return;
    setName(child.name);
    setError("");
    setBusy(false);
  }, [open, child]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!child) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("请填写孩子的名字。");
      return;
    }
    setBusy(true);
    try {
      await api.updateChild(child.id, { name: trimmed });
      toast.success("名字已更新");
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
        <form onSubmit={save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>修改名字</DialogTitle>
            <DialogDescription>只影响显示名称，不影响记录。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="renameChild">孩子的名字</Label>
            <Input id="renameChild" maxLength={20} value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddChildDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [upperStartedOn, setUpperStartedOn] = useState("");
  const [lowerStartedOn, setLowerStartedOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const maxDate = ymd(today());

  useEffect(() => {
    if (!open) return;
    setName("");
    setUpperStartedOn("");
    setLowerStartedOn("");
    setError("");
    setBusy(false);
  }, [open]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const trimmed = name.trim();
    if (!trimmed) {
      setError("请填写孩子的名字。");
      return;
    }
    setBusy(true);
    try {
      const child = await api.createChild(trimmed);
      if (upperStartedOn || lowerStartedOn) {
        await api.updateChild(child.id, {
          upperStartedOn: upperStartedOn || null,
          lowerStartedOn: lowerStartedOn || null,
        });
      }
      toast.success("已添加孩子档案");
      onCreated(child.id);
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
        <form onSubmit={save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>添加孩子</DialogTitle>
            <DialogDescription>每个孩子有独立的上颌 / 下颌计时和记录。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="newChildName">孩子的名字</Label>
            <Input id="newChildName" maxLength={20} placeholder="例如：乐乐" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="newUpperStart" className="text-xs">
                上颌开始（选填）
              </Label>
              <Input id="newUpperStart" type="date" max={maxDate} value={upperStartedOn} onChange={(event) => setUpperStartedOn(event.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="newLowerStart" className="text-xs">
                下颌开始（选填）
              </Label>
              <Input id="newLowerStart" type="date" max={maxDate} value={lowerStartedOn} onChange={(event) => setLowerStartedOn(event.target.value)} />
            </div>
          </div>
          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              添加
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsScreen({
  user,
  children,
  activeChildId,
  onSelectChild,
  onChanged,
  onLogout,
}: {
  user: User;
  children: Child[];
  activeChildId: string | null;
  onSelectChild: (id: string) => void;
  onChanged: () => void;
  onLogout: () => Promise<void>;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [startsForId, setStartsForId] = useState<string | null>(null);
  const [inviteForId, setInviteForId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [notify, setNotify] = useState<EmailNotify | null>(null);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [notifyBusy, setNotifyBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .notifyStatus()
      .then((res) => {
        if (live) setNotify(res?.email ?? { enabled: false, hint: null });
      })
      .catch(() => {
        if (live) setNotify({ enabled: false, hint: null });
      });
    return () => {
      live = false;
    };
  }, []);

  async function saveNotify() {
    const email = notifyEmail.trim();
    if (!email) {
      toast.error("请先填写接收邮箱");
      return;
    }
    setNotifyBusy(true);
    try {
      const res = await api.setEmail(email);
      setNotify(res.email);
      setNotifyEmail("");
      toast.success("已绑定邮箱提醒，到期当天早上 9 点发送到该邮箱");
    } catch (err) {
      toast.error(messageFor(err));
    } finally {
      setNotifyBusy(false);
    }
  }

  async function clearNotify() {
    setNotifyBusy(true);
    try {
      const res = await api.setEmail(null);
      setNotify(res.email);
      toast.success("已解绑邮箱提醒");
    } catch (err) {
      toast.error(messageFor(err));
    } finally {
      setNotifyBusy(false);
    }
  }

  useEffect(() => {
    function onPrompt(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    }
    function onInstalled() {
      setInstallPrompt(null);
      toast.success("已安装到桌面");
    }
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!installPrompt) return;
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setInstallPrompt(null);
    } finally {
      setInstalling(false);
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  const renamingChild = renamingId ? children.find((child) => child.id === renamingId) ?? null : null;
  const startsChild = startsForId ? children.find((child) => child.id === startsForId) ?? null : null;
  const inviteChild = inviteForId ? children.find((child) => child.id === inviteForId) ?? null : null;

  return (
    <div className="flex flex-col gap-4">
      <section className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <div className="grid size-12 place-items-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
          {user.displayName.slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">{user.displayName}</p>
          <p className="truncate text-xs text-muted-foreground">@{user.username}</p>
        </div>
        <Badge variant="secondary" className="gap-1">
          <Check className="size-3" />
          云同步
        </Badge>
      </section>

      <section className="rounded-2xl border bg-card shadow-sm">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Users className="size-4" />
            孩子档案
          </h2>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus />
            添加
          </Button>
        </div>
        <ul className="divide-y">
          {children.map((child) => (
            <li key={child.id} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSelectChild(child.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-sm font-medium">
                    {child.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{child.name}</span>
                      {child.id === activeChildId ? (
                        <Badge variant="secondary" className="px-1.5 text-[10px]">
                          当前
                        </Badge>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">{startSummary(child)}</span>
                  </span>
                </button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`邀请家人关注${child.name}`}
                  onClick={() => setInviteForId(child.id)}
                >
                  <QrCode />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`修改${child.name}的名字`}
                  onClick={() => setRenamingId(child.id)}
                >
                  <Pencil />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`设置${child.name}的起始日期`}
                  onClick={() => setStartsForId(child.id)}
                >
                  <CalendarDays />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Mail className="size-4" />
            邮箱提醒
          </h2>
          <Badge variant={notify?.enabled ? "secondary" : "outline"}>
            {notify?.enabled ? "已绑定" : "未绑定"}
          </Badge>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          到期当天早上 9 点自动发一封邮件，列出上颌 / 下颌该加几格，以及临近的复诊时间。
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          第一次收到的邮件可能落在垃圾 / 广告邮件里，点一下「非垃圾邮件」以后就会正常送达。家人在微信里关注「QQ邮箱提醒」公众号，邮件到达也会推到微信。
        </p>
        {notify?.enabled ? (
          <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            接收邮箱：{notify.hint} · 每个调整周期只提醒一次
          </p>
        ) : null}
        <div className="mt-3 flex flex-col gap-2">
          <Label htmlFor="notifyEmail" className="text-xs">
            接收邮箱
          </Label>
          <Input
            id="notifyEmail"
            type="email"
            inputMode="email"
            autoComplete="email"
            spellCheck={false}
            placeholder={notify?.enabled ? "输入新邮箱以更换" : "you@qq.com"}
            value={notifyEmail}
            onChange={(event) => setNotifyEmail(event.target.value)}
          />
          <div className="flex gap-2">
            <Button className="flex-1" onClick={saveNotify} disabled={notifyBusy || !notifyEmail.trim()}>
              {notifyBusy ? <Loader2 className="animate-spin" /> : <Send />}
              {notify?.enabled ? "更新绑定" : "保存绑定"}
            </Button>
            {notify?.enabled ? (
              <Button variant="outline" onClick={clearNotify} disabled={notifyBusy}>
                解绑
              </Button>
            ) : null}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            邮件由每天的定时任务统一发送，保存后即生效；想立刻确认，可让管理员在 GitHub 仓库 Actions 里手动运行一次「扩弓记到期提醒」。
          </p>
        </div>
      </section>

      <section className="rounded-2xl border bg-card p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Smartphone className="size-4" />
          安装到手机桌面
        </h2>
        {installPrompt ? (
          <Button className="mt-3 w-full" onClick={install} disabled={installing}>
            {installing ? <Loader2 className="animate-spin" /> : <Download />}
            安装到桌面
          </Button>
        ) : (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            在安卓手机 Chrome 中打开本页面，点击右上角菜单，选择「添加到主屏幕」，即可像 App 一样使用。
          </p>
        )}
      </section>

      <section className="rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <BrandMark className="size-9" />
          <div className="flex-1">
            <p className="text-sm font-medium">扩弓记</p>
            <p className="text-xs text-muted-foreground">记录上颌 / 下颌扩弓进度与检查照片</p>
          </div>
        </div>
        <Button className="mt-4 w-full" variant="outline" onClick={() => setConfirmLogout(true)}>
          <LogOut />
          退出登录
        </Button>
      </section>

      <RenameDialog
        child={renamingChild}
        open={renamingChild !== null}
        onOpenChange={(open) => { if (!open) setRenamingId(null); }}
        onChanged={onChanged}
      />
      {startsChild ? (
        <ChildStartDialog
          open
          onOpenChange={(open) => { if (!open) setStartsForId(null); }}
          child={startsChild}
          onChanged={onChanged}
        />
      ) : null}
      {inviteChild ? (
        <InviteDialog
          open
          onOpenChange={(open) => { if (!open) setInviteForId(null); }}
          child={inviteChild}
        />
      ) : null}
      <AddChildDialog
        open={adding}
        onOpenChange={setAdding}
        onCreated={(id) => { onSelectChild(id); onChanged(); }}
      />
      <ConfirmDialog
        open={confirmLogout}
        onOpenChange={setConfirmLogout}
        title="退出登录？"
        description="本机登录状态会清除，记录仍保存在云端，重新登录即可查看。"
        confirmText={loggingOut ? "退出中…" : "退出"}
        destructive
        onConfirm={logout}
      />
    </div>
  );
}
