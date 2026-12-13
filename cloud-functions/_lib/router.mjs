// 应用路由：注册 / 登录 / 退出、孩子档案、扩弓调整、检查记录与照片。
// 应用身份一律来自本应用自己的会话校验（数据库中的会话摘要），
// 绝不使用 ctx.user、平台身份或浏览器提交的 owner_id。
import { AppError, applicationPath, errorJson, json, readJson, requireTrustedOrigin, rows } from './http.mjs';
import {
  canonicalUsername, isUuid, validateCalendarDate, validateJaw, validateName,
  validateNote, validateNotches, validatePassword, validatePlanTime, validateTimestamp,
} from './validate.mjs';
import { hashPassword, verifyPassword, verifyPasswordAgainstDummy } from './passwords.mjs';
import { SESSION_TTL_MS, clearSessionCookie, createSession, revokeSession, sessionCookie, validateSession } from './sessions.mjs';
import { consume } from './limiter.mjs';
import { verifyUploadedObject } from './storage-validation.mjs';
import { maskUid, sendWxpusher } from './wxpusher.mjs';
import { runDailyReminders } from './reminders.mjs';

const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTOS_PER_CHECKUP_MAX = 12;
const ADJUSTMENT_LIMIT = 300;
const CHECKUP_LIMIT = 60;
const PHOTO_LIMIT = 600;
const WXPUSHER_UID_RE = /^UID_[A-Za-z0-9]{1,64}$/;

const CHILD_COLUMNS = 'id,owner_id,name,upper_started_on,lower_started_on,next_visit_at,interval_days,upper_step,lower_step,created_at';
const ADJUSTMENT_COLUMNS = 'id,child_id,jaw,occurred_at,notches,note,created_at';
const CHECKUP_COLUMNS = 'id,child_id,taken_on,note,created_at';
const PHOTO_COLUMNS = 'id,checkup_id,status,content_type,byte_size,created_at';

class SessionRequired extends Error {
  constructor(state) {
    super('login_required');
    this.state = state;
  }
}

const retryAfter = (result) => ({ 'retry-after': String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))) });

function unauthorized(state, request) {
  return state === 'invalid'
    ? errorJson('login_required', 401, { 'set-cookie': clearSessionCookie(request) })
    : errorJson('login_required', 401);
}

const childOut = (row) => ({
  id: row.id,
  name: row.name,
  upperStartedOn: row.upper_started_on ?? null,
  lowerStartedOn: row.lower_started_on ?? null,
  nextVisitAt: row.next_visit_at ?? null,
  intervalDays: row.interval_days,
  upperStep: row.upper_step,
  lowerStep: row.lower_step,
  createdAt: row.created_at,
});

const adjustmentOut = (row) => ({
  id: row.id,
  childId: row.child_id,
  jaw: row.jaw,
  occurredAt: row.occurred_at,
  notches: row.notches,
  note: row.note ?? null,
  createdAt: row.created_at,
});

const checkupOut = (row) => ({
  id: row.id,
  childId: row.child_id,
  takenOn: row.taken_on,
  note: row.note ?? null,
  createdAt: row.created_at,
  photos: [],
});

const photoOut = (row) => ({
  id: row.id,
  status: row.status,
  contentType: row.content_type ?? null,
  byteSize: row.byte_size ?? null,
  createdAt: row.created_at,
});

async function requireSession(db, request) {
  const result = await validateSession(db, request);
  if (result.state !== 'valid') throw new SessionRequired(result.state);
  return result.session;
}

async function loadUser(db, userId) {
  const found = rows(await db.from('users').select('id,username,display_name').eq('id', userId).limit(1));
  if (found.length !== 1 || typeof found[0]?.username !== 'string') throw new SessionRequired('invalid');
  return { id: found[0].id, username: found[0].username, displayName: found[0].display_name };
}

// 孩子的访问权：创建者（owner）或被邀请关注的家庭成员（child_members）。
async function fetchChild(db, userId, childId) {
  if (!isUuid(childId)) throw new AppError('not_found', 404);
  const owned = rows(await db.from('children').select(CHILD_COLUMNS)
    .eq('id', childId).eq('owner_id', userId).limit(1));
  if (owned.length === 1) return owned[0];
  const membership = rows(await db.from('child_members').select('id')
    .eq('child_id', childId).eq('user_id', userId).limit(1));
  if (membership.length !== 1) throw new AppError('not_found', 404);
  const found = rows(await db.from('children').select(CHILD_COLUMNS).eq('id', childId).limit(1));
  if (found.length !== 1) throw new AppError('not_found', 404);
  return found[0];
}

