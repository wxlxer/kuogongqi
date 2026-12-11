// 扩弓记 · 微信云开发后端
// 单个云函数承载全部业务动作，按 action 路由；身份一律取自微信上下文 OPENID。
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTOS = 12;
const MAX_CHILDREN = 6;
const MAX_REMINDERS = 10;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const ensured = new Set();
const crypto = require('crypto');

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

async function collection(name) {
  if (!ensured.has(name)) {
    try {
      await db.createCollection(name);
    } catch (error) {
      // 已存在时忽略；真正不可用会在后续读写时暴露。
    }
    ensured.add(name);
  }
  return db.collection(name);
}

async function getDoc(name, id) {
  const coll = await collection(name);
  try {
    const result = await coll.doc(id).get();
    return result.data || null;
  } catch {
    return null;
  }
}

async function insertOnce(name, id, data) {
  const coll = await collection(name);
  const existing = await getDoc(name, id);
  if (existing) return existing;
  await coll.doc(id).set({ data });
  return { _id: id, ...data };
}

const nowIso = () => new Date().toISOString();
const randomId = (prefix) => `${prefix}${Date.now().toString(36)}${crypto.randomBytes(5).toString('hex')}`;

function textLength(value) {
  return [...value].length;
}

function validateName(raw) {
  if (typeof raw !== 'string') fail('invalid_name');
  const name = raw.trim();
  if (!name || textLength(name) > 20) fail('invalid_name');
  return name;
}

function validateNote(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') fail('invalid_note');
  const note = raw.trim();
  if (!note) return null;
  if (textLength(note) > 200) fail('invalid_note');
  return note;
}

function validateDate(raw) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) fail('invalid_date');
  const [year, month, day] = raw.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    fail('invalid_date');
  }
  return raw;
}

function validateTimestamp(raw) {
  if (typeof raw !== 'string') fail('invalid_time');
  const ms = Date.parse(raw);
  const min = Date.UTC(2000, 0, 1);
  const max = Date.now() + 24 * 60 * 60 * 1000;
  if (!Number.isFinite(ms) || ms < min || ms > max) fail('invalid_time');
  return new Date(ms).toISOString();
}

function validatePlanAt(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') fail('invalid_time');
  const ms = Date.parse(raw);
  const min = Date.UTC(2000, 0, 1);
  const max = Date.now() + 5 * 365 * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(ms) || ms < min || ms > max) fail('invalid_time');
  return new Date(ms).toISOString();
}

function validateNotches(raw) {
  if (!Number.isInteger(raw) || raw < 1 || raw > 20) fail('invalid_notches');
  return raw;
}

function validateJaw(raw) {
  if (raw !== 'upper' && raw !== 'lower') fail('invalid_jaw');
  return raw;
}

function validateId(raw) {
  if (typeof raw !== 'string' || raw.length < 4 || raw.length > 64 || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    fail('not_found');
  }
  return raw;
}

function validateCode(raw) {
  if (typeof raw !== 'string' || !/^[A-HJ-NP-Z2-9]{6,10}$/.test(raw)) fail('invalid_invite');
  return raw;
}

function mapUser(doc) {
  return { id: doc._id, displayName: doc.displayName, avatarFileID: doc.avatarFileID ?? null };
}

function validateAvatar(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string' || !raw.startsWith('cloud://') || raw.length > 512) fail('invalid_upload');
  return raw;
}

function mapChild(doc, role) {
  return {
    id: doc._id,
    name: doc.name,
    upperStartedOn: doc.upperStartedOn ?? null,
    lowerStartedOn: doc.lowerStartedOn ?? null,
    nextVisitAt: doc.nextVisitAt ?? null,
    intervalDays: doc.intervalDays ?? 3,
    upperStep: doc.upperStep ?? 1,
    lowerStep: doc.lowerStep ?? 2,
    createdAt: doc.createdAt,
    role,
  };
}

function mapAdjustment(doc) {
  return {
    id: doc._id,
    childId: doc.childId,
    jaw: doc.jaw,
    occurredAt: doc.occurredAt,
    notches: doc.notches,
    note: doc.note ?? null,
    createdAt: doc.createdAt,
  };
}

function mapPhoto(doc) {
  return {
    id: doc._id,
    fileID: doc.fileID,
    contentType: doc.contentType,
    byteSize: doc.byteSize,
    createdAt: doc.createdAt,
  };
}

