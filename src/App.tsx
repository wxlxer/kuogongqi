import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  Images,
  ListChecks,
  Loader2,
  Timer,
  UserRound,
  Users,
} from "lucide-react";

import { AcceptInviteDialog } from "@/components/AcceptInviteDialog";
import { AuthScreen, BrandMark } from "@/components/AuthScreen";
import { CheckupsScreen } from "@/components/CheckupsScreen";
import { Dashboard } from "@/components/Dashboard";
import { HistoryScreen } from "@/components/HistoryScreen";
import { Onboarding } from "@/components/Onboarding";
import { SettingsScreen } from "@/components/SettingsScreen";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Toaster } from "@/components/ui/sonner";
import { api, isAuthError, messageFor } from "@/lib/api";
import type { Child, Records, User } from "@/lib/types";

const CHILD_KEY = "kuogongji.activeChild";
const INVITE_RE = /^[A-Za-z0-9_-]{43}$/;

function readInviteCode(): string | null {
  const code = new URLSearchParams(window.location.search).get("invite");
  return code && INVITE_RE.test(code) ? code : null;
}

function clearInviteCode() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("invite")) return;
  url.searchParams.delete("invite");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

const TABS = [
  { key: "timer", label: "计时", icon: Timer },
  { key: "history", label: "记录", icon: ListChecks },
  { key: "checkups", label: "检查", icon: Images },
  { key: "settings", label: "我的", icon: UserRound },
] as const;

type TabKey = (typeof TABS)[number]["key"];
type Phase = "loading" | "unauth" | "error" | "ready";

function Splash({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
      <BrandMark className="size-14" />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {label}
      </p>
    </div>
  );
}

function FatalError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <BrandMark className="size-14 opacity-60" />
      <p className="text-sm text-muted-foreground">暂时连不上服务，请检查网络后重试。</p>
      <Button onClick={onRetry}>重试</Button>
    </div>
  );
}