async function fetchCheckup(db, userId, checkupId) {
  if (!isUuid(checkupId)) throw new AppError('not_found', 404);
  const found = rows(await db.from('checkups')
    .select('id,child_id,taken_on,note,voided').eq('id', checkupId).limit(1));
  if (found.length !== 1 || found[0].voided !== 0) throw new AppError('not_found', 404);
  await fetchChild(db, userId, found[0].child_id);
  return found[0];
}

async function fetchPhoto(db, userId, photoId) {
  if (!isUuid(photoId)) throw new AppError('not_found', 404);
  const found = rows(await db.from('photos')
    .select('id,checkup_id,child_id,object_path,content_type,byte_size,status,voided')
    .eq('id', photoId).limit(1));
  if (found.length !== 1 || found[0].voided !== 0) throw new AppError('not_found', 404);
  await fetchChild(db, userId, found[0].child_id);
  return found[0];
}

function newInviteToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// 成员行 id 由 child+user 派生，重复接受邀请时天然幂等。
async function membershipId(childId, userId) {
  const chars = (await sha256Hex(`member:${childId}:${userId}`)).slice(0, 32).split('');
  chars[12] = '4';
  chars[16] = ((parseInt(chars[16], 16) & 0x3) | 0x8).toString(16);
  const hex = chars.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function boundedPassword(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || new TextEncoder().encode(raw).length > 256) {
    throw new AppError('invalid_input', 400);
  }
  return raw;
}

async function register(db, request) {
  const body = await readJson(request);
  const username = canonicalUsername(body?.username);
  const password = validatePassword(body?.password);
  const displayName = validateName(body?.displayName);
  const limit = await consume(db, 'register', username);
  if (!limit.allowed) return errorJson('rate_limited', 429, retryAfter(limit));

  const existing = rows(await db.from('users').select('id').eq('username', username).limit(1));
  if (existing.length > 0) return errorJson('username_taken', 409);

  const derived = await hashPassword(password);
  const id = crypto.randomUUID();
  const created = rows(await db.from('users').insertIfAbsent({
    id,
    username,
    display_name: displayName,
    password_salt: derived.salt,
    password_hash: derived.hash,
    password_iterations: derived.iterations,
    created_at: new Date().toISOString(),
  }, { onConflict: 'username' }).select('id,username,display_name'));

  if (created.length !== 1) {
    const winner = rows(await db.from('users').select('id').eq('username', username).limit(1));
    if (winner.length === 1) return errorJson('username_taken', 409);
    return errorJson('registration_unconfirmed', 503);
  }

  const { token } = await createSession(db, id);
  return json(
    { user: { id, username, displayName } },
    201,
    { 'set-cookie': sessionCookie(request, token, SESSION_TTL_SECONDS) },
  );
}

async function login(db, request) {
  const body = await readJson(request);
  const username = canonicalUsername(body?.username);
  const limit = await consume(db, 'login', username);
  if (!limit.allowed) return errorJson('rate_limited', 429, retryAfter(limit));

  const password = boundedPassword(body?.password);
  const found = rows(await db.from('users')
    .select('id,username,display_name,password_salt,password_hash,password_iterations').eq('username', username).limit(1));

  if (found.length !== 1) {
    await verifyPasswordAgainstDummy(password);
    return errorJson('invalid_credentials', 401);
  }

  const user = found[0];
  const ok = await verifyPassword(password, {
    salt: user.password_salt, hash: user.password_hash, iterations: user.password_iterations,
  });
  if (!ok) return errorJson('invalid_credentials', 401);

  const { token } = await createSession(db, user.id);
  return json(
    { user: { id: user.id, username: user.username, displayName: user.display_name } },
    200,
    { 'set-cookie': sessionCookie(request, token, SESSION_TTL_SECONDS) },
  );
}

async function logout(db, request) {
  const result = await validateSession(db, request);
  if (result.state === 'valid' && result.session) {
    try {
      await revokeSession(db, result.session.digest);
    } catch {
      return errorJson('logout_unconfirmed', 503);
    }
  }
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie(request) });
}

