import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { guardLine } from '@/lib/permits';
import { daysBasisKey, normalizeDaysBasis, DEFAULT_DAYS_BASIS } from '@/lib/days-basis';
import { PROCESS_LINES } from '@/lib/factory-config';

// 배정 대기 '일수' 환산 기준(라인별 조 수 × 하루 근무시간). 조회는 누구나, 저장은 그 라인 관리자만.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const line = req.nextUrl.searchParams.get('process_line') || '매엽';
  const db = await getDb();
  const r = await db.execute({ sql: 'SELECT value FROM settings WHERE key = ?', args: [daysBasisKey(line)] });
  let basis = DEFAULT_DAYS_BASIS;
  if (r.rows.length) {
    try { basis = normalizeDaysBasis(JSON.parse(String((r.rows[0] as unknown as { value: string }).value))); } catch { /* 기본값 */ }
  }
  return NextResponse.json(basis);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const line = String(body.process_line || '');
  if (!PROCESS_LINES.includes(line)) return NextResponse.json({ error: '라인을 찾을 수 없습니다.' }, { status: 400 });
  const deny = guardLine(req, line);
  if (deny) return deny;
  const crews = Number(body.crews);
  const hours = Number(body.hours);
  if (!(crews > 0 && crews <= 1000) || !(hours > 0 && hours <= 24)) {
    return NextResponse.json({ error: '조 수는 0보다 크게, 하루 근무시간은 0~24시간 사이로 입력하세요.' }, { status: 400 });
  }
  const basis = normalizeDaysBasis({ crews, hours });
  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    args: [daysBasisKey(line), JSON.stringify(basis)],
  });
  return NextResponse.json(basis);
}
