import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CalendarDays,
  Camera,
  ChevronRight,
  Images,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";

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
import { api, messageFor, PHOTO_TYPES } from "@/lib/api";
import {
  calendarDaysBetween,
  formatFullDate,
  formatTime,
  formatWeekday,
  parseDateTimeInput,
  parseYmd,
  toDateTimeInput,
  today,
  ymd,
} from "@/lib/dates";
import type { Checkup, Child, Photo, Records } from "@/lib/types";

const RAW_PHOTO_MAX_BYTES = 25 * 1024 * 1024;

function PhotoTile({
  photo,
  onOpen,
  onDelete,
}: {
  photo: Photo;
  onOpen: (url: string) => void;
  onDelete: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (photo.status !== "ready") return;
    let live = true;
    setUrl(null);
    setFailed(false);
    api.signPhoto(photo.id)
      .then((signed) => { if (live) setUrl(signed); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [photo.id, photo.status]);

  return (
    <div className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
      {photo.status === "ready" && url ? (
        <button type="button" className="block size-full" onClick={() => onOpen(url)}>
          <img src={url} alt="检查照片" className="size-full object-cover" />
        </button>
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 p-1 text-center">
          {photo.status !== "ready" ? (
            <>
              <ImagePlus className="size-5 text-muted-foreground" />
              <span className="text-[10px] leading-tight text-muted-foreground">未完成</span>
            </>
          ) : failed ? (
            <span className="text-[10px] text-muted-foreground">加载失败</span>
          ) : (
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          )}
        </div>
      )}
      <button
        type="button"
        aria-label="删除这张照片"
        onClick={onDelete}
        className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/55 text-white"
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  );
}

function CreateCheckupDialog({
  open,
  onOpenChange,
  child,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  child: Child;
  onCreated: (id: string) => void;
}) {
  const [takenOn, setTakenOn] = useState(ymd(today()));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const maxDate = ymd(today());

  useEffect(() => {
    if (!open) return;
    setTakenOn(ymd(today()));
    setNote("");
    setError("");
    setBusy(false);
  }, [open]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!parseYmd(takenOn)) {
      setError("请选择有效的日期。");
      return;
    }
    setBusy(true);
    try {
      const created = await api.createCheckup({
        id: crypto.randomUUID(),
        childId: child.id,
        takenOn,
        note: note.trim() || null,
      });
      toast.success("已创建检查记录");
      onCreated(created.id);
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
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>新增检查记录</DialogTitle>
            <DialogDescription>记下复诊或检查日期，之后随时补充照片。</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="takenOn">检查日期</Label>
            <Input id="takenOn" type="date" max={maxDate} value={takenOn} onChange={(event) => setTakenOn(event.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="checkupNote">备注（选填）</Label>
            <Textarea
              id="checkupNote"
              maxLength={200}
              placeholder="例如：复诊，医生看了牙缝变化…"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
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
              创建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NextVisitDialog({
  open,
  onOpenChange,
  child,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  child: Child;
  onSaved: () => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const at = child.nextVisitAt ? new Date(child.nextVisitAt) : null;
    setValue(at && !Number.isNaN(at.getTime()) ? toDateTimeInput(at) : `${ymd(today())}T09:00`);
    setError("");
    setBusy(false);
  }, [open, child.nextVisitAt]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const at = parseDateTimeInput(value);
    if (!at) {
      setError("请选择有效的日期和时间。");
      return;
    }
    setBusy(true);
    try {
      await api.updateChild(child.id, { nextVisitAt: at.toISOString() });
      toast.success("已记录下次就医时间");
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    setError("");
    try {
      await api.updateChild(child.id, { nextVisitAt: null });
      toast.success("已清除下次就医时间");
      onSaved();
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
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>下次就医时间</DialogTitle>
            <DialogDescription>记下预约的复诊时间，检查页会显示倒计时。</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nextVisitAt">日期与时间</Label>
            <Input
              id="nextVisitAt"
              type="datetime-local"
              min={`${ymd(today())}T00:00`}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </div>

          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            {child.nextVisitAt ? (
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={busy} onClick={clear}>
                清除
              </Button>
            ) : null}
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

function NextVisitCard({ child, onChanged }: { child: Child; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const raw = child.nextVisitAt ? new Date(child.nextVisitAt) : null;
  const at = raw && !Number.isNaN(raw.getTime()) ? raw : null;
  const diff = at ? calendarDaysBetween(at, today()) : 0;

  return (
    <div className="rounded-2xl border bg-card px-4 py-3 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
          <CalendarDays className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">下次就医</p>
          {at ? (
            <p className="tnum mt-0.5 truncate text-sm font-semibold">
              {formatFullDate(at)} · {formatWeekday(at)} {formatTime(at)}
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-muted-foreground">还没有安排</p>
          )}
        </div>
        {at ? (
          <span
            className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium"
            style={diff >= 0 ? { background: "var(--ok-soft)", color: "var(--ok)" } : { background: "var(--danger-soft)", color: "var(--danger)" }}
          >
            {diff === 0 ? "就是今天" : diff > 0 ? `还有 ${diff} 天` : `已过 ${-diff} 天`}
          </span>
        ) : null}
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => setOpen(true)}>
          {at ? "修改" : "设置"}
        </Button>
      </div>
      <NextVisitDialog open={open} onOpenChange={setOpen} child={child} onSaved={onChanged} />
    </div>
  );
}

export function CheckupsScreen({ child, records, onChanged }: { child: Child; records: Records; onChanged: () => void }) {
  const [creating, setCreating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [confirmCheckupId, setConfirmCheckupId] = useState<string | null>(null);
  const [confirmPhotoId, setConfirmPhotoId] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  const detail: Checkup | null = detailId ? records.checkups.find((item) => item.id === detailId) ?? null : null;

  useEffect(() => {
    if (detailId && !records.checkups.some((item) => item.id === detailId)) setDetailId(null);
  }, [records, detailId]);

  async function addPhotos(files: FileList | null) {
    if (!detail || !files || files.length === 0) return;
    const candidates = Array.from(files);
    const valid = candidates.filter((file) => PHOTO_TYPES.includes(file.type) && file.size > 0 && file.size <= RAW_PHOTO_MAX_BYTES);
    if (valid.length !== candidates.length) {
      toast.error(`已跳过 ${candidates.length - valid.length} 个格式不支持或超过 25MB 的文件`);
    }
    if (valid.length === 0) return;
    setUploading({ done: 0, total: valid.length });
    let uploaded = 0;
    for (const [index, file] of valid.entries()) {
      try {
        await api.uploadPhoto(detail.id, file);
        uploaded += 1;
      } catch (err) {
        toast.error(messageFor(err));
      }
      setUploading({ done: index + 1, total: valid.length });
    }
    setUploading(null);
    onChanged();
    if (uploaded > 0) toast.success(`已上传 ${uploaded} 张照片`);
  }

  async function removeCheckup() {
    if (!confirmCheckupId) return;
    try {
      await api.voidCheckup(confirmCheckupId);
      toast.success("已删除检查记录");
      setDetailId(null);
      onChanged();
    } catch (err) {
      toast.error(messageFor(err));
    }
  }

  async function removePhoto() {
    if (!confirmPhotoId) return;
    try {
      await api.voidPhoto(confirmPhotoId);
      toast.success("已删除照片");
      onChanged();
    } catch (err) {
      toast.error(messageFor(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">检查记录</h2>
          <p className="text-xs text-muted-foreground">复诊照片按日期存档，方便对比变化</p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus />
          新增检查
        </Button>
      </div>

      <NextVisitCard child={child} onChanged={onChanged} />

      {records.checkups.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/60 px-6 py-12 text-center">
          <Images className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">还没有检查记录</p>
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            创建第一条检查记录
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {records.checkups.map((checkup) => {
            const date = parseYmd(checkup.takenOn);
            const ready = checkup.photos.filter((photo) => photo.status === "ready").length;
            return (
              <button
                key={checkup.id}
                type="button"
                onClick={() => setDetailId(checkup.id)}
                className="flex w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors active:bg-muted/60"
              >
                <div className="w-12 shrink-0 rounded-xl py-1.5 text-center" style={{ background: "var(--ok-soft)", color: "var(--ok)" }}>
                  <div className="tnum text-lg leading-tight font-semibold">{date ? date.getDate() : "—"}</div>
                  <div className="text-[10px]">{date ? `${date.getMonth() + 1}月` : ""}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {date ? `${formatFullDate(date)} · ${formatWeekday(date)}` : checkup.takenOn}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{checkup.note || "检查记录"}</p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <Images className="size-3.5" />
                    {checkup.photos.length === 0 ? "暂无照片" : `${checkup.photos.length} 张照片`}
                    {checkup.photos.length > ready ? `（${checkup.photos.length - ready} 张未完成）` : ""}
                  </p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      )}

      <CreateCheckupDialog
        open={creating}
        onOpenChange={setCreating}
        child={child}
        onCreated={(id) => { setDetailId(id); onChanged(); }}
      />

      <Dialog open={detail !== null} onOpenChange={(open) => { if (!open) setDetailId(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CalendarDays className="size-4" />
                  {(() => {
                    const date = parseYmd(detail.takenOn);
                    return date ? `${formatFullDate(date)} · ${formatWeekday(date)}` : detail.takenOn;
                  })()}
                </DialogTitle>
                <DialogDescription>{detail.note || "没有备注"}</DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-3 gap-2">
                {detail.photos.map((photo) => (
                  <PhotoTile
                    key={photo.id}
                    photo={photo}
                    onOpen={setViewer}
                    onDelete={() => setConfirmPhotoId(photo.id)}
                  />
                ))}
                {detail.photos.length < 12 ? (
                  <button
                    type="button"
                    disabled={uploading !== null}
                    onClick={() => galleryInput.current?.click()}
                    className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed bg-muted/30 text-muted-foreground disabled:opacity-60"
                  >
                    {uploading ? (
                      <>
                        <Loader2 className="size-5 animate-spin" />
                        <span className="text-[10px]">{uploading.done}/{uploading.total}</span>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="size-5" />
                        <span className="text-[10px]">添加照片</span>
                      </>
                    )}
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={uploading !== null} onClick={() => cameraInput.current?.click()}>
                  <Camera />
                  拍照
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={uploading !== null} onClick={() => galleryInput.current?.click()}>
                  <ImagePlus />
                  从相册选择
                </Button>
                <span className="self-center text-xs text-muted-foreground">原图自动压缩，单张上限 25MB</span>
              </div>

              <DialogFooter>
                <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" onClick={() => setConfirmCheckupId(detail.id)}>
                  <Trash2 />
                  删除记录
                </Button>
                <Button type="button" variant="outline" onClick={() => setDetailId(null)}>
                  关闭
                </Button>
              </DialogFooter>

              <input
                ref={galleryInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }}
              />
              <input
                ref={cameraInput}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }}
              />
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={viewer !== null} onOpenChange={(open) => { if (!open) setViewer(null); }}>
        <DialogContent className="max-w-3xl border-0 bg-black/90 p-2" showCloseButton>
          <DialogTitle className="sr-only">照片预览</DialogTitle>
          <DialogDescription className="sr-only">双指缩放查看检查照片</DialogDescription>
          {viewer ? <img src={viewer} alt="检查照片" className="max-h-[80dvh] w-full rounded-lg object-contain" /> : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmCheckupId !== null}
        onOpenChange={(open) => { if (!open) setConfirmCheckupId(null); }}
        title="删除这条检查记录？"
        description="记录下的照片会一并隐藏，删除后无法恢复。"
        confirmText="删除"
        destructive
        onConfirm={removeCheckup}
      />
      <ConfirmDialog
        open={confirmPhotoId !== null}
        onOpenChange={(open) => { if (!open) setConfirmPhotoId(null); }}
        title="删除这张照片？"
        description="删除后无法恢复。"
        confirmText="删除"
        destructive
        onConfirm={removePhoto}
      />
    </div>
  );
}