async function getUser(openid) {
  return getDoc('users', openid);
}

async function ensureUser(openid, displayName, avatarFileID) {
  const existing = await getUser(openid);
  if (existing) return existing;
  const doc = { displayName: displayName || '家长', avatarFileID: avatarFileID || null, createdAt: nowIso() };
  await insertOnce('users', openid, doc);
  return { _id: openid, ...doc };
}

async function requireUser(openid) {
  const user = await getUser(openid);
  if (!user) fail('login_required');
  return user;
}

async function getMember(childId, openid) {
  return getDoc('members', `${childId}_${openid}`);
}

async function requireChildAccess(childId, openid) {
  validateId(childId);
  const child = await getDoc('children', childId);
  if (!child || child.voided === 1) fail('not_found');
  if (child.ownerOpenid === openid) return { child, role: 'owner' };
  const member = await getMember(childId, openid);
  if (!member || member.voided === 1) fail('forbidden');
  return { child, role: 'member' };
}

function chunk(list, size) {
  const chunks = [];
  for (let index = 0; index < list.length; index += size) chunks.push(list.slice(index, index + size));
  return chunks;
}

async function listChildrenFor(openid) {
  const membersColl = await collection('members');
  const childrenColl = await collection('children');
  const memberships = await membersColl.where({ openid }).limit(100).get();
  const memberIds = memberships.data.filter((item) => item.voided !== 1).map((item) => item.childId);
  const owned = await childrenColl.where({ ownerOpenid: openid }).limit(20).get();
  const ownedIds = owned.data.filter((item) => item.voided !== 1).map((item) => item._id);
  const ids = [...new Set([...ownedIds, ...memberIds])];
  if (ids.length === 0) return [];

  const found = [];
  for (const part of chunk(ids, 10)) {
    const result = await childrenColl.where({ _id: _.in(part) }).get();
    found.push(...result.data.filter((item) => item.voided !== 1));
  }
  const byId = new Map(found.map((item) => [item._id, item]));
  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((doc) => mapChild(doc, doc.ownerOpenid === openid ? 'owner' : 'member'));
}

async function bootstrap(event, openid) {
  const user = await getUser(openid);
  if (!user) return { user: null, children: [] };
  return { user: mapUser(user), children: await listChildrenFor(openid) };
}

async function login(event, openid) {
  const avatarFileID = 'avatarFileID' in event ? validateAvatar(event.avatarFileID) : null;
  const user = await ensureUser(openid, event.displayName ? validateName(event.displayName) : null, avatarFileID);
  return { user: mapUser(user), children: await listChildrenFor(openid) };
}

async function updateProfile(event, openid) {
  await requireUser(openid);
  const displayName = validateName(event.displayName);
  const avatarFileID = 'avatarFileID' in event ? validateAvatar(event.avatarFileID) : undefined;
  const data = { displayName };
  if (avatarFileID !== undefined) data.avatarFileID = avatarFileID;
  const coll = await collection('users');
  await coll.doc(openid).update({ data });
  const updated = await getUser(openid);
  return { user: mapUser(updated) };
}

async function createChild(event, openid) {
  await requireUser(openid);
  const name = validateName(event.name);
  const childrenColl = await collection('children');
  const count = await childrenColl.where({ ownerOpenid: openid }).limit(50).get();
  if (count.data.filter((item) => item.voided !== 1).length >= MAX_CHILDREN) fail('child_limit');
  const id = randomId('c_');
  const doc = {
    ownerOpenid: openid,
    name,
    upperStartedOn: null,
    lowerStartedOn: null,
    intervalDays: 3,
    upperStep: 1,
    lowerStep: 2,
    createdAt: nowIso(),
    voided: 0,
  };
  await insertOnce('children', id, doc);
  return { child: mapChild({ _id: id, ...doc }, 'owner') };
}