async function bootstrap(db, request) {
  const session = await requireSession(db, request);
  const user = await loadUser(db, session.userId);
  const owned = rows(await db.from('children').select(CHILD_COLUMNS)
    .eq('owner_id', session.userId).order('created_at', { ascending: true }).limit(20));

  const links = rows(await db.from('child_members').select('child_id')
    .eq('user_id', session.userId).limit(50));
  const followed = [];
  for (const link of links) {
    const found = rows(await db.from('children').select(CHILD_COLUMNS).eq('id', link.child_id).limit(1));
    if (found.length === 1) followed.push(found[0]);
  }

  const merged = new Map();
  for (const child of [...owned, ...followed]) merged.set(child.id, child);
  const children = [...merged.values()]
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  return json({ user, children: children.map(childOut) });
}

async function createChild(db, request) {
  const session = await requireSession(db, request);
  const body = await readJson(request);
  const name = validateName(body?.name);
  const id = crypto.randomUUID();
  const created = rows(await db.from('children').insertIfAbsent({
    id,
    owner_id: session.userId,
    name,
    upper_started_on: null,
    lower_started_on: null,
    next_visit_at: null,
    interval_days: 3,
    upper_step: 1,
    lower_step: 2,
    created_at: new Date().toISOString(),
  }, { onConflict: 'id' }).select(CHILD_COLUMNS));
  if (created.length !== 1) return errorJson('write_conflict', 409);
  return json(childOut(created[0]), 201);
}

async function updateChild(db, request, childId) {
  const session = await requireSession(db, request);
  const child = await fetchChild(db, session.userId, childId);
  const body = await readJson(request);
  const update = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) update.name = validateName(body.name);
  if (Object.prototype.hasOwnProperty.call(body, 'upperStartedOn')) {
    update.upper_started_on = body.upperStartedOn == null ? null : validateCalendarDate(body.upperStartedOn);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'lowerStartedOn')) {
    update.lower_started_on = body.lowerStartedOn == null ? null : validateCalendarDate(body.lowerStartedOn);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'nextVisitAt')) {
    update.next_visit_at = validatePlanTime(body.nextVisitAt);
  }
  if (Object.keys(update).length === 0) throw new AppError('invalid_input', 400);
  const updated = rows(await db.from('children').update(update)
    .eq('id', child.id).select(CHILD_COLUMNS));
  if (updated.length !== 1) throw new AppError('not_found', 404);
  return json(childOut(updated[0]));
}

async function childRecords(db, request, childId) {
  const session = await requireSession(db, request);
  const child = await fetchChild(db, session.userId, childId);

  const adjustments = rows(await db.from('adjustments').select(ADJUSTMENT_COLUMNS)
    .eq('child_id', child.id).eq('voided', 0)
    .order('occurred_at', { ascending: false }).limit(ADJUSTMENT_LIMIT));

  const checkups = rows(await db.from('checkups').select(CHECKUP_COLUMNS)
    .eq('child_id', child.id).eq('voided', 0)
    .order('taken_on', { ascending: false }).limit(CHECKUP_LIMIT));

  const photos = rows(await db.from('photos').select(PHOTO_COLUMNS)
    .eq('child_id', child.id).eq('voided', 0)
    .order('created_at', { ascending: true }).limit(PHOTO_LIMIT));

  const byCheckup = new Map();
  for (const photo of photos) {
    const list = byCheckup.get(photo.checkup_id) ?? [];
    list.push(photoOut(photo));
    byCheckup.set(photo.checkup_id, list);
  }

  return json({
    child: childOut(child),
    adjustments: adjustments.map(adjustmentOut),
    checkups: checkups.map((row) => ({ ...checkupOut(row), photos: byCheckup.get(row.id) ?? [] })),
  });
}

async function createAdjustment(db, request) {
  const session = await requireSession(db, request);
  const body = await readJson(request);
  if (!isUuid(body?.id)) throw new AppError('invalid_input', 400);
  const child = await fetchChild(db, session.userId, body?.childId);
  const jaw = validateJaw(body?.jaw);
  const occurredAt = validateTimestamp(body?.occurredAt);
  const notches = validateNotches(body?.notches);
  const note = validateNote(body?.note);

  const created = rows(await db.from('adjustments').insertIfAbsent({
    id: body.id,
    owner_id: session.userId,
    child_id: child.id,
    jaw,
    occurred_at: occurredAt,
    notches,
    note,
    voided: 0,
    created_at: new Date().toISOString(),
  }, { onConflict: 'id' }).select(ADJUSTMENT_COLUMNS));

  if (created.length === 1) return json(adjustmentOut(created[0]), 201);

  const existing = rows(await db.from('adjustments').select(ADJUSTMENT_COLUMNS)
    .eq('id', body.id).limit(1));
  if (existing.length !== 1) return errorJson('write_unconfirmed', 503);
  if (existing[0].child_id !== child.id || existing[0].jaw !== jaw) return errorJson('idempotency_conflict', 409);
  return json(adjustmentOut(existing[0]));
}

