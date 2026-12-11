// 扩弓记 · 到期提醒：由定时触发器每天 9:00（北京时间）执行。
// 只给「有订阅额度」的家庭成员发送一次性订阅消息。
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const TEMPLATE_ID = 'vQDidj-7pTGka54cJG80InWvJFMK-6YdEX1vEmScAVo';
// 模板关键词 = 任务说明 / 姓名 / 提醒内容 / 备注。
// 如果公众平台模板详情里的字段名不是这四个，改这里即可。
const FIELDS = { task: 'thing5', name: 'name6', content: 'thing21', note: 'thing10' };
const PAGE = 'pages/index/index';
// 未发布时用 'developer'（开发版）或 'trial'（体验版）；正式发布后改成 'formal'。
const MINIPROGRAM_STATE = 'developer';

const DAY_MS = 24 * 60 * 60 * 1000;
const TZ_OFFSET = 8 * 60 * 60 * 1000;

function todayDayNumber() {
  return Math.floor((Date.now() + TZ_OFFSET) / DAY_MS);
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

function dueInfo(child, adjustments, jaw, todayNum) {
  const startedOn = jaw === 'upper' ? child.upperStartedOn : child.lowerStartedOn;
  const startDay = ymdToDayNumber(startedOn);
  if (startDay === null) return null;

  let lastDay = null;
  for (const item of adjustments) {
    if (item.jaw !== jaw || item.voided === 1) continue;
    const day = isoTimestampDayNumber(item.occurredAt);
    if (day === null) continue;
    if (lastDay === null || day > lastDay) lastDay = day;
  }

  const interval = Number(child.intervalDays) > 0 ? Math.round(Number(child.intervalDays)) : 3;
  const defaultStep = jaw === 'upper' ? 1 : 2;
  const rawStep = jaw === 'upper' ? child.upperStep : child.lowerStep;
  const step = Number(rawStep) > 0 ? Math.round(Number(rawStep)) : defaultStep;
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

function buildMessage(childName, dues) {
  const gap = (item) => (item.adjustedBefore ? `距上次调整已${item.daysSince}天` : `距开始已${item.daysSince}天`);
  const name = String(childName || '孩子').slice(0, 10);
  if (dues.length === 1) {
    const item = dues[0];
    return {
      task: item.jaw === 'upper' ? '上颌调整提醒' : '下颌调整提醒',
      name,
      content: `今天该做了，建议${item.jaw === 'upper' ? '上颌' : '下颌'}${item.step}格`,
      note: gap(item),
    };
  }
  const upper = dues.find((item) => item.jaw === 'upper');
  const lower = dues.find((item) => item.jaw === 'lower');
  return {
    task: '上/下颌调整提醒',
    name,
    content: `今天该做了，上颌${upper.step}格、下颌${lower.step}格`,
    note: `上${upper.daysSince}天 下${lower.daysSince}天`,
  };
}

async function listChildren() {
  try {
    const result = await db.collection('children').limit(1000).get();
    return result.data.filter((child) => child.voided !== 1);
  } catch (error) {
    console.error('[reminder] 读取孩子档案失败', error);
    return [];
  }
}

async function listAdjustments(childId) {
  const result = await db.collection('adjustments').where({ childId }).limit(500).get();
  return result.data;
}

async function listSubscribers(childId) {
  try {
    const result = await db.collection('reminders').where({ childId }).limit(100).get();
    return result.data;
  } catch (error) {
    return [];
  }
}

const maskOpenid = (value) => {
  const text = String(value || '');
  return text.length > 8 ? `${text.slice(0, 4)}***${text.slice(-4)}` : text;
};

exports.main = async () => {
  const todayNum = todayDayNumber();
  const summary = { sent: 0, failed: 0, details: [] };
  const children = await listChildren();

  for (const child of children) {
    let adjustments;
    try {
      adjustments = await listAdjustments(child._id);
    } catch (error) {
      console.error('[reminder] 读取调整记录失败', child._id, error);
      continue;
    }

    const upper = dueInfo(child, adjustments, 'upper', todayNum);
    const lower = dueInfo(child, adjustments, 'lower', todayNum);
    const dues = [upper, lower].filter((item) => item && item.isDue);
    if (dues.length === 0) continue;

    const cycleKey = dues.map((item) => `${item.jaw}:${item.dueDay}`).join('|');
    const message = buildMessage(child.name, dues);
    const subscribers = await listSubscribers(child._id);

    for (const subscriber of subscribers) {
      if (!subscriber.openid) continue;
      if (!(Number(subscriber.remaining) > 0)) continue;
      if (subscriber.lastSentCycle === cycleKey) continue;

      try {
        const result = await cloud.openapi.subscribeMessage.send({
          touser: subscriber.openid,
          templateId: TEMPLATE_ID,
          page: PAGE,
          miniprogramState: MINIPROGRAM_STATE,
          lang: 'zh_CN',
          data: {
            [FIELDS.task]: { value: message.task },
            [FIELDS.name]: { value: message.name },
            [FIELDS.content]: { value: message.content },
            [FIELDS.note]: { value: message.note },
          },
        });
        const errCode = Number(result && result.errCode) || 0;
        if (errCode !== 0) {
          const failure = new Error(`errCode ${errCode}: ${(result && result.errMsg) || ''}`);
          failure.errCode = errCode;
          throw failure;
        }
        const remaining = Math.max(0, Number(subscriber.remaining) - 1);
        await db.collection('reminders').doc(subscriber._id).update({
          data: {
            remaining,
            lastSentCycle: cycleKey,
            lastSentAt: new Date().toISOString(),
          },
        });
        summary.sent += 1;
        summary.details.push({ childId: child._id, openid: maskOpenid(subscriber.openid), errCode: 0, remaining });
      } catch (error) {
        summary.failed += 1;
        const errCode = (error && error.errCode) || -1;
        summary.details.push({
          childId: child._id,
          openid: maskOpenid(subscriber.openid),
          errCode,
          message: String((error && (error.errMsg || error.message)) || error),
        });
        console.error('[reminder] 发送失败', child._id, maskOpenid(subscriber.openid), errCode, error && (error.errMsg || error.message || error));
        if (errCode === 43101) {
          await db.collection('reminders').doc(subscriber._id).update({ data: { remaining: 0 } }).catch(() => {});
        }
      }
    }
  }

  console.log('[reminder] done', summary);
  return summary;
};
