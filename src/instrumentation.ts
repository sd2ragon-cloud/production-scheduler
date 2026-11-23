// 서버 시작 시 1회 실행(Next instrumentation). 운영 노트북에서 Funnel keepalive를 띄워
// 외부 접속(Tailscale Funnel)이 끊겨도 앱이 스스로 되살리게 한다.
export async function register() {
  // 클라우드(Render: RENDER=true)에는 Tailscale이 없으므로 노트북 전용 감시를 띄우지 않는다.
  if (process.env.NEXT_RUNTIME === 'nodejs' && !process.env.RENDER) {
    const { startFunnelKeepalive } = await import('./lib/funnel-keepalive');
    startFunnelKeepalive();
  }
}
