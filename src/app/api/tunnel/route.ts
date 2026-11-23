import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';

// 외부 접속 고정 주소(https://scheduler.miraen-ls.workers.dev)를 앱 상단 버튼에 알려준다.
// 운영 노트북의 src/lib/cf-tunnel.ts 가 Cloudflare 터널을 관리하며 tunnel-url.txt 에 이 주소를 기록한다.
export const dynamic = 'force-dynamic'; // 매 요청마다 tunnel-url.txt 다시 읽기

export async function GET() {
  let url = '';
  try {
    url = (await readFile(path.join(process.cwd(), 'tunnel-url.txt'), 'utf8')).trim();
  } catch {
    url = ''; // 파일 없음(개발 환경 또는 터널 미실행)
  }
  return NextResponse.json({ url });
}
