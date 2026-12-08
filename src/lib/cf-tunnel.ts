import { spawn } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { appendFile, readFile, writeFile, unlink } from 'fs/promises';
import { uptime } from 'os';

// 외부 접속(Cloudflare): 운영 노트북에서 cloudflared Quick Tunnel을 띄우고, 그 (매번 바뀌는) 주소를
// 고정 주소 Worker(cloudflare-worker/)에 등록한다. 사람들은 항상 고정 주소(PUBLIC_URL)로 접속한다.
//  - 1분마다 점검: cloudflared가 죽었거나 터널이 3번 연속 응답 없으면 다시 띄움.
//  - 5분마다 현재 주소를 Worker에 다시 알림(주소가 바뀌면 즉시).
//  - 앱이 재시작돼도(배포) 살아 있는 cloudflared는 그대로 재사용 → 주소 유지.
// (2026-11-23 회사 방화벽이 Tailscale 서버 연결을 가로채기 시작해 Tailscale Funnel 대신 사용)

export const PUBLIC_URL = 'https://scheduler.miraen-ls.workers.dev';
const PROJ = 'C:\\production-scheduler';
const DATA = `${PROJ}\\data`;
const STATE = `${DATA}\\cf-tunnel.json`;
const TOKEN_FILE = `${DATA}\\cf-tunnel-token.txt`;
const CF_LOG = `${DATA}\\cloudflared.log`;
const BIN_DIR = `${DATA}\\bin`;
const LOG = `${PROJ}\\funnel-watchdog.log`;
const DOWNLOAD_URL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

export interface CfState {
  pid?: number;
  url?: string;
  startedAt?: string;
  lastHealthyAt?: string;
  lastRegisterAt?: string;
  lastRegisterResult?: string;
  failures?: number;
  lastError?: string;
}

async function log(msg: string) {
  const line = `[${new Date().toISOString().replace('T', ' ').slice(0, 19)}] [cf] ${msg}\n`;
  try { await appendFile(LOG, line); } catch { /* ignore */ }
}

export async function readCfState(): Promise<CfState> {
  try { return JSON.parse(await readFile(STATE, 'utf8')); } catch { return {}; }
}
async function saveState(s: CfState) {
  try { await writeFile(STATE, JSON.stringify(s, null, 2)); } catch { /* ignore */ }
}

// 등록용 비밀 토큰(노트북에만 보관). Worker에는 이 값의 SHA-256만 넣는다.
async function getToken(): Promise<string> {
  try {
    const t = (await readFile(TOKEN_FILE, 'utf8')).trim();
    if (t.length >= 32) return t;
  } catch { /* 없으면 생성 */ }
  const t = randomBytes(32).toString('hex');
  await writeFile(TOKEN_FILE, t);
  await log('generated new register token');
  return t;
}
export async function tokenSha256(): Promise<string | null> {
  try {
    const t = (await readFile(TOKEN_FILE, 'utf8')).trim();
    return t ? createHash('sha256').update(t).digest('hex') : null;
  } catch { return null; }
}

export function findCloudflared(): string | null {
  for (const p of [
    `${BIN_DIR}\\cloudflared.exe`,
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
  ]) {
    if (existsSync(p)) return p;
  }
  return null;
}