async function fetchAdjustment(db, userId, adjustmentId) {
  if (!isUuid(adjustmentId)) throw new AppError('not_found', 404);
  const found = rows(await db.from('adjustments')
    .select('id,child_id,voided').eq('id', adjustmentId).limit(1));
  if (found.length !== 1 || found[0].voided !== 0) throw new AppError('not_found', 404);
  await fetchChild(db, userId, found[0].child_id);
  return found[0];
}

async function updateAdjustment(db, request, adjustmentId) {
  const session = await requireSession(db, request);
  const adjustment = await fetchAdjustment(db, session.userId, adjustmentId);
  const body = await readJson(request);
  const update = {};
  if (Object.prototype.hasOwnProperty.call(body, 'occurredAt')) update.occurred_at = validateTimestamp(body.occurredAt);
  if (Object.prototype.hasOwnProperty.call(body, 'notches')) update.notches = validateNotches(body.notches);
  if (Object.prototype.hasOwnProperty.call(body, 'note')) update.note = validateNote(body.note);
  if (Object.keys(update).length === 0) throw new AppError('invalid_input', 400);
  const updated = rows(await db.from('adjustments').update(update)
    .eq('id', adjustment.id).eq('voided', 0).select(ADJUSTMENT_COLUMNS));
  if (updated.length !== 1) throw new AppError('not_found', 404);
  return json(adjustmentOut(updated[0]));
}

async function voidAdjustment(db, request, adjustmentId) {
  const session = await requireSession(db, request);
  const adjustment = await fetchAdjustment(db, session.userId, adjustmentId);
  const voided = rows(await db.from('adjustments').update({ voided: 1 })
    .eq('id', adjustment.id).eq('voided', 0).select('id'));
  if (voided.length !== 1) throw new AppError('not_found', 404);
  return json({ ok: true });
}

async function createCheckup(db, request) {
  const session = await requireSession(db, request);
  const body = await readJson(request);
  if (!isUuid(body?.id)) throw new AppError('invalid_input', 400);
  const child = await fetchChild(db, session.userId, body?.childId);
  const takenOn = validateCalendarDate(body?.takenOn);
  const note = validateNote(body?.note);

  const created = rows(await db.from('checkups').insertIfAbsent({
    id: body.id,
    owner_id: session.userId,
    child_id: child.id,
    taken_on: takenOn,
    note,
    voided: 0,
    created_at: new Date().toISOString(),
  }, { onConflict: 'id' }).select(CHECKUP_COLUMNS));

  if (created.length === 1) return json(checkupOut(created[0]), 201);

  const existing = rows(await db.from('checkups').select(CHECKUP_COLUMNS)
    .eq('id', body.id).limit(1));
  if (existing.length !== 1) return errorJson('write_unconfirmed', 503);
  if (existing[0].child_id !== child.id) return errorJson('idempotency_conflict', 409);
  return json(checkupOut(existing[0]));
}

async function updateCheckup(db, request, checkupId) {
  const session = await requireSession(db, request);
  const checkup = await fetchCheckup(db, session.userId, checkupId);
  const body = await readJson(request);
  const update = {};
  if (Object.prototype.hasOwnProperty.call(body, 'takenOn')) update.taken_on = validateCalendarDate(body.takenOn);
  if (Object.prototype.hasOwnProperty.call(body, 'note')) update.note = validateNote(body.note);
  if (Object.keys(update).length === 0) throw new AppError('invalid_input', 400);
  const updated = rows(await db.from('checkups').update(update)
    .eq('id', checkup.id).select(CHECKUP_COLUMNS));
  if (updated.length !== 1) throw new AppError('not_found', 404);
  return json(checkupOut(updated[0]));
}

