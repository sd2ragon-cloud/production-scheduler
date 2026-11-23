import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import { exec } from 'child_process';
import { promisify } from 'util';
import { findCloudflared, readCfState, tokenSha256, PUBLIC_URL } from '@/lib/cf-tunnel';

const pexec = promisify(exec);

// 운영 노트북 상태 진단(읽기 전용). 사내망/로컬에서만 응답하고, 외부(Cloudflare 경유)로는 404.
// 외부 접속(Cloudflare 터널)·감시 예약작업·서버 상태를 한눈에 확인해 '접속 불가'를 원격으로 점검하기 위함.
export const dynamic = 'force-dynamic';

const PROJ = 'C:\\production-scheduler';

async function run(cmd: string, timeoutMs = 8000): Promise<string> {
  try {
    const { stdout } = await pexec(cmd, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 });
    return stdout || '';
  } catch (e) {
    return `__ERR__ ${(e as Error)?.message ?? String(e)}`;
  }
}

// 따옴표 지옥을 피하려 PowerShell은 EncodedCommand(UTF-16LE base64)로 실행한다.
function ps(script: string): string {
  const b64 = Buffer.from(script, 'utf16le').toString('base64');
  return `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${b64}`;
}

export async function GET(req: NextRequest) {
  // 외부(Cloudflare 터널·Worker 경유, 예전 ts.net)로는 노출하지 않는다 — 사내망/로컬에서만.
  const host = (req.headers.get('host') || '').toLowerCase();
  if (req.headers.get('cf-ray') || req.headers.get('cf-connecting-ip') || /\.ts\.net|trycloudflare\.com|workers\.dev/.test(host)) {
    return NextResponse.json({ error: 'not available' }, { status: 404 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any = { now: new Date().toISOString(), host, serverUp: true };

  // 1) 외부 접속 URL 파일(앱 상단 '외부 접속 주소' 버튼에 보이는 주소)
  try { out.tunnelUrl = (await readFile(`${PROJ}\\tunnel-url.txt`, 'utf8')).trim(); } catch { out.tunnelUrl = null; }

  // 2) Cloudflare 터널 상태(현재 trycloudflare 주소·등록 결과). 토큰은 SHA-256 값만 보여준다.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cf: any = { publicUrl: PUBLIC_URL, bin: findCloudflared(), state: await readCfState(), tokenSha256: await tokenSha256() };
  try {
    const cfLog = await readFile(`${PROJ}\\data\\cloudflared.log`, 'utf8');
    cf.logTail = cfLog.trim().split(/\r?\n/).slice(-8);
  } catch { cf.logTail = null; }
  out.cloudflare = cf;

  // 3) 감시 예약작업 상태(로케일 무관하게 PowerShell로 구조화 조회)
  const taskJson = await run(ps(
    "$ErrorActionPreference='SilentlyContinue';" +
    "$t=Get-ScheduledTask -TaskName 'ps-funnel-watchdog';" +
    "$i=Get-ScheduledTaskInfo -TaskName 'ps-funnel-watchdog';" +
    "if($t){[pscustomobject]@{exists=$true;state=[string]$t.State;lastRunTime=[string]$i.LastRunTime;lastTaskResult=$i.LastTaskResult;nextRunTime=[string]$i.NextRunTime;missedRuns=$i.NumberOfMissedRuns}|ConvertTo-Json -Compress}else{'{\"exists\":false}'}"
  ));
  try { out.watchdogTask = JSON.parse(taskJson.trim()); } catch { out.watchdogTask = { error: taskJson.slice(0, 200) }; }

  // 4) 감시 로그: 마지막 줄들 + Cloudflare 관리자 기록만 별도 추출
  //    ?lines=N 으로 tail 길이 조절(기본 12, 최대 500).
  const nParam = Number(new URL(req.url).searchParams.get('lines'));
  const tailN = Number.isFinite(nParam) && nParam > 0 ? Math.min(nParam, 500) : 12;
  try {
    const log = await readFile(`${PROJ}\\funnel-watchdog.log`, 'utf8');
    const all = log.trim().split(/\r?\n/);
    out.watchdogLogTail = all.slice(-tailN);
    out.cfLines = all.filter((l) => l.includes('[cf]')).slice(-30);
  } catch { out.watchdogLogTail = null; }

  return NextResponse.json(out);
}
