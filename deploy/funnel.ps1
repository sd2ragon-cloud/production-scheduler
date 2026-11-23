# [Run on laptop at logon via HKCU Run key "ps-funnel"] -- now a no-op.
# External access moved from Tailscale Funnel to Cloudflare on 2026-11-23 (the company firewall
# began intercepting Tailscale). The app itself (src/lib/cf-tunnel.ts) starts the Cloudflare
# tunnel and writes the fixed public URL to tunnel-url.txt, so this script must NOT touch it.
# Kept only so the existing Run key does not show an error.
#
# ASCII ONLY: PowerShell 5.1 on this laptop mangles non-ASCII source files.
exit 0
