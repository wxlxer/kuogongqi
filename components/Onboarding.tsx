import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { BrandMark } from "@/components/AuthScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, messageFor } from "@/lib/api";
import { today, ymd } from "@/lib/dates";

export function Onboarding({ displayName, onCreated }: { displayName: string; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [upperStartedOn, setUpperStartedOn] = useState("");
  const [lowerStartedOn, setLowerStartedOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const maxDate = ymd(today());

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("请填写孩子的名字。");
      return;
    }
    setBusy(true);
    try {
      const child = await api.createChild(name.trim());
      if (upperStartedOn || lowerStartedOn) {
        await api.updateChild(child.id, {
          upperStartedOn: upperStartedOn || null,
          lowerStartedOn: lowerStartedOn || null,
        });
      }
      toast.success("开始记录吧");
      onCreated();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <BrandMark className="size-14" />
        <h1 className="mt-3 text-xl font-semibold">你好，{displayName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">先建立孩子的档案</p>
      </div>

      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="childName">孩子的名字</Label>
            <Input
              id="childName"
              placeholder="例如：乐乐"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="rounded-xl bg-muted/60 p-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              起始日期是开始扩弓的那一天，用于计算「第几天」和下次调整时间。不确定也可以先跳过，之后在「我的」里设置。
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="upperStart" className="text-xs">
                  上颌开始
                </Label>
                <Input
                  id="upperStart"
                  type="date"
                  max={maxDate}
                  value={upperStartedOn}
                  onChange={(event) => setUpperStartedOn(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="lowerStart" className="text-xs">
                  下颌开始
                </Label>
                <Input
                  id="lowerStart"
                  type="date"
                  max={maxDate}
                  value={lowerStartedOn}
                  onChange={(event) => setLowerStartedOn(event.target.value)}
                />
              </div>
            </div>
          </div>

          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            开始记录
          </Button>
        </div>
      </form>
    </div>
  );
}
