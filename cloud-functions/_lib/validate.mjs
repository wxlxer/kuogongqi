// 输入规范化与有界校验。只做纯函数，不触碰数据库。
import { AppError } from './http.mjs';

export const USERNAME_MIN_CHARS = 3;
export const USERNAME_MAX_CHARS = 24;
export const PASSWORD_MIN_CHARS = 8;
export const PASSWORD_MAX_BYTES = 256;
export const NAME_MAX_CHARS = 20;
export const NOTE_MAX_CHARS = 200;
export const NOTCHES_MAX = 20;

export function canonicalUsername(raw) {
  if (typeof raw !== 'string') throw new AppError('invalid_username', 400);
  const canonical = raw.trim().toLowerCase();
  if (canonical.length < USERNAME_MIN_CHARS || canonical.length > USERNAME_MAX_CHARS) {
    throw new AppError('invalid_username', 400);
  }
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(canonical)) throw new AppError('invalid_username', 400);
  return canonical;
}

// 密码只做有界校验，绝不记录、绝不回显。长度按码点计，上限按 UTF-8 字节计。
export function validatePassword(raw) {
  if (typeof raw !== 'string') throw new AppError('invalid_password', 400);
  if ([...raw].length < PASSWORD_MIN_CHARS) throw new AppError('invalid_password', 400);
  if (new TextEncoder().encode(raw).length > PASSWORD_MAX_BYTES) throw new AppError('invalid_password', 400);
  return raw;
}

// 昵称 / 孩子姓名：可含中文，去除首尾空白后 1-20 个字。
export function validateName(raw, code = 'invalid_name') {
  if (typeof raw !== 'string') throw new AppError(code, 400);
  const name = raw.trim();
  if (!name || [...name].length > NAME_MAX_CHARS) throw new AppError(code, 400);
  return name;
}

export function validateNote(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') throw new AppError('invalid_note', 400);
  const note = raw.trim();
  if (!note) return null;
  if ([...note].length > NOTE_MAX_CHARS) throw new AppError('invalid_note', 400);
  return note;
}

export function isUuid(value) {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

// 日历日期 YYYY-MM-DD，必须是真实存在的日期。
export function validateCalendarDate(raw, code = 'invalid_date') {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new AppError(code, 400);
  const [y, m, d] = raw.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw new AppError(code, 400);
  }
  return raw;
}

// 时间戳 → ISO 字符串，限制在合理区间内。
export function validateTimestamp(raw) {
  if (typeof raw !== 'string') throw new AppError('invalid_time', 400);
  const ms = Date.parse(raw);
  const min = Date.UTC(2000, 0, 1);
  const max = Date.now() + 24 * 60 * 60 * 1000;
  if (!Number.isFinite(ms) || ms < min || ms > max) throw new AppError('invalid_time', 400);
  return new Date(ms).toISOString();
}

// 下次就医计划时间：落在未来，最长 5 年。
export function validatePlanTime(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') throw new AppError('invalid_time', 400);
  const ms = Date.parse(raw);
  const min = Date.UTC(2000, 0, 1);
  const max = Date.now() + 5 * 365 * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(ms) || ms < min || ms > max) throw new AppError('invalid_time', 400);
  return new Date(ms).toISOString();
}

export function validateNotches(raw) {
  if (!Number.isInteger(raw) || raw < 1 || raw > NOTCHES_MAX) throw new AppError('invalid_notches', 400);
  return raw;
}

export function validateJaw(raw) {
  if (raw !== 'upper' && raw !== 'lower') throw new AppError('invalid_jaw', 400);
  return raw;
}
