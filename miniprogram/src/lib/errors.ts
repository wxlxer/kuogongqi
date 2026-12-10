export class RequestError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "RequestError";
  }
}

const MESSAGES: Record<string, string> = {
  network_error: "连接不稳定，请检查网络后重试。",
  cloud_not_ready: "未检测到云开发能力。请确认用微信开发者工具打开 miniprogram 目录，并在小程序后台开通云开发。",
  cloud_env_missing: "云开发环境未就绪。请检查是否已创建云环境，以及在 src/config.ts 里填写环境 ID。",
  cloud_function_missing: "云函数 api 尚未部署。请在开发者工具中右键 cloudfunctions/api，选择“上传并部署：云端安装依赖”。",
  cloud_function_outdated: "云端代码还是旧版本，头像未保存。请在开发者工具中右键 cloudfunctions/api，重新“上传并部署：云端安装依赖”后重试。",
  invalid_response: "服务返回了无法识别的结果，请重试。",
  login_required: "云端身份尚未就绪，请稍后重试。",
  invalid_name: "请填写 1-20 个字的名字。",
  invalid_note: "备注最多 200 字。",
  invalid_date: "请选择有效的日期。",
  invalid_time: "请选择有效的调整时间。",
  invalid_notches: "格数需为 1-20 之间的整数。",
  invalid_jaw: "扩弓方向不正确。",
  not_found: "记录不存在，或已被删除。",
  forbidden: "没有权限操作这条记录。",
  invalid_invite: "邀请码无效或已失效，请让对方重新生成。",
  invite_owner: "这是你自己创建的档案，无需重复加入。",
  already_member: "你已经关注了这个孩子。",
  child_limit: "最多创建 6 个孩子档案。",
  photo_limit: "每次检查最多 12 张照片。",
  invalid_upload: "仅支持 5MB 以内的 JPG / PNG / WebP 图片。",
  upload_failed: "照片上传失败，请重试。",
  subscribe_unavailable: "当前微信版本不支持订阅消息，请升级微信后重试。",
  subscribe_cancelled: "未开启提醒。",
  subscribe_failed: "开启提醒失败，请稍后重试。",
  qrcode_unavailable: "小程序码生成失败，请确认已发布或稍后再试。",
  collection_missing: "云数据库集合尚未创建，请在云开发控制台初始化。",
  database_unavailable: "数据服务暂时不可用，请稍后重试。",
};

export function messageFor(error: unknown): string {
  const code = error instanceof RequestError ? error.code : "";
  return MESSAGES[code] ?? "操作未完成，请稍后重试。";
}
