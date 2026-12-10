import { useState } from "react";
import { Button, Image, Picker, Text, Textarea, View } from "@tarojs/components";
import Taro, { useLoad } from "@tarojs/taro";

import { api, chooseAndUploadPhotos } from "@/lib/api";
import { formatMonthDay, formatWeekday, today, ymd } from "@/lib/dates";
import { messageFor } from "@/lib/errors";
import { newId } from "@/lib/id";
import { requireActiveChild } from "@/lib/session";
import type { Checkup, Photo } from "@/lib/types";

import "./checkup.scss";

declare const wx: any;

const MAX_PHOTOS = 12;

export default function CheckupPage() {
  const [childId, setChildId] = useState("");
  const [checkup, setCheckup] = useState<Checkup | null>(null);
  const [takenOn, setTakenOn] = useState(ymd(today()));
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  useLoad(async (params) => {
    try {
      const active = await requireActiveChild();
      if (!active) return;
      const id = params.childId || active.child.id;
      setChildId(id);
      if (params.id) {
        const records = await api.records(id);
        const found = records.checkups.find((item) => item.id === params.id) ?? null;
        if (!found) {
          Taro.showToast({ title: "记录不存在或已删除", icon: "none" });
        } else {
          setCheckup(found);
          setTakenOn(found.takenOn);
          setNote(found.note ?? "");
          Taro.setNavigationBarTitle({ title: "检查详情" });
        }
      } else {
        Taro.setNavigationBarTitle({ title: "新建检查" });
      }
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setLoading(false);
    }
  });

  const reload = async (id: string) => {
    const records = await api.records(childId);
    const found = records.checkups.find((item) => item.id === id) ?? null;
    if (found) {
      setCheckup(found);
      setNote(found.note ?? "");
    }
  };

  const create = async () => {
    if (!childId) return;
    setBusy(true);
    try {
      const result = await api.createCheckup({
        id: newId(),
        childId,
        takenOn,
        note: note.trim() || null,
      });
      setCheckup(result.checkup);
      Taro.setNavigationBarTitle({ title: "检查详情" });
      Taro.showToast({ title: "已创建", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  const saveMeta = async () => {
    if (!checkup) return;
    setBusy(true);
    try {
      await api.updateCheckup(checkup.id, { takenOn, note: note.trim() || null });
      await reload(checkup.id);
      Taro.showToast({ title: "已保存", icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      setBusy(false);
    }
  };

  const addPhotos = async () => {
    if (!checkup) return;
    const remain = MAX_PHOTOS - checkup.photos.length;
    if (remain <= 0) {
      Taro.showToast({ title: `每次检查最多 ${MAX_PHOTOS} 张照片`, icon: "none" });
      return;
    }
    setAdding(true);
    Taro.showLoading({ title: "上传中…", mask: true });
    try {
      const count = await chooseAndUploadPhotos(checkup.id, remain);
      await reload(checkup.id);
      if (count > 0) Taro.showToast({ title: `已上传 ${count} 张`, icon: "success" });
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    } finally {
      Taro.hideLoading();
      setAdding(false);
    }
  };

  const preview = async (photo: Photo) => {
    try {
      const result = await wx.cloud.getTempFileURL({
        fileList: checkup ? checkup.photos.map((item) => item.fileID) : [photo.fileID],
      });
      const urls: string[] = (result.fileList ?? []).map((item: any) => item.tempFileURL).filter(Boolean);
      if (urls.length === 0) return;
      const index = checkup ? checkup.photos.findIndex((item) => item.id === photo.id) : 0;
      wx.previewImage({ current: urls[index] ?? urls[0], urls });
    } catch {
      // 预览失败不打断使用
    }
  };

  const removePhoto = async (photo: Photo) => {
    const confirm = await Taro.showModal({ title: "删除这张照片？", confirmText: "删除", confirmColor: "#b23a32" });
    if (!confirm.confirm) return;
    try {
      await api.voidPhoto(photo.id);
      setCheckup((value) => (value ? { ...value, photos: value.photos.filter((item) => item.id !== photo.id) } : value));
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    }
  };

  const removeCheckup = async () => {
    if (!checkup) return;
    const confirm = await Taro.showModal({
      title: "删除这次检查？",
      content: "检查下的照片会一起删除，无法恢复。",
      confirmText: "删除",
      confirmColor: "#b23a32",
    });
    if (!confirm.confirm) return;
    try {
      await api.voidCheckup(checkup.id);
      Taro.navigateBack();
    } catch (err) {
      Taro.showToast({ title: messageFor(err), icon: "none" });
    }
  };

  if (loading) {
    return (
      <View className="page">
        <View className="empty">正在读取…</View>
      </View>
    );
  }

  const isNew = !checkup;

  return (
    <View className="page">
      <View className="card">
        <View className="field">
          <Text className="field-label">检查日期</Text>
          <Picker mode="date" value={takenOn} end={ymd(today())} onChange={(event) => setTakenOn(String(event.detail.value))}>
            <View className="picker-value">
              <Text className="tnum">
                {formatMonthDay(new Date(takenOn))} {formatWeekday(new Date(takenOn))}
              </Text>
              <Text className="link">选择</Text>
            </View>
          </Picker>
        </View>
        <View className="field">
          <Text className="field-label">这次检查的备注（可选）</Text>
          <Textarea
            className="textarea"
            value={note}
            onInput={(event) => setNote(event.detail.value)}
            placeholder="比如：医生建议继续按 3 天一格"
            maxlength={200}
          />
        </View>

        {isNew ? (
          <Button className="btn btn-primary" disabled={busy} onClick={create}>
            {busy ? "正在创建…" : "创建这次检查"}
          </Button>
        ) : (
          <Button className="btn btn-ghost" disabled={busy} onClick={saveMeta}>
            {busy ? "正在保存…" : "保存日期和备注"}
          </Button>
        )}
      </View>

      {!isNew && checkup ? (
        <View className="card">
          <View className="photo-head">
            <Text className="section-title">牙齿照片</Text>
            <Text className="muted photo-count">
              {checkup.photos.length} / {MAX_PHOTOS}
            </Text>
          </View>
          <View className="photo-grid">
            {checkup.photos.map((photo) => (
              <View key={photo.id} className="photo-cell">
                <Image
                  className="photo-img"
                  src={photo.fileID}
                  mode="aspectFill"
                  onClick={() => preview(photo)}
                />
                <View className="photo-delete" onClick={() => removePhoto(photo)}>
                  ×
                </View>
              </View>
            ))}
            {checkup.photos.length < MAX_PHOTOS ? (
              <View className={`photo-cell photo-add ${adding ? "photo-add-busy" : ""}`} onClick={addPhotos}>
                <Text className="photo-add-plus">＋</Text>
                <Text className="photo-add-text">{adding ? "上传中" : "添加照片"}</Text>
              </View>
            ) : null}
          </View>
          <Text className="photo-hint">照片保存在微信云存储，仅共同关注这个孩子的家人可见。</Text>
        </View>
      ) : null}

      {!isNew ? (
        <Button className="btn btn-danger" onClick={removeCheckup}>
          删除这次检查
        </Button>
      ) : null}
    </View>
  );
}
