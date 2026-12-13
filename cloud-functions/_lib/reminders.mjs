// 每日到期提醒：与小程序 reminder 云函数同一套判定（间隔、步数、按颌取最近一次调整），
// 每个接收人每天最多一条；同一周期的（孩子 + 颌 + 到期日）不重复发送。
// EdgeOne 运行环境不能直连 SMTP：这里只收集「今天该发的邮件」，由 GitHub Actions
// 用发件邮箱发送后回调 ack 才记为已发；发送失败不进 ack，下次运行会重试。
import { rows } from './http.mjs';
import { isUuid } from './validate.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const TZ_OFFSET = 8 * 60 * 60 * 1000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

const pad = (value) => String(value).padStart(2, '0');

export function todayDayNumber(now = Date.now()) {
  return Math.floor((now + TZ_OFFSET) / DAY_MS);
}

function ymdFromDayNumber(dayNumber) {
  const date = new Date(dayNumber * DAY_MS);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function ymdToDayNumber(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function isoTimestampDayNumber(value) {
  const time = Date.parse(String(value));
  if (Number.isNaN(time)) return null;
  return Math.floor((time + TZ_OFFSET) / DAY_MS);
}

export function maskEmail(value) {
  const text = String(value ?? '');
  const at = text.lastIndexOf('@');
  if (at <= 0) return '****';
  const local = text.slice(0, at);
  const domain = text.slice(at + 1);
  const shown = local.slice(0, Math.min(2, Math.max(0, local.length - 1)));
  return `${shown}***@${domain}`;
}

function dueFor(child, adjustments, jaw, todayNum) {
  const startedOn = jaw === 'upper' ? child.upper_started_on : child.lower_started_on;
  const startDay = ymdToDayNumber(startedOn);
  if (startDay === null) return null;

  let lastDay = null;
  for (const item of adjustments) {
    if (item.jaw !== jaw) continue;
    const day = isoTimestampDayNumber(item.occurred_at);
    if (day === null) continue;
    if (lastDay === null || day > lastDay) lastDay = day;
  }

  const interval = Number(child.interval_days) > 0 ? Math.round(Number(child.interval_days)) : 3;
  const rawStep = Number(jaw === 'upper' ? child.upper_step : child.lower_step);
  const step = rawStep > 0 ? Math.round(rawStep) : jaw === 'upper' ? 1 : 2;
  const baseDay = lastDay === null ? startDay : lastDay;
  const dueDay = baseDay + interval;

  return {
    jaw,
    step,
    dueDay,
    isDue: dueDay <= todayNum,
    daysSince: todayNum - baseDay,
    adjustedBefore: lastDay !== null,
  };
}

function visitNote(iso, todayNum) {
  const time = Date.parse(String(iso ?? ''));
  if (!Number.isFinite(time)) return null;
  const dayNum = Math.floor((time + TZ_OFFSET) / DAY_MS);
  const diff = dayNum - todayNum;
  if (diff < 0 || diff > 7) return null;
  const date = new Date(time + TZ_OFFSET);
  const tail = diff === 0 ? '（就是今天）' : `（还有 ${diff} 天）`;
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 ${WEEKDAYS[date.getUTCDay()]} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}${tail}`;
}

function buildDigest(blocks, origin, todayNum) {
  const title = `扩弓记 · ${blocks[0].child.name} 今天该调整了`.slice(0, 100);
  const lines = [];
  for (const { child, dues } of blocks) {
    lines.push(`【${child.name}】`);
    for (const due of dues) {
      const gap = due.adjustedBefore ? `距上次调整已 ${due.daysSince} 天` : `距开始已 ${due.daysSince} 天`;
      lines.push(`${due.jaw === 'upper' ? '上颌' : '下颌'}：加 ${due.step} 格（${gap}）`);
    }
    const visit = visitNote(child.next_visit_at, todayNum);
    if (visit) lines.push(`下次复诊：${visit}`);
    lines.push('');
  }
  if (typeof origin === 'string' && origin.startsWith('https://')) {
    lines.push(`打开扩弓记：${origin}/`);
  }
  return { title, content: lines.join('\n').trim() };
}

const shortId = (value) => (typeof value === 'string' && value.length > 8 ? value.slice(0, 8) : String(value ?? ''));

// 只读：返回今天要发的邮件列表，不改任何状态。
export async function collectDailyReminders({ db, origin = '', now = Date.now() }) {
  const todayNum = todayDayNumber(now);
  const todayYmd = ymdFromDayNumber(todayNum);
  const summary = { date: todayYmd, pending: [], skipped: 0, failed: 0, details: [] };

  const targets = rows(await db.from('notify_targets')
    .select('id,user_id,kind,token,enabled,last_sent_on,last_sent_cycle')
    .eq('kind', 'email').eq('enabled', 1).limit(100));
  if (targets.length === 0) return summary;

  const children = rows(await db.from('children')
    .select('id,owner_id,name,upper_started_on,lower_started_on,next_visit_at,interval_days,upper_step,lower_step')
    .limit(100));
  if (children.length === 0) return summary;

  const members = rows(await db.from('child_members').select('child_id,user_id').limit(1000));
  const adjustments = rows(await db.from('adjustments')
    .select('child_id,jaw,occurred_at,voided').eq('voided', 0).limit(5000));

  const byChild = new Map();
  for (const item of adjustments) {
    const list = byChild.get(item.child_id) ?? [];
    list.push(item);
    byChild.set(item.child_id, list);
  }
  const memberIndex = new Set(members.map((item) => `${item.child_id}:${item.user_id}`));

  for (const target of targets) {
    const to = typeof target.token === 'string' ? target.token.trim() : '';
    if (!EMAIL_RE.test(to) || to.length > 254) {
      summary.failed += 1;
      summary.details.push({ user: shortId(target.user_id), ok: false, error: 'invalid_email' });
      continue;
    }

    const blocks = [];
    for (const child of children) {
      if (child.owner_id !== target.user_id && !memberIndex.has(`${child.id}:${target.user_id}`)) continue;
      const items = byChild.get(child.id) ?? [];
      const dues = [dueFor(child, items, 'upper', todayNum), dueFor(child, items, 'lower', todayNum)]
        .filter((due) => due && due.isDue);
      if (dues.length === 0) continue;
      blocks.push({ child, dues });
    }
    if (blocks.length === 0) continue;

    if (target.last_sent_on === todayYmd) {
      summary.skipped += 1;
      continue;
    }
    const cycleKey = blocks
      .map(({ child, dues }) => `${child.id}:${dues.map((due) => `${due.jaw}@${due.dueDay}`).sort().join(',')}`)
      .sort()
      .join('|');
    if (target.last_sent_cycle === cycleKey) {
      summary.skipped += 1;
      continue;
    }

    const message = buildDigest(blocks, origin, todayNum);
    summary.pending.push({
      id: target.id,
      to,
      subject: message.title,
      text: message.content,
      day: todayYmd,
      cycle: cycleKey,
    });
    summary.details.push({ user: shortId(target.user_id), children: blocks.length, to: maskEmail(to) });
  }

  return summary;
}

// 发送成功后回写：只信任 day/cycle 是本次 collect 下发的原值（cron 密钥保护）。
export async function ackDailyReminders({ db, sent = [], now = Date.now() }) {
  const at = new Date(now).toISOString();
  let acked = 0;
  const list = Array.isArray(sent) ? sent.slice(0, 100) : [];
  for (const item of list) {
    if (!isUuid(item?.id)) continue;
    if (typeof item.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.day)) continue;
    if (typeof item.cycle !== 'string' || item.cycle.length === 0 || item.cycle.length > 4000) continue;
    const updated = rows(await db.from('notify_targets').update({
      last_sent_on: item.day,
      last_sent_cycle: item.cycle,
      last_sent_at: at,
    }).eq('id', item.id).select('id'));
    if (updated.length === 1) acked += 1;
  }
  return { acked };
}