async function updateChild(event, openid) {
  const { child, role } = await requireChildAccess(event.id, openid);
  const changes = event.changes && typeof event.changes === 'object' ? event.changes : {};
  const patch = {};
  if ('name' in changes) patch.name = validateName(changes.name);
  if ('intervalDays' in changes) {
    const value = changes.intervalDays;
    if (!Number.isInteger(value) || value < 1 || value > 14) fail('invalid_date');
    patch.intervalDays = value;
  }
  for (const key of ['upperStep', 'lowerStep']) {
    if (key in changes) {
      const value = changes[key];
      if (!Number.isInteger(value) || value < 1 || value > 10) fail('invalid_notches');
      patch[key] = value;
    }
  }
  for (const key of ['upperStartedOn', 'lowerStartedOn']) {
    if (key in changes) patch[key] = changes[key] == null ? null : validateDate(changes[key]);
  }
  if ('nextVisitAt' in changes) patch.nextVisitAt = validatePlanAt(changes.nextVisitAt);
  if (Object.keys(patch).length === 0) return { child: mapChild(child, role) };
  const coll = await collection('children');
  await coll.doc(child._id).update({ data: patch });
  return { child: mapChild({ ...child, ...patch }, role) };
}

async function records(event, openid) {
  const { child, role } = await requireChildAccess(event.childId, openid);
  const adjustmentsColl = await collection('adjustments');
  const checkupsColl = await collection('checkups');
  const photosColl = await collection('photos');

  const adjustments = await adjustmentsColl.where({ childId: child._id }).limit(500).get();
  const checkups = await checkupsColl.where({ childId: child._id }).limit(200).get();
  const photos = await photosColl.where({ childId: child._id }).limit(1000).get();

  const photosByCheckup = new Map();
  for (const photo of photos.data.filter((item) => item.voided !== 1).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
    const list = photosByCheckup.get(photo.checkupId) || [];
    list.push(mapPhoto(photo));
    photosByCheckup.set(photo.checkupId, list);
  }

  return {
    child: mapChild(child, role),
    adjustments: adjustments.data
      .filter((item) => item.voided !== 1)
      .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)))
      .map(mapAdjustment),
    checkups: checkups.data
      .filter((item) => item.voided !== 1)
      .sort((a, b) => String(b.takenOn).localeCompare(String(a.takenOn)))
      .map((doc) => ({
      id: doc._id,
      childId: doc.childId,
      takenOn: doc.takenOn,
      note: doc.note ?? null,
      createdAt: doc.createdAt,
      photos: photosByCheckup.get(doc._id) || [],
    })),
  };
}

async function createAdjustment(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  const id = validateId(event.id);
  const data = {
    childId: child._id,
    jaw: validateJaw(event.jaw),
    occurredAt: validateTimestamp(event.occurredAt),
    notches: validateNotches(event.notches),
    note: validateNote(event.note),
    createdAt: nowIso(),
    createdBy: openid,
    voided: 0,
  };
  const doc = await insertOnce('adjustments', id, data);
  return { adjustment: mapAdjustment(doc) };
}

async function updateAdjustment(event, openid) {
  const id = validateId(event.id);
  const doc = await getDoc('adjustments', id);
  if (!doc || doc.voided === 1) fail('not_found');
  await requireChildAccess(doc.childId, openid);
  const changes = event.changes && typeof event.changes === 'object' ? event.changes : {};
  const patch = {};
  if ('occurredAt' in changes) patch.occurredAt = validateTimestamp(changes.occurredAt);
  if ('notches' in changes) patch.notches = validateNotches(changes.notches);
  if ('note' in changes) patch.note = validateNote(changes.note);
  if (Object.keys(patch).length > 0) {
    const coll = await collection('adjustments');
    await coll.doc(id).update({ data: patch });
  }
  return { adjustment: mapAdjustment({ ...doc, ...patch }) };
}

async function voidAdjustment(event, openid) {
  const id = validateId(event.id);
  const doc = await getDoc('adjustments', id);
  if (!doc || doc.voided === 1) fail('not_found');
  await requireChildAccess(doc.childId, openid);
  const coll = await collection('adjustments');
  await coll.doc(id).update({ data: { voided: 1, voidedAt: nowIso() } });
  return { ok: true };
}

async function createCheckup(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  const id = validateId(event.id);
  const data = {
    childId: child._id,
    takenOn: validateDate(event.takenOn),
    note: validateNote(event.note),
    createdAt: nowIso(),
    createdBy: openid,
    voided: 0,
  };
  const doc = await insertOnce('checkups', id, data);
  return {
    checkup: { id: doc._id, childId: doc.childId, takenOn: doc.takenOn, note: doc.note ?? null, createdAt: doc.createdAt, photos: [] },
  };
}

