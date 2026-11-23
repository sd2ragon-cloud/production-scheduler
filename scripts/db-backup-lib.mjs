// DB 백업/복원 공용 로직 (앱의 /api/backup, scripts/db-dump.mjs, scripts/db-restore.mjs가 함께 사용).
// 백업 파일 = JSON 한 개: 각 테이블의 생성문(schema)과 모든 행(rows). 이 파일 하나로 어디서든 그대로 복원된다.
import { createClient } from '@libsql/client';
import { readFileSync } from 'node:fs';

// .env.local / .env 의 TURSO_* 값을 환경변수로 채운다(이미 설정돼 있으면 그대로). 토큰을 명령줄에 쓰지 않기 위함.
for (const f of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(f, 'utf8').split(String.fromCharCode(10))) {
      const m = line.match(/^\s*(TURSO_DATABASE_URL|TURSO_AUTH_TOKEN)\s*=\s*(.*?)\s*$/);
      if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* 파일 없음 → 무시 */ }
}

// 외래키(설비·주문 → 배정) 순서를 지켜 넣기 위한 우선순위. 나머지 테이블은 그 뒤에 넣는다.
const ORDER = ['settings', 'machines', 'breaks', 'buckets', 'orders', 'schedule_entries', 'downtimes', 'audit_log'];

// 대상 DB 연결: 'libsql://...'(Turso, 토큰 필요) 또는 로컬 SQLite 파일 경로.
export function connect(target, authToken) {
  const url = /^(libsql|https?|wss?):\/\//.test(target) ? target : 'file:' + target.replace(/\\/g, '/');
  return createClient({ url, authToken: authToken || undefined });
}

export async function dump(db) {
  const t = await db.execute(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'libsql_%' AND name NOT LIKE '_litestream%'",
  );
  const tables = {};
  for (const r of t.rows) {
    const name = String(r.name);
    const rows = (await db.execute(`SELECT * FROM "${name}"`)).rows.map((x) => ({ ...x }));
    tables[name] = { schema: String(r.sql || ''), rows };
  }
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return {
    format: 'production-scheduler-backup/1',
    created_at: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`,
    tables,
  };
}

export function summarize(backup) {
  return Object.fromEntries(Object.entries(backup.tables).map(([k, v]) => [k, v.rows.length]));
}

// 백업 내용으로 대상 DB를 '정확히 그 상태'로 만든다: 테이블이 없으면 만들고, 있으면 비운 뒤 다시 채운다.
// 한 트랜잭션(batch)으로 실행해 중간 실패 시 전체가 원래대로 유지된다.
export async function restore(db, backup) {
  if (!backup || backup.format !== 'production-scheduler-backup/1' || !backup.tables) {
    throw new Error('백업 파일 형식이 아닙니다.');
  }
  const names = Object.keys(backup.tables).sort((a, b) => {
    const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const existing = new Set((await db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => String(r.name)));
  const stmts = [];
  // 지울 때는 의존 역순(배정 → 주문 → 설비)
  for (const name of [...names].reverse()) if (existing.has(name)) stmts.push({ sql: `DELETE FROM "${name}"`, args: [] });
  for (const name of names) {
    const { schema, rows } = backup.tables[name];
    if (!existing.has(name) && schema) stmts.push({ sql: schema, args: [] });
    for (const row of rows) {
      const cols = Object.keys(row);
      stmts.push({
        sql: `INSERT INTO "${name}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        args: cols.map((c) => (row[c] === undefined ? null : row[c])),
      });
    }
  }
  await db.batch(stmts, 'write');
}
