import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAdminRole } from '@/lib/auth-token';
import { nowLocal } from '@/lib/date';

// 수동 백업: DB 전체를 백업 파일(JSON)로 내려받는다. 매엽·윤전/제책 관리자만.
// 형식은 scripts/db-backup-lib.mjs 와 같아서 scripts/db-restore.mjs 로 그대로 복원할 수 있다.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const role = getAdminRole(req);
  if (role !== 'sheet' && role !== 'wireless') {
    return NextResponse.json({ error: '관리자만 백업할 수 있습니다.' }, { status: 403 });
  }
  const db = await getDb();
  const t = await db.execute(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'libsql_%' AND name NOT LIKE '_litestream%'",
  );
  const tables: Record<string, { schema: string; rows: Record<string, unknown>[] }> = {};
  for (const r of t.rows) {
    const name = String(r.name);
    const rows = (await db.execute(`SELECT * FROM "${name}"`)).rows.map((x) => ({ ...x }));
    tables[name] = { schema: String(r.sql || ''), rows };
  }
  const createdAt = nowLocal();
  const body = JSON.stringify({ format: 'production-scheduler-backup/1', created_at: createdAt, tables });
  const stamp = createdAt.replace(/[-: ]/g, '').slice(0, 12); // YYYYMMDDHHMM
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="production-backup-${stamp}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
