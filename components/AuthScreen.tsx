import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, messageFor } from "@/lib/api";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="17" fill="var(--site-accent)" />
      <path
        d="M15 39c0-10.5 7.6-19 17-19s17 8.5 17 19"
        fill="none"
        stroke="var(--site-on-accent)"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M32 26v16M27 30l5-4 5 4M27 37l5 4 5-4"
        fill="none"
        stroke="var(--site-on-accent)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.9"
      />
      <path d="M19 44v5M25.5 45v5M32 45.5v5M38.5 45v5M45 44v5" stroke="var(--site-on-accent)" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
    </svg>
  );
}

export function AuthScreen({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function switchMode(next: string) {
    setMode(next === "register" ? "register" : "login");
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!username.trim() || !password) {
      setError("请输入用户名和密码。");
      return;
    }
    if (mode === "register") {
      if (!displayName.trim()) {
        setError("请填写一个称呼，例如「乐乐妈妈」。");
        return;
      }
      if ([...password].length < 8) {
        setError("密码至少 8 位。");
        return;
      }
      if (password !== confirm) {
        setError("两次输入的密码不一致。");
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "login") await api.login(username.trim(), password);
      else await api.register(username.trim(), displayName.trim(), password);
      toast.success(mode === "login" ? "欢迎回来" : "账号创建成功");
      onAuthenticated();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="mb-7 flex flex-col items-center text-center">
        <BrandMark className="size-16" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">扩弓记</h1>
        <p className="mt-1 text-sm text-muted-foreground">记录上颌、下颌的每一次扩弓调整</p>
      </div>

      <div className="w-full max-w-sm rounded-2xl border bg-card p-5 shadow-sm">
        <Tabs value={mode} onValueChange={switchMode} className="mb-5">
          <TabsList className="w-full">
            <TabsTrigger value="login">登录</TabsTrigger>
            <TabsTrigger value="register">注册</TabsTrigger>
          </TabsList>
        </Tabs>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="username">用户名</Label>
            <Input
              id="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="小写字母 / 数字，用于登录"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>

          {mode === "register" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="displayName">你的称呼</Label>
              <Input
                id="displayName"
                placeholder="例如：乐乐妈妈"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">密码</Label>
            <Input
              id="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder={mode === "register" ? "至少 8 位" : "输入密码"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          {mode === "register" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirm">确认密码</Label>
              <Input
                id="confirm"
                type="password"
                autoComplete="new-password"
                placeholder="再输入一次"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {mode === "login" ? "登录" : "创建账号"}
          </Button>
        </form>

        <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
          每个账号的数据相互独立，仅自己登录后可见。
        </p>
        {import.meta.env.DEV ? (
          <p className="mt-2 text-center text-xs text-muted-foreground">本地演示账号：demo / demo1234</p>
        ) : null}
      </div>
    </div>
  );
}