// 없으면 Cloudflare 공식 배포본을 data\bin 에 받아 둔다(1회).
async function ensureCloudflared(): Promise<string | null> {
  const found = findCloudflared();
  if (found) return found;
  try {
    mkdirSync(BIN_DIR, { recursive: true });
    await log('cloudflared not found -> downloading official release');
    const r = await fetch(DOWNLOAD_URL, { redirect: 'follow', signal: AbortSignal.timeout(180_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 5_000_000 || buf[0] !== 0x4d || buf[1] !== 0x5a) throw new Error(`unexpected file (${buf.length} bytes)`);
    const tmp = `${BIN_DIR}\\cloudflared.download`;
    await writeFile(tmp, buf);
    const { rename } = await import('fs/promises');
    await rename(tmp, `${BIN_DIR}\\cloudflared.exe`);
    await log(`cloudflared downloaded (${buf.length} bytes)`);
    return `${BIN_DIR}\\cloudflared.exe`;
  } catch (e) {
    await log(`cloudflared download failed: ${(e as Error).message}`);
    return null;
  }
}

function alive(pid?: number): boolean {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function startTunnel(bin: string): Promise<CfState | null> {
  try { await unlink(CF_LOG); } catch { /* 없음 */ }
  const child = spawn(bin, [
    'tunnel', '--no-autoupdate', '--protocol', 'http2',
    '--url', 'http://localhost:3000', '--logfile', CF_LOG,
  ], { detached: true, stdio: 'ignore', windowsHide: true });
  // 실행 실패(백신 차단 등) 시 'error'를 받지 않으면 서버 프로세스 전체가 종료되므로 반드시 처리한다.
  child.on('error', (e) => { log(`cloudflared spawn error: ${e.message}`); });
  child.unref();
  const pid = child.pid;
  await log(`started cloudflared pid=${pid}`);
  // 로그에서 주소가 나올 때까지 최대 60초 대기
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    let text = '';
    try { text = await readFile(CF_LOG, 'utf8'); } catch { /* 아직 없음 */ }
    const m = text.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/);
    if (m) {
      await log(`tunnel url ${m[0]}`);
      return { pid, url: m[0], startedAt: new Date().toISOString(), failures: 0 };
    }
    if (!alive(pid)) break;
  }
  let tail = '';
  try { tail = (await readFile(CF_LOG, 'utf8')).slice(-400).replace(/\s+/g, ' '); } catch { /* ignore */ }
  await log(`cloudflared gave no url. log tail: ${tail}`);
  if (alive(pid)) { try { process.kill(pid!); } catch { /* ignore */ } }
  return null;
}

async function healthy(url: string): Promise<boolean> {
  try {
    const r = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
    return r.ok;
  } catch { return false; }
}

async function register(s: CfState): Promise<void> {
  if (!s.url) return;
  try {
    const r = await fetch(`${PUBLIC_URL}/__tunnel/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: s.url, token: await getToken() }),
      signal: AbortSignal.timeout(15_000),
    });
    const txt = (await r.text()).slice(0, 200);
    s.lastRegisterResult = `${r.status} ${txt}`;
    if (r.ok) s.lastRegisterAt = new Date().toISOString();
    else await log(`register failed: ${r.status} ${txt}`);
  } catch (e) {
    s.lastRegisterResult = `error ${(e as Error).message}`;
    await log(`register error: ${(e as Error).message}`);
  }
}

let busy = false;
let tickNo = 0;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    tickNo++;
    await getToken();
    let s = await readCfState();
    // 재부팅 전에 기록된 pid는 다른 프로그램 번호일 수 있으므로 무효 처리(엉뚱한 프로세스 종료 방지)
    const bootAt = Date.now() - uptime() * 1000;
    if (s.pid && (!s.startedAt || Date.parse(s.startedAt) < bootAt)) s.pid = undefined;
    const needStart = !alive(s.pid) || !s.url || (s.failures ?? 0) >= 3;
    if (needStart) {
      if (alive(s.pid)) { try { process.kill(s.pid!); } catch { /* ignore */ } await log(`restarting unhealthy tunnel pid=${s.pid}`); }
      const bin = await ensureCloudflared();
      if (!bin) { s.lastError = 'cloudflared missing'; await saveState(s); return; }
      const started = await startTunnel(bin);
      if (!started) { s = { ...s, pid: undefined, url: undefined, lastError: 'start failed' }; await saveState(s); return; }
      s = { ...s, ...started, lastError: undefined };
      await register(s);
      // 앱 상단 '🌐 외부 접속 주소' 버튼에 고정 주소 표시
      try { await writeFile(`${PROJ}\\tunnel-url.txt`, PUBLIC_URL); } catch { /* ignore */ }
      await saveState(s);
      return;
    }
    if (await healthy(s.url!)) {
      s.failures = 0;
      s.lastHealthyAt = new Date().toISOString();
    } else {
      s.failures = (s.failures ?? 0) + 1;
      await log(`health check failed (${s.failures}/3) ${s.url}`);
    }
    // 5분마다(또는 등록이 아직 안 됐으면 매번) 현재 주소를 Worker에 다시 알림
    if (!s.lastRegisterAt || tickNo % 5 === 0) await register(s);
    try { await writeFile(`${PROJ}\\tunnel-url.txt`, PUBLIC_URL); } catch { /* ignore */ }
    await saveState(s);
  } catch (e) {
    await log(`tick error: ${(e as Error).message}`);
  } finally {
    busy = false;
  }
}

export function startCfTunnel() {
  // 운영 노트북(윈도, C:\production-scheduler)에서만. 중복 시작 방지.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  if (g.__cfTunnel) return;
  if (process.platform !== 'win32') return;
  if (!existsSync(DATA)) return;
  g.__cfTunnel = true;
  log('cloudflare tunnel manager started (every 1 min)');
  // 서버가 3000 포트를 열 시간을 조금 준 뒤 시작
  setTimeout(() => { tick().catch(() => {}); }, 10_000);
  setInterval(() => { tick().catch(() => {}); }, 60 * 1000);
}