async function updateCheckup(event, openid) {
  const id = validateId(event.id);
  const doc = await getDoc('checkups', id);
  if (!doc || doc.voided === 1) fail('not_found');
  await requireChildAccess(doc.childId, openid);
  const changes = event.changes && typeof event.changes === 'object' ? event.changes : {};
  const patch = {};
  if ('takenOn' in changes) patch.takenOn = validateDate(changes.takenOn);
  if ('note' in changes) patch.note = validateNote(changes.note);
  if (Object.keys(patch).length > 0) {
    const coll = await collection('checkups');
    await coll.doc(id).update({ data: patch });
  }
  return { checkup: { id, childId: doc.childId, takenOn: patch.takenOn ?? doc.takenOn, note: patch.note !== undefined ? patch.note : doc.note ?? null, createdAt: doc.createdAt, photos: [] } };
}

async function deletePhotosOf(checkupId) {
  const coll = await collection('photos');
  const photos = await coll.where({ checkupId }).limit(100).get();
  const live = photos.data.filter((item) => item.voided !== 1);
  if (live.length > 0) {
    await cloud.deleteFile({ fileList: live.map((item) => item.fileID) }).catch(() => {});
    for (const photo of live) {
      await coll.doc(photo._id).update({ data: { voided: 1, voidedAt: nowIso() } });
    }
  }
}

async function voidCheckup(event, openid) {
  const id = validateId(event.id);
  const doc = await getDoc('checkups', id);
  if (!doc || doc.voided === 1) fail('not_found');
  await requireChildAccess(doc.childId, openid);
  await deletePhotosOf(id);
  const coll = await collection('checkups');
  await coll.doc(id).update({ data: { voided: 1, voidedAt: nowIso() } });
  return { ok: true };
}

async function addPhoto(event, openid) {
  const checkupId = validateId(event.checkupId);
  const checkup = await getDoc('checkups', checkupId);
  if (!checkup || checkup.voided === 1) fail('not_found');
  await requireChildAccess(checkup.childId, openid);

  if (typeof event.fileID !== 'string' || !event.fileID.startsWith('cloud://')) fail('invalid_upload');
  if (!Number.isInteger(event.byteSize) || event.byteSize <= 0 || event.byteSize > PHOTO_MAX_BYTES) fail('invalid_upload');
  const contentType = typeof event.contentType === 'string' ? event.contentType : '';
  if (!PHOTO_TYPES.includes(contentType)) fail('invalid_upload');

  const coll = await collection('photos');
  const existing = await coll.where({ checkupId }).limit(50).get();
  if (existing.data.filter((item) => item.voided !== 1).length >= MAX_PHOTOS) fail('photo_limit');

  const doc = {
    checkupId,
    childId: checkup.childId,
    fileID: event.fileID,
    contentType,
    byteSize: event.byteSize,
    createdAt: nowIso(),
    createdBy: openid,
    voided: 0,
  };
  const id = randomId('p_');
  await insertOnce('photos', id, doc);
  return { photo: mapPhoto({ _id: id, ...doc }) };
}

async function voidPhoto(event, openid) {
  const id = validateId(event.id);
  const photo = await getDoc('photos', id);
  if (!photo || photo.voided === 1) fail('not_found');
  await requireChildAccess(photo.childId, openid);
  await cloud.deleteFile({ fileList: [photo.fileID] }).catch(() => {});
  const coll = await collection('photos');
  await coll.doc(id).update({ data: { voided: 1, voidedAt: nowIso() } });
  return { ok: true };
}

async function activeInvite(childId) {
  const coll = await collection('invites');
  const result = await coll.where({ childId }).limit(20).get();
  const active = result.data
    .filter((item) => item.active === true)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const doc = active[0];
  return doc ? { code: doc._id, createdAt: doc.createdAt } : null;
}

async function getInvite(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  return { invite: await activeInvite(child._id) };
}

function generateCode() {
  let code = '';
  const bytes = crypto.randomBytes(8);
  for (let index = 0; index < 8; index += 1) code += CODE_ALPHABET[bytes[index] % CODE_ALPHABET.length];
  return code;
}

async function createInvite(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  const invites = await collection('invites');
  if (!event.rotate) {
    const existing = await activeInvite(child._id);
    if (existing) return { invite: existing };
  } else {
    const current = await invites.where({ childId: child._id }).limit(50).get();
    for (const doc of current.data.filter((item) => item.active === true)) {
      await invites.doc(doc._id).update({ data: { active: false } });
    }
  }
  let code = generateCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const clash = await getDoc('invites', code);
    if (!clash) break;
    code = generateCode();
  }
  const createdAt = nowIso();
  await insertOnce('invites', code, {
    childId: child._id,
    createdBy: openid,
    createdAt,
    active: true,
  });
  return { invite: { code, createdAt } };
}