function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed bg-card/60 px-6 py-14 text-center">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [records, setRecords] = useState<{ childId: string; data: Records } | null>(null);
  const [recordsError, setRecordsError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [tab, setTab] = useState<TabKey>("timer");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<string | null>(readInviteCode);
  const bootSeq = useRef(0);

  const loadBootstrap = useCallback(async (mode: "initial" | "refresh") => {
    const seq = ++bootSeq.current;
    try {
      const data = await api.bootstrap();
      if (seq !== bootSeq.current) return;
      const list: Child[] = Array.isArray(data?.children) ? data.children : [];
      const stored = localStorage.getItem(CHILD_KEY);
      setUser(data.user);
      setChildren(list);
      setActiveId((prev) => {
        if (prev && list.some((child) => child.id === prev)) return prev;
        if (stored && list.some((child) => child.id === stored)) return stored;
        return list[0]?.id ?? null;
      });
      setPhase("ready");
    } catch (err) {
      if (seq !== bootSeq.current) return;
      if (isAuthError(err)) {
        setUser(null);
        setChildren([]);
        setActiveId(null);
        setRecords(null);
        setPhase("unauth");
        return;
      }
      if (mode === "initial") {
        setPhase("error");
      } else {
        toast.error(messageFor(err));
      }
    }
  }, []);

  useEffect(() => {
    void loadBootstrap("initial");
  }, [loadBootstrap]);

  useEffect(() => {
    if (refreshKey === 0) return;
    void loadBootstrap("refresh");
  }, [refreshKey, loadBootstrap]);

  useEffect(() => {
    if (!activeId) return;
    localStorage.setItem(CHILD_KEY, activeId);
  }, [activeId]);

  useEffect(() => {
    if (phase !== "ready" || !activeId) return;
    let live = true;
    setRecordsError("");
    api
      .records(activeId)
      .then((data) => {
        if (live) setRecords({ childId: activeId, data });
      })
      .catch((err) => {
        if (!live) return;
        if (isAuthError(err)) {
          setPhase("unauth");
          return;
        }
        setRecordsError(messageFor(err));
      });
    return () => {
      live = false;
    };
  }, [phase, activeId, refreshKey]);

  const handleChanged = useCallback(() => setRefreshKey((key) => key + 1), []);

  const handleAuthenticated = useCallback(() => {
    setPhase("loading");
    setRefreshKey((key) => key + 1);
  }, []);

  const finishInvite = useCallback((child: { id: string; name: string } | null) => {
    setPendingInvite(null);
    clearInviteCode();
    if (!child) return;
    toast.success(`已关注「${child.name}」`);
    setActiveId(child.id);
    setTab("timer");
    setRefreshKey((key) => key + 1);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Cookie may already be gone; proceed to the login screen.
    }
    localStorage.removeItem(CHILD_KEY);
    setUser(null);
    setChildren([]);
    setActiveId(null);
    setRecords(null);
    setRecordsError("");
    setTab("timer");
    setSwitcherOpen(false);
    setPhase("unauth");
  }, []);

  const activeChild = children.find((child) => child.id === activeId) ?? null;
  const currentRecords = records && records.childId === activeId ? records.data : null;

  let body: ReactNode;
  if (phase === "loading") {
    body = <Splash label="正在载入…" />;
  } else if (phase === "unauth") {
    body = <AuthScreen onAuthenticated={handleAuthenticated} />;
  } else if (phase === "error") {
    body = <FatalError onRetry={handleAuthenticated} />;
  } else if (!user) {
    body = <Splash label="正在载入…" />;
  } else if (children.length === 0) {
    body = <Onboarding displayName={user.displayName} onCreated={handleAuthenticated} />;
  } else {
    let content: ReactNode;
    if (tab === "settings") {
      content = (
        <SettingsScreen
          user={user}
          children={children}
          activeChildId={activeId}
          onSelectChild={(id) => {
            setActiveId(id);
            setTab("timer");
          }}
          onChanged={handleChanged}
          onLogout={handleLogout}
        />
      );
    } else if (!activeChild) {
      content = <LoadingBlock label="正在读取档案…" />;
    } else if (!currentRecords) {
      content = recordsError ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/60 px-6 py-12 text-center">
          <p className="text-sm text-muted-foreground">{recordsError}</p>
          <Button variant="outline" size="sm" onClick={handleChanged}>
            重新读取
          </Button>
        </div>
      ) : (
        <LoadingBlock label="正在读取记录…" />
      );
    } else if (tab === "timer") {
      content = <Dashboard child={activeChild} records={currentRecords} onChanged={handleChanged} />;
    } else if (tab === "history") {
      content = <HistoryScreen child={activeChild} records={currentRecords} onChanged={handleChanged} />;
    } else {
      content = <CheckupsScreen child={activeChild} records={currentRecords} onChanged={handleChanged} />;
    }

    body = (
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
          <div className="mx-auto flex w-full max-w-md items-center gap-3 px-4 py-3">
            <BrandMark className="size-9 shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="text-base leading-tight font-semibold tracking-tight">扩弓记</h1>
              <p className="text-[11px] leading-tight text-muted-foreground">上颌 / 下颌独立计时</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="max-w-[9.5rem]"
              onClick={() => setSwitcherOpen(true)}
            >
              <Users />
              <span className="truncate">{activeChild?.name ?? "选择孩子"}</span>
              <ChevronDown />
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-md flex-1 px-4 py-4 pb-28">{content}</main>

        <nav
          className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="mx-auto grid w-full max-w-md grid-cols-4">
            {TABS.map(({ key, label, icon: Icon }) => {
              const selected = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-current={selected ? "page" : undefined}
                  className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] transition-colors ${
                    selected ? "text-[color:var(--site-accent)]" : "text-muted-foreground"
                  }`}
                >
                  <Icon className="size-5" strokeWidth={selected ? 2.3 : 1.8} />
                  {label}
                </button>
              );
            })}
          </div>
        </nav>

        <Dialog open={switcherOpen} onOpenChange={setSwitcherOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>切换孩子</DialogTitle>
              <DialogDescription>每个孩子的计时和记录独立保存。</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              {children.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => {
                    setActiveId(child.id);
                    setSwitcherOpen(false);
                  }}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    child.id === activeId ? "border-primary/50 bg-primary/5" : "active:bg-muted/60"
                  }`}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-sm font-medium">
                    {child.name.slice(0, 1)}
                  </span>
                  <span className="flex-1 truncate text-sm font-medium">{child.name}</span>
                  {child.id === activeId ? <Check className="size-4 text-primary" /> : null}
                </button>
              ))}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setSwitcherOpen(false);
                  setTab("settings");
                }}
              >
                管理孩子档案
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <>
      {body}
      <AcceptInviteDialog
        code={phase === "ready" && user ? pendingInvite : null}
        onDone={finishInvite}
      />
      <Toaster position="top-center" />
    </>
  );
}
