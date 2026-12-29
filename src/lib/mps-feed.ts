import { existsSync } from 'fs';
import { appendFile, readFile } from 'fs/promises';
import { getDb } from './db';
import { SHIFTS, parseDateShifts, parseDayShifts } from './shifts';

// MPS 현황으로 매엽 작업계획 보내기 (2026-12-29).
//  - 보내는 것: 설비 이름 · 날짜 · 계획 조업시간 · 그중 쉬는 시간 · 배정된 작업시간 · 근무체제 이름. 제품명 · 주문 · 비고는 보내지 않는다.
//  - 이 노트북에서 밖으로 나가는 연결만 쓴다. 스케줄러 자료는 읽기만 한다(SELECT).
//  - 10분마다 계산해 보고, 내용이 바뀌었거나 마지막 전송 뒤 3시간이 지났을 때만 보낸다(Cloudflare 무료 한도 절약).
//    생산일이 바뀌는 08:00 직전(07:50~08:00)에는 바뀐 것이 없어도 한 번 보낸다 → MPS가 그날 계획을 확정한다.
//  - 설정 파일 data\mps-feed.json { "url": "https://...", "key": "..." } 이 있을 때만 동작한다. 지우면 다음 점검부터 멈춘다.
//  - 날짜 계산 규칙은 calc.ts(recalcMachine)와 같다: 일자별 근무체제 > 요일별 근무체제, 식사 · 비가동 차감.

const PROJ = 'C:\\production-scheduler';
const CONFIG = `${PROJ}\\data\\mps-feed.json`;
const LOG = `${PROJ}\\mps-feed.log`;
const LINE = '매엽';
const DAYS = 14;
const EVERY_MS = 10 * 60_000;
const RESEND_MS = 3 * 3600_000;

export interface PlanRow { day: string; mc: string; op_h: number; off_h: number; busy_h: number; shift: string }
type Span = [number, number];
interface Input {
  machines: { id: number; name: string; day_shifts?: string | null; date_shifts?: string | null }[];
  entries: { machine_id: number; start_time: string; end_time: string }[];
  breaks: { start_min: number; end_min: number }[];
  downtimes: { machine_id: number; start_time: string; end_time: string }[];
}

const pad = (n: number) => String(n).padStart(2, '0');
// 'YYYY-MM-DD HH:MM' → 분. 시간대가 없는 글자라 UTC로 계산해도 차이가 없다.
const toMin = (s: string) => Math.round(Date.parse(String(s || '').replace(' ', 'T').slice(0, 16) + ':00Z') / 60_000);
const dayAdd = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

function merge(iv: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...iv].sort((x, y) => x[0] - y[0])) {
    if (!(b > a)) continue;
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
function minus(from: Span[], holes: Span[]): Span[] {
  let work = from;
  for (const [a, b] of holes) {
    const next: Span[] = [];
    for (const [s, e] of work) {
      if (b <= s || a >= e) { next.push([s, e]); continue; }
      if (a > s) next.push([s, a]);
      if (b < e) next.push([b, e]);
    }
    work = next;
  }
  return work;
}
const length = (iv: Span[]) => iv.reduce((t, [a, b]) => t + b - a, 0);
const hours = (min: number) => Math.round((min / 60) * 100) / 100;

// 오늘(생산일)부터 DAYS일치의 설비별 계획. '완료'로 표시한 날은 원래 근무체제를 알 수 없어 빼고 보낸다(MPS는 전에 받은 값을 그대로 둔다).
export function buildPlan(input: Input, today: string): PlanRow[] {
  const rows: PlanRow[] = [];
  for (const m of input.machines) {
    const byDate = parseDateShifts(m.date_shifts);
    const byWeek = parseDayShifts(m.day_shifts);
    if (!Object.keys(byDate).length && !Object.keys(byWeek).length) continue; // 근무체제를 등록하지 않은 설비
    const spans = (list: { machine_id: number; start_time: string; end_time: string }[]) =>
      merge(list.filter((x) => Number(x.machine_id) === Number(m.id) && x.start_time && x.end_time).map((x) => [toMin(x.start_time), toMin(x.end_time)] as Span).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)));
    const jobs = spans(input.entries);
    const stops = spans(input.downtimes);
    for (let i = 0; i < DAYS; i++) {
      const day = dayAdd(today, i);
      const names = Object.prototype.hasOwnProperty.call(byDate, day) ? byDate[day] : byWeek[new Date(day + 'T00:00:00Z').getUTCDay()] || [];
      if (names.includes('완료')) continue;
      const t0 = toMin(day + ' 00:00');
      const shift = merge(names.map((n) => SHIFTS[n]).filter(Boolean).map((s) => [t0 + s.start, t0 + s.end] as Span));
      const rest = [0, 1440].flatMap((d) => input.breaks.map((b) => [t0 + d + Number(b.start_min), t0 + d + Number(b.end_min)] as Span));
      const free = minus(minus(shift, rest), stops);
      let busy = 0;
      for (const [a, b] of free) for (const [s, e] of jobs) busy += Math.max(0, Math.min(b, e) - Math.max(a, s));
      rows.push({ day, mc: String(m.name), op_h: hours(length(shift)), off_h: hours(length(shift) - length(free)), busy_h: hours(busy), shift: names.join(' + ') || '휴무' });
    }
  }
  return rows;
}

