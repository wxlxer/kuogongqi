const MAX_EDGE = 1600;
const TARGET_BYTES = 1.4 * 1024 * 1024;
const HARD_LIMIT = 5 * 1024 * 1024;
const QUALITIES = [0.85, 0.7, 0.55];
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

// 手机原图常在 4-8MB，先按长边 1600px 压到 JPEG 再上传：
// 既避免 6MB 请求上限，也让照片体积远低于 5MB 校验阈值。
export async function preparePhoto(file: File): Promise<File> {
  if (!ALLOWED.includes(file.type)) throw new Error("invalid_upload");
  if (file.size <= TARGET_BYTES) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (file.size <= HARD_LIMIT) return file;
    throw new Error("invalid_upload");
  }

  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);

    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) continue;
      if (blob.size <= TARGET_BYTES || quality === QUALITIES[QUALITIES.length - 1]) {
        if (blob.size > HARD_LIMIT) throw new Error("invalid_upload");
        return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("upload_failed");
}