async function voidCheckup(db, request, checkupId) {
  const session = await requireSession(db, request);
  const checkup = await fetchCheckup(db, session.userId, checkupId);
  const voided = rows(await db.from('checkups').update({ voided: 1 })
    .eq('id', checkup.id).eq('voided', 0).select('id'));
  if (voided.length !== 1) throw new AppError('not_found', 404);
  // 照片记录一并标记为作废；存储对象由后续清理策略处理（不在请求内删除）。
  await db.from('photos').update({ voided: 1 })
    .eq('checkup_id', checkup.id).eq('voided', 0).select('id');
  return json({ ok: true });
}

async function initPhoto(db, storage, request, checkupId) {
  const session = await requireSession(db, request);
  const checkup = await fetchCheckup(db, session.userId, checkupId);
  const body = await readJson(request);
  if (!isUuid(body?.id)) throw new AppError('invalid_input', 400);
  const contentType = typeof body?.contentType === 'string' ? body.contentType.toLowerCase() : '';
  if (!PHOTO_TYPES.includes(contentType)) throw new AppError('invalid_upload', 422);
  if (!Number.isSafeInteger(body?.size) || body.size < 1 || body.size > MAX_PHOTO_BYTES) {
    throw new AppError('invalid_upload', 422);
  }

  const count = rows(await db.from('photos').select('id')
    .eq('checkup_id', checkup.id).eq('voided', 0).limit(PHOTOS_PER_CHECKUP_MAX + 1));
  if (count.length >= PHOTOS_PER_CHECKUP_MAX) throw new AppError('photo_limit', 409);

  const objectPath = `photos/${body.id}`;
  const created = rows(await db.from('photos').insertIfAbsent({
    id: body.id,
    owner_id: session.userId,
    child_id: checkup.child_id,
    checkup_id: checkup.id,
    object_path: objectPath,
    content_type: contentType,
    byte_size: body.size,
    status: 'pending',
    voided: 0,
    created_at: new Date().toISOString(),
  }, { onConflict: 'id' }).select(PHOTO_COLUMNS));

  let photo;
  if (created.length === 1) {
    photo = created[0];
  } else {
    // 同一张照片的重试：只有归属与目标检查一致时才复用原上传意图。
    const existing = rows(await db.from('photos').select(PHOTO_COLUMNS)
      .eq('id', body.id).limit(1));
    if (existing.length !== 1 || existing[0].checkup_id !== checkup.id) {
      throw new AppError('idempotency_conflict', 409);
    }
    photo = existing[0];
    if (photo.status === 'ready') return json({ photoId: photo.id, status: 'ready' });
  }

  const signed = await storage.createSignedUploadUrl(objectPath, { upsert: false, contentType });
  return json({ photoId: photo.id, status: 'pending', signedUrl: signed.signedUrl }, 201);
}

async function photoUploadUrl(db, storage, request, photoId) {
  const session = await requireSession(db, request);
  const photo = await fetchPhoto(db, session.userId, photoId);
  await fetchCheckup(db, session.userId, photo.checkup_id);
  if (photo.status !== 'pending') throw new AppError('upload_already_ready', 409);
  const signed = await storage.createSignedUploadUrl(photo.object_path, { upsert: false, contentType: photo.content_type });
  return json({ photoId: photo.id, signedUrl: signed.signedUrl });
}

async function completePhoto(db, storage, request, photoId) {
  const session = await requireSession(db, request);
  const photo = await fetchPhoto(db, session.userId, photoId);
  if (photo.status === 'ready') return json({ id: photo.id, status: 'ready' });

  let file;
  try {
    file = await storage.download(photo.object_path);
  } catch (error) {
    if (error?.code === 'storage_object_not_found') throw new AppError('upload_pending', 409);
    throw new AppError('storage_unavailable', 503);
  }
  try {
    await verifyUploadedObject(file, {
      maxBytes: MAX_PHOTO_BYTES,
      expectedBytes: photo.byte_size,
      allowedContentTypes: PHOTO_TYPES,
    });
  } catch (error) {
    const reason = typeof error?.message === 'string' ? error.message : '';
    if (reason === 'upload_validation_timeout') throw new AppError('storage_unavailable', 503);
    throw new AppError('invalid_upload', 422);
  }

  const updated = rows(await db.from('photos').update({ status: 'ready' })
    .eq('id', photo.id).eq('status', 'pending').select(PHOTO_COLUMNS));
  if (updated.length === 1) return json({ id: photo.id, status: 'ready' });
  const current = await fetchPhoto(db, session.userId, photo.id);
  if (current.status === 'ready') return json({ id: current.id, status: 'ready' });
  throw new AppError('write_conflict', 409);
}

