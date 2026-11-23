// 외부 접속 고정 주소 (https://scheduler.<계정>.workers.dev)
//
// 노트북 서버는 Cloudflare Quick Tunnel(https://xxxx.trycloudflare.com)로 외부에 연결되는데,
// 이 주소는 cloudflared가 다시 켜질 때마다 바뀐다. 그래서 이 Worker가 '바뀌지 않는 주소'를 맡고,
// 노트북 앱(src/lib/cf-tunnel.ts)이 현재 터널 주소를 POST /__tunnel/register 로 알려주면
// 모든 요청을 그 주소로 그대로 전달(프록시)한다.
//
// 등록 보호: 노트북이 만든 비밀 토큰의 SHA-256 값을 Worker 비밀값 TOKEN_SHA256 으로 넣어 두고,
// 토큰이 맞는 요청만 등록을 받는다. 주소도 *.trycloudflare.com 만 허용.

const ORIGIN_KEY = 'origin';
const MEMO_MS = 15_000; // 같은 Worker 인스턴스 안에서 KV 재조회 간격
let memo = { at: 0, value: null };

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function getOrigin(env, fresh) {
  const now = Date.now();
  if (!fresh && memo.value && now - memo.at < MEMO_MS) return memo.value;
  const v = await env.TUNNEL.get(ORIGIN_KEY, fresh ? undefined : { cacheTtl: 60 });
  const parsed = v ? JSON.parse(v) : null;
  memo = { at: now, value: parsed };
  return parsed;
}

function downPage(reason) {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>생산 스케줄링 - 연결 대기</title><meta http-equiv="refresh" content="20">
<style>body{font-family:system-ui,'Malgun Gothic',sans-serif;background:#f8fafc;color:#1f2937;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:16px}
.box{max-width:420px;background:#fff;border:1px solid #e5e7eb;padding:28px;text-align:center}h1{font-size:18px;margin:0 0 12px}p{font-size:14px;line-height:1.6;color:#4b5563;margin:6px 0}</style></head>
<body><div class="box"><h1>서버(노트북)에 연결하는 중입니다</h1>
<p>잠시 후 자동으로 다시 시도합니다. (20초마다)</p>
<p>몇 분이 지나도 계속 이 화면이면 서버 노트북이 켜져 있고 인터넷에 연결돼 있는지 확인해 주세요.</p>
<p style="color:#9ca3af;font-size:12px">${reason}</p></div></body></html>`;
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '20' } });
}

async function handleRegister(request, env) {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!env.TOKEN_SHA256) return Response.json({ ok: false, error: 'not configured' }, { status: 503 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: 'bad json' }, { status: 400 }); }
  const token = typeof body?.token === 'string' ? body.token : '';
  const url = typeof body?.url === 'string' ? body.url.trim().replace(/\/+$/, '') : '';
  if (!token || (await sha256Hex(token)) !== String(env.TOKEN_SHA256).trim().toLowerCase()) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url) || url.startsWith('https://api.')) {
    return Response.json({ ok: false, error: 'bad url' }, { status: 400 });
  }
  const cur = await getOrigin(env, true);
  const now = Date.now();
  // 같은 주소를 30분 안에 다시 알려오면 KV 쓰기 생략(무료 쓰기 한도 보호).
  if (!cur || cur.url !== url || now - (cur.at || 0) > 30 * 60_000) {
    await env.TUNNEL.put(ORIGIN_KEY, JSON.stringify({ url, at: now }));
    memo = { at: now, value: { url, at: now } };
  }
  return Response.json({ ok: true, changed: !cur || cur.url !== url });
}

export default {
  async fetch(request, env) {
    const inUrl = new URL(request.url);

    if (inUrl.pathname === '/__tunnel/register') return handleRegister(request, env);
    if (inUrl.pathname === '/__tunnel/status') {
      const o = await getOrigin(env, true);
      return Response.json({ registered: !!o, updatedAt: o ? new Date(o.at).toISOString() : null }, { headers: { 'cache-control': 'no-store' } });
    }
    // 노트북 진단 정보는 사내망에서만 — 외부 주소로는 막는다.
    if (inUrl.pathname.startsWith('/api/diag')) return new Response('not found', { status: 404 });

    const origin = await getOrigin(env, false);
    if (!origin) return downPage('터널 미등록');

    const target = new URL(inUrl.pathname + inUrl.search, origin.url);
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-host', inUrl.host);
    headers.set('x-forwarded-proto', 'https');
    const hasBody = !['GET', 'HEAD'].includes(request.method);
    const init = {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
    };
    // 빌드 산출물(파일명에 해시 포함)은 Cloudflare에 캐시해 노트북 부담을 줄인다.
    if (request.method === 'GET' && inUrl.pathname.startsWith('/_next/static/')) {
      init.cf = { cacheEverything: true, cacheTtl: 86400 };
    }

    let res;
    try {
      res = await fetch(target.toString(), init);
    } catch (e) {
      memo = { at: 0, value: null }; // 다음 요청에서 주소 새로 읽기
      return downPage('연결 실패');
    }
    // 530 = Cloudflare가 터널을 못 찾음(노트북 꺼짐/주소 바뀜 직후)
    if (res.status === 530 || res.status === 1033) {
      memo = { at: 0, value: null };
      return downPage('터널 응답 없음 (' + res.status + ')');
    }

    const out = new Response(res.body, res);
    const loc = out.headers.get('location');
    if (loc && loc.startsWith(origin.url)) {
      out.headers.set('location', inUrl.origin + loc.slice(origin.url.length));
    }
    out.headers.set('x-robots-tag', 'noindex, nofollow');
    return out;
  },
};