export async function readInput(): Promise<Input> {
  const db = await getDb();
  const get = async (sql: string, args: string[] = []) => (await db.execute({ sql, args })).rows as unknown;
  const own = 'machine_id IN (SELECT id FROM machines WHERE process_line = ? AND is_active = 1)';
  return {
    machines: (await get('SELECT id, name, day_shifts, date_shifts FROM machines WHERE process_line = ? AND is_active = 1 ORDER BY sort_order, id', [LINE])) as Input['machines'],
    entries: (await get(`SELECT machine_id, start_time, end_time FROM schedule_entries WHERE ${own}`, [LINE])) as Input['entries'],
    breaks: (await get('SELECT start_min, end_min FROM breaks')) as Input['breaks'],
    downtimes: (await get(`SELECT machine_id, start_time, end_time FROM downtimes WHERE ${own}`, [LINE])) as Input['downtimes'],
  };
}

// 생산일(08:00 ~ 다음 날 08:00)의 날짜. 노트북 시계(한국 시각) 기준.
export function prodDay(now: Date): string {
  const d = new Date(now.getTime() - 8 * 3600_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function send(url: string, key: string, rows: PlanRow[]): Promise<string> {
  const r = await fetch(`${url.replace(/\/+$/, '')}/api/feed`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ proc: LINE, rows }),
    signal: AbortSignal.timeout(20_000),
  });
  const text = (await r.text()).slice(0, 300);
  if (!r.ok) throw new Error(`${r.status} ${text}`);
  return text;
}

async function log(msg: string) {
  try { await appendFile(LOG, `[${new Date().toLocaleString('sv-SE')}] ${msg}\n`); } catch { /* 기록 실패는 무시 */ }
}

let lastBody = '';
let lastAt = 0;
let lastError = '';
export async function tick(now = new Date(), configPath = CONFIG): Promise<string> {
  let conf: { url?: string; key?: string };
  try { conf = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, '')); } catch { return 'off'; }
  if (!conf.url || !conf.key) return 'off';
  try {
    const rows = buildPlan(await readInput(), prodDay(now));
    const body = JSON.stringify(rows);
    const beforeStart = now.getHours() === 7 && now.getMinutes() >= 50;
    if (!rows.length) return 'empty';
    if (body === lastBody && !beforeStart && now.getTime() - lastAt < RESEND_MS) return 'same';
    const res = await send(conf.url, conf.key, rows);
    lastBody = body;
    lastAt = now.getTime();
    if (lastError) await log('다시 전송됨');
    lastError = '';
    return `sent ${res}`;
  } catch (e) {
    const msg = (e as Error).message;
    if (msg !== lastError) await log(`전송 실패: ${msg}`); // 같은 오류는 한 번만 남긴다
    lastError = msg;
    return `error ${msg}`;
  }
}

export function startMpsFeed() {
  const g = globalThis as unknown as { __mpsFeed?: boolean };
  if (g.__mpsFeed || process.platform !== 'win32' || !existsSync(`${PROJ}\\data`)) return;
  g.__mpsFeed = true;
  let busy = false;
  const run = () => { if (busy) return; busy = true; tick().catch(() => {}).finally(() => { busy = false; }); };
  setTimeout(run, 30_000);
  setInterval(run, EVERY_MS);
}