async function signPhoto(db, storage, request, photoId) {
  const session = await requireSession(db, request);
  const photo = await fetchPhoto(db, session.userId, photoId);
  await fetchCheckup(db, session.userId, photo.checkup_id);
  if (photo.status !== 'ready') throw new AppError('upload_pending', 409);
  const signed = await storage.createSignedUrl(photo.object_path, 300);
  return json({ id: photo.id, signedUrl: signed.signedUrl });
}

async function voidPhoto(db, storage, request, photoId) {
  const session = await requireSession(db, request);
  const photo = await fetchPhoto(db, session.userId, photoId);
  const voided = rows(await db.from('photos').update({ voided: 1 })
    .eq('id', photo.id).eq('voided', 0).select('id'));
  if (voided.length !== 1) throw new AppError('not_found', 404);
  try { await storage.remove([photo.object_path]); } catch { /* 记录已作废；残留对象由清理策略处理 */ }
  return json({ ok: true });
}

const inviteOut = (row) => ({ code: row.invite_token, createdAt: row.created_at });

async function childInvite(db, request, childId) {
  const session = await requireSession(db, request);
  await fetchChild(db, session.userId, childId);
  const found = rows(await db.from('child_invites')
    .select('invite_token,created_at').eq('child_id', childId).limit(1));
  return json({ invite: found.length === 1 ? inviteOut(found[0]) : null });
}

async function issueChildInvite(db, request, childId) {
  const session = await requireSession(db, request);
  const child = await fetchChild(db, session.userId, childId);
  const body = await readJson(request);
  const rotate = body?.rotate === true;

  const existing = rows(await db.from('child_invites')
    .select('invite_token,created_at').eq('child_id', child.id).limit(1));
  if (existing.length === 1 && !rotate) return json({ invite: inviteOut(existing[0]) });

  const token = newInviteToken();
  const createdAt = new Date().toISOString();
  if (existing.length === 1) {
    await db.from('child_invites')
      .update({ invite_token: token, created_by: session.userId, created_at: createdAt })
      .eq('child_id', child.id).select('child_id');
    return json({ invite: { code: token, createdAt } });
  }

  await db.from('child_invites').insertIfAbsent({
    child_id: child.id,
    invite_token: token,
    created_by: session.userId,
    created_at: createdAt,
  }, { onConflict: 'child_id' }).select('child_id');
  const current = rows(await db.from('child_invites')
    .select('invite_token,created_at').eq('child_id', child.id).limit(1));
  if (current.length !== 1) return errorJson('write_unconfirmed', 503);
  return json({ invite: inviteOut(current[0]) }, 201);
}

async function inviteTarget(db, code) {
  const found = rows(await db.from('child_invites')
    .select('child_id').eq('invite_token', code).limit(1));
  if (found.length !== 1) throw new AppError('invalid_invite', 404);
  const child = rows(await db.from('children').select(CHILD_COLUMNS).eq('id', found[0].child_id).limit(1));
  if (child.length !== 1) throw new AppError('invalid_invite', 404);
  return child[0];
}

async function previewInvite(db, request, code) {
  const session = await requireSession(db, request);
  const child = await inviteTarget(db, code);
  return json({ child: childOut(child), isOwner: child.owner_id === session.userId });
}

async function acceptInvite(db, request, code) {
  const session = await requireSession(db, request);
  const child = await inviteTarget(db, code);
  if (child.owner_id !== session.userId) {
    const id = await membershipId(child.id, session.userId);
    await db.from('child_members').insertIfAbsent({
      id,
      child_id: child.id,
      user_id: session.userId,
      role: 'member',
      created_at: new Date().toISOString(),
    }, { onConflict: 'id' }).select('id');
  }
  return json({ child: childOut(child) });
}

// 微信提醒：WxPusher 的 UID 只进库、只回脱敏提示，测试发送当场验证通道。
async function findNotifyTarget(db, userId) {
  return rows(await db.from('notify_targets')
    .select('id,user_id,kind,token,enabled,last_sent_on,last_sent_cycle,last_sent_at,created_at')
    .eq('user_id', userId).eq('kind', 'wxpusher').limit(1));
}

function notifyState(row) {
  const active = Boolean(row) && row.enabled === 1 && typeof row.token === 'string' && row.token.length > 0;
  return { enabled: active, hint: active ? maskUid(row.token) : null };
}