async function previewInvite(event, openid) {
  const code = validateCode(event.code);
  const invite = await getDoc('invites', code);
  if (!invite || invite.active !== true) fail('invalid_invite');
  const child = await getDoc('children', invite.childId);
  if (!child || child.voided === 1) fail('invalid_invite');
  let role = 'none';
  if (child.ownerOpenid === openid) role = 'owner';
  else if (await getMember(child._id, openid)) role = 'member';
  return { child: { id: child._id, name: child.name }, role, joined: role !== 'none' };
}

async function acceptInvite(event, openid) {
  const code = validateCode(event.code);
  const invite = await getDoc('invites', code);
  if (!invite || invite.active !== true) fail('invalid_invite');
  const child = await getDoc('children', invite.childId);
  if (!child || child.voided === 1) fail('invalid_invite');
  if (child.ownerOpenid === openid) return { child: { id: child._id, name: child.name } };
  await ensureUser(openid, '家长');
  const existing = await getMember(child._id, openid);
  if (!existing) {
    await insertOnce('members', `${child._id}_${openid}`, {
      childId: child._id,
      openid,
      joinedAt: nowIso(),
      voided: 0,
    });
  }
  return { child: { id: child._id, name: child.name } };
}

async function qrcode(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  let invite = await activeInvite(child._id);
  if (!invite) {
    const created = await createInvite({ childId: child._id, rotate: false }, openid);
    invite = created.invite;
  }
  const page = 'pages/invite/index';
  let image = null;
  for (const envVersion of ['release', 'trial', 'develop']) {
    try {
      image = await cloud.openapi.wxacode.getUnlimited({
        scene: invite.code,
        page,
        checkPath: false,
        envVersion,
        width: 430,
      });
      break;
    } catch (error) {
      image = null;
    }
  }
  if (!image || !image.buffer) fail('qrcode_unavailable');
  const uploaded = await cloud.uploadFile({
    cloudPath: `qrcodes/${child._id}/${invite.code}-${Date.now()}.png`,
    fileContent: image.buffer,
  });
  return { fileID: uploaded.fileID };
}

async function reminderStatus(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  const doc = await getDoc('reminders', `${child._id}_${openid}`);
  return { remaining: doc && Number(doc.remaining) > 0 ? Number(doc.remaining) : 0 };
}

async function grantReminder(event, openid) {
  const { child } = await requireChildAccess(event.childId, openid);
  const coll = await collection('reminders');
  const id = `${child._id}_${openid}`;
  const existing = await getDoc('reminders', id);
  const current = existing && Number(existing.remaining) > 0 ? Number(existing.remaining) : 0;
  const remaining = Math.min(MAX_REMINDERS, current + 1);
  const data = { childId: child._id, openid, remaining, updatedAt: nowIso() };
  if (existing) await coll.doc(id).update({ data });
  else await coll.doc(id).set({ data });
  return { remaining };
}

const handlers = {
  bootstrap,
  login,
  updateProfile,
  createChild,
  updateChild,
  records,
  createAdjustment,
  updateAdjustment,
  voidAdjustment,
  createCheckup,
  updateCheckup,
  voidCheckup,
  addPhoto,
  voidPhoto,
  getInvite,
  createInvite,
  previewInvite,
  acceptInvite,
  qrcode,
  reminderStatus,
  grantReminder,
};

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event && typeof event.action === 'string' ? event.action : '';
  try {
    if (!OPENID) fail('login_required');
    const handler = handlers[action];
    if (!handler) fail('invalid_action');
    const data = await handler(event || {}, OPENID);
    return { ok: true, data };
  } catch (error) {
    if (error && typeof error.code === 'string' && !error.code.startsWith('DATABASE')) {
      return { ok: false, error: error.code };
    }
    console.error('[api]', action, error);
    const message = String(error && error.message ? error.message : error);
    if (message.includes('collection not exists') || (error && error.errCode === -502005)) {
      return { ok: false, error: 'collection_missing' };
    }
    return { ok: false, error: 'database_unavailable' };
  }
};
