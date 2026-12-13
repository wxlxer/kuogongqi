// Blob 上的单文档数据库：整库序列化为一个 JSON 对象，每次读写都强一致读取。
// 同一实例内所有操作串行执行；跨实例冲突用「写入后重读校验 + 有界重试」收敛。
// 极端并发下仍可能出现最后写入获胜，家庭规模两三位家长可以接受。
const STATE_VERSION = 1;
const TABLE_NAMES = [
  'users', 'sessions', 'auth_limiter', 'children',
  'child_members', 'child_invites', 'adjustments', 'checkups', 'photos',
  'notify_targets',
];

const emptyTables = () => Object.fromEntries(TABLE_NAMES.map((name) => [name, []]));

function normalize(raw) {
  const tables = emptyTables();
  for (const name of TABLE_NAMES) {
    const list = raw?.tables?.[name];
    if (Array.isArray(list)) tables[name] = list.filter((row) => row && typeof row === 'object');
  }
  return { version: STATE_VERSION, tables };
}

const sameRow = (left, right) => Object.keys(right).every((key) => left[key] === right[key]);
const rowKey = (row) => (typeof row.id === 'string' ? row.id : typeof row.key === 'string' ? row.key : null);

export function createBlobDatabase(store, { key = 'app/db.json', maxAttempts = 4 } = {}) {
  let tail = Promise.resolve();
  const serialize = (task) => {
    const run = tail.then(task, task);
    tail = run.then(() => {}, () => {});
    return run;
  };

  async function load() {
    const raw = await store.get(key, { type: 'json', consistency: 'strong' });
    return normalize(raw);
  }

  async function save(state) {
    await store.setJSON(key, state, { cacheControl: 'no-store' });
  }

  const matches = (row, filters) => filters.every(([field, value]) => row[field] === value);

  function project(row, columns) {
    if (!columns || columns === '*') return { ...row };
    return Object.fromEntries(columns.split(',').map((column) => {
      const name = column.trim();
      return [name, row[name]];
    }));
  }

  function sortRows(rows, orders) {
    let sorted = rows;
    for (const [field, ascending] of [...orders].reverse()) {
      sorted = [...sorted].sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (ascending ? 1 : -1));
    }
    return sorted;
  }

  function writeResult(rows, columns) {
    return { data: rows.map((row) => project(row, columns)), error: null };
  }

  function failure(error) {
    return { data: null, error: { message: typeof error?.message === 'string' ? error.message : 'blob_db_failure' } };
  }

  async function runWrite({ table, mode, values, conflict, filters, columns, order, limit }) {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const state = await load();
      const tableRows = state.tables[table];

      if (mode === 'update') {
        const targets = tableRows.filter((row) => matches(row, filters));
        if (targets.length === 0) return { data: [], error: null };
        for (const row of targets) Object.assign(row, values);
        await save(state);
        const check = await load();
        const checkRows = check.tables[table];
        const verified = targets.every((row) => {
          const identity = rowKey(row);
          const found = identity
            ? checkRows.find((candidate) => rowKey(candidate) === identity && sameRow(candidate, row))
            : checkRows.find((candidate) => sameRow(candidate, row));
          return Boolean(found);
        });
        if (verified) return writeResult(targets, columns);
        continue;
      }

      const entries = Array.isArray(values) ? values : [values];
      const conflictKeys = typeof conflict === 'string'
        ? conflict.split(',').map((name) => name.trim()).filter(Boolean)
        : null;
      if (conflictKeys && conflictKeys.length > 0
        && entries.some((entry) => tableRows.some((row) => conflictKeys.every((name) => row[name] === entry[name])))) {
        return { data: [], error: null };
      }
      const inserted = entries.map((entry) => ({ ...entry }));
      tableRows.push(...inserted);
      await save(state);
      const check = await load();
      const checkRows = check.tables[table];
      const verified = inserted.every((row) => checkRows.some((candidate) => sameRow(candidate, row)));
      if (verified) return writeResult(inserted, columns);
    }
    return { data: null, error: { message: 'write_conflict' } };
  }

  return {
    from(table) {
      if (!TABLE_NAMES.includes(table)) throw new Error('invalid_table');
      const filters = [];
      const order = [];
      let mode = 'read';
      let values;
      let conflict;
      let columns;
      let limit = Infinity;

      const run = async () => {
        try {
          if (mode === 'read') {
            const state = await load();
            let result = state.tables[table].filter((row) => matches(row, filters));
            result = sortRows(result, order);
            if (Number.isFinite(limit)) result = result.slice(0, limit);
            return writeResult(result, columns);
          }
          return await runWrite({ table, mode, values, conflict, filters, columns, order, limit });
        } catch (error) {
          return failure(error);
        }
      };

      const query = {
        select(value) { columns = value; return query; },
        eq(field, value) { filters.push([field, value]); return query; },
        order(field, options = {}) { order.push([field, options.ascending !== false]); return query; },
        limit(value) { limit = value; return query; },
        insert(value) { mode = 'insert'; values = value; return query; },
        insertIfAbsent(value, options = {}) {
          mode = 'insertIfAbsent';
          values = value;
          conflict = options.onConflict;
          return query;
        },
        update(value) { mode = 'update'; values = value; return query; },
        then(fulfilled, rejected) { return serialize(run).then(fulfilled, rejected); },
      };
      return query;
    },
  };
}