async function notifyStatus(db, request) {
  const session = await requireSession(db, request);
  const found = await findNotifyTarget(db, session.userId);
  return json({ wxpusher: notifyState(found[0]) });
}

const TEST_MESSAGE = {
  title: '扩弓记 · 微信提醒已连接',
  content: '测试消息：微信提醒通道正常。\n\n到期当天会在这里提醒上颌 / 下颌该加几格，以及临近的复诊时间。',
};

async function saveWxpusher(db, request, wxpusherToken) {
  const session = await requireSession(db, request);
  const limit = await consume(db, 'notify', session.userId);
  if (!limit.allowed) return errorJson('rate_limited', 429, retryAfter(limit));
  const body = await readJson(request);
  const raw = body?.uid;
  const found = await findNotifyTarget(db, session.userId);

  if (raw == null || raw === '') {
    if (found.length === 1) {
      await db.from('notify_targets')
        .update({ token: null, enabled: 0, last_sent_on: null, last_sent_cycle: null })
        .eq('id', found[0].id).select('id');
    }
    return json({ wxpusher: { enabled: false, hint: null }, test: null });
  }

  if (typeof raw !== 'string') throw new AppError('invalid_uid', 400);
  const uid = raw.trim();
  if (!WXPUSHER_UID_RE.test(uid)) throw new AppError('invalid_uid', 400);

  if (found.length === 1) {
    const updated = rows(await db.from('notify_targets').update({ token: uid, enabled: 1 })
      .eq('id', found[0].id).select('id'));
    if (updated.length !== 1) throw new AppError('write_conflict', 409);
  } else {
    const created = rows(await db.from('notify_targets').insertIfAbsent({
      id: crypto.randomUUID(),
      user_id: session.userId,
      kind: 'wxpusher',
      token: uid,
      enabled: 1,
      last_sent_on: null,
      last_sent_cycle: null,
      last_sent_at: null,
      created_at: new Date().toISOString(),
    }, { onConflict: 'id' }).select('id'));
    if (created.length !== 1) throw new AppError('write_conflict', 409);
  }

  let test = { ok: true };
  try {
    await sendWxpusher(wxpusherToken, uid, TEST_MESSAGE);
  } catch (error) {
    test = { ok: false, error: typeof error?.code === 'string' ? error.code : 'notify_failed' };
  }
  return json({ wxpusher: { enabled: true, hint: maskUid(uid) }, test });
}

async function testWxpusher(db, request, wxpusherToken) {
  const session = await requireSession(db, request);
  const limit = await consume(db, 'notify_test', session.userId);
  if (!limit.allowed) return errorJson('rate_limited', 429, retryAfter(limit));
  const found = await findNotifyTarget(db, session.userId);
  if (!notifyState(found[0]).enabled) throw new AppError('notify_not_configured', 404);
  try {
    await sendWxpusher(wxpusherToken, found[0].token, TEST_MESSAGE);
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'notify_failed';
    return errorJson(code, code === 'notify_unavailable' ? 503 : 502);
  }
  return json({ ok: true });
}

function safeEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

// 定时任务入口：外部 cron 带 CRON_SECRET 调用，不走浏览器同源校验。
async function remindRun(db, request, origin, cronSecret, wxpusherToken) {
  if (!cronSecret) return errorJson('cron_not_configured', 503);
  const provided = request.headers.get('x-cron-secret') ?? new URL(request.url).searchParams.get('key') ?? '';
  if (!provided || !safeEqual(String(provided), String(cronSecret))) return errorJson('forbidden', 403);
  return json(await runDailyReminders({ db, origin, wxpusherToken }));
}

