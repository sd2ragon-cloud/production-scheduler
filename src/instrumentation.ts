// 서버 시작 시 1회 실행(Next instrumentation). 운영 노트북에서 Cloudflare 외부 접속 관리자를 띄운다.
// (2026-11-23부터 Tailscale Funnel 대신 Cloudflare 사용 — 회사 방화벽이 Tailscale 연결을 가로챔)
export async function register() {
  // 클라우드(Render: RENDER=true)에서는 노트북 전용 관리자를 띄우지 않는다.
  if (process.env.NEXT_RUNTIME === 'nodejs' && !process.env.RENDER) {
    const { startCfTunnel } = await import('./lib/cf-tunnel');
    startCfTunnel();
  }
}