async function route(db, storage, request, origin, cronSecret, wxpusherToken) {
  const path = applicationPath(request);

  // 定时任务由外部 cron 触发，没有浏览器 Origin，先于同源校验处理。
  if (path === '/api/reminders/run' && (request.method === 'POST' || request.method === 'GET')) {
    return remindRun(db, request, origin, cronSecret, wxpusherToken);
  }

  requireTrustedOrigin(request, origin);

  if (path === '/api/health' && request.method === 'GET') return json({ ok: true });
  if (path === '/api/register' && request.method === 'POST') return register(db, request);
  if (path === '/api/login' && request.method === 'POST') return login(db, request);
  if (path === '/api/logout' && request.method === 'POST') return logout(db, request);

  if (path === '/api/bootstrap' && request.method === 'GET') return bootstrap(db, request);
  if (path === '/api/children' && request.method === 'POST') return createChild(db, request);
  if (path === '/api/notify' && request.method === 'GET') return notifyStatus(db, request);
  if (path === '/api/notify/wxpusher' && request.method === 'PUT') return saveWxpusher(db, request, wxpusherToken);
  if (path === '/api/notify/wxpusher/test' && request.method === 'POST') return testWxpusher(db, request, wxpusherToken);

  const childMatch = path.match(/^\/api\/children\/([0-9a-f-]{36})(\/records|\/invite)?$/);
  if (childMatch && childMatch[2] === '/records' && request.method === 'GET') return childRecords(db, request, childMatch[1]);
  if (childMatch && childMatch[2] === '/invite' && request.method === 'GET') return childInvite(db, request, childMatch[1]);
  if (childMatch && childMatch[2] === '/invite' && request.method === 'POST') return issueChildInvite(db, request, childMatch[1]);
  if (childMatch && !childMatch[2] && request.method === 'PATCH') return updateChild(db, request, childMatch[1]);

  const inviteMatch = path.match(/^\/api\/invites\/([A-Za-z0-9_-]{43})(\/accept)?$/);
  if (inviteMatch && !inviteMatch[2] && request.method === 'GET') return previewInvite(db, request, inviteMatch[1]);
  if (inviteMatch && inviteMatch[2] && request.method === 'POST') return acceptInvite(db, request, inviteMatch[1]);

  if (path === '/api/adjustments' && request.method === 'POST') return createAdjustment(db, request);
  const adjustmentMatch = path.match(/^\/api\/adjustments\/([0-9a-f-]{36})(\/void)?$/);
  if (adjustmentMatch && !adjustmentMatch[2] && request.method === 'PATCH') return updateAdjustment(db, request, adjustmentMatch[1]);
  if (adjustmentMatch && adjustmentMatch[2] && request.method === 'POST') return voidAdjustment(db, request, adjustmentMatch[1]);

  if (path === '/api/checkups' && request.method === 'POST') return createCheckup(db, request);
  const checkupMatch = path.match(/^\/api\/checkups\/([0-9a-f-]{36})(\/void|\/photos)?$/);
  if (checkupMatch && !checkupMatch[2] && request.method === 'PATCH') return updateCheckup(db, request, checkupMatch[1]);
  if (checkupMatch && checkupMatch[2] === '/void' && request.method === 'POST') return voidCheckup(db, request, checkupMatch[1]);
  if (checkupMatch && checkupMatch[2] === '/photos' && request.method === 'POST') return initPhoto(db, storage, request, checkupMatch[1]);

  const photoMatch = path.match(/^\/api\/photos\/([0-9a-f-]{36})\/(upload-url|complete|sign|void)$/);
  if (photoMatch && request.method === 'POST') {
    if (photoMatch[2] === 'upload-url') return photoUploadUrl(db, storage, request, photoMatch[1]);
    if (photoMatch[2] === 'complete') return completePhoto(db, storage, request, photoMatch[1]);
    if (photoMatch[2] === 'sign') return signPhoto(db, storage, request, photoMatch[1]);
    return voidPhoto(db, storage, request, photoMatch[1]);
  }

  throw new AppError('not_found', 404);
}

// 依赖注入只用于本地测试；ctx 只用于取 request，不使用其中的平台身份。
export function createApplication({ db, storage, origin = '', cronSecret = '', wxpusherToken = '' }) {
  return async function handle(ctx) {
    try {
      const configuredOrigin = typeof origin === 'function' ? origin() : origin;
      const configuredSecret = typeof cronSecret === 'function' ? cronSecret() : cronSecret;
      const configuredWxpusher = typeof wxpusherToken === 'function' ? wxpusherToken() : wxpusherToken;
      return await route(db, storage, ctx.request, configuredOrigin, configuredSecret, configuredWxpusher);
    } catch (error) {
      if (error instanceof SessionRequired || error?.name === 'SessionRequired') return unauthorized(error.state, ctx.request);
      // 打包器可能复制模块，跨文件的 AppError 不再是同一个类；按形状识别。
      if (Number.isInteger(error?.status) && typeof error?.code === 'string') {
        return errorJson(error.code, error.status);
      }
      if (globalThis.process?.env?.EDGE_DEBUG) console.error('[app]', error);
      return errorJson('service_unavailable', 503);
    }
  };
}
