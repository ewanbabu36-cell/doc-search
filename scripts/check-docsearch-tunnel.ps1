# Safe read-only Cloudflare Tunnel diagnostic for DocSearch (docsearch.dpdns.org)
# Does NOT print secrets/tokens and does NOT modify unrelated tunnels or services.

Write-Output "=== 1. cloudflared Binary Check ==="
$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if ($cf) {
  Write-Output "FOUND: $($cf.Source)"
  & $cf.Source --version
} else {
  Write-Output "MISSING: Install cloudflared via winget install Cloudflare.cloudflared"
  exit 1
}

Write-Output "`n=== 2. Running cloudflared Services / Processes ==="
Get-Service -Name "*cloudflared*" -ErrorAction SilentlyContinue | Format-Table Name, Status, StartType -AutoSize
$procs = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
if ($procs) {
  Write-Output "ACTIVE_PROCESSES=$($procs.Count)"
} else {
  Write-Output "NO_CLOUDFLARED_PROCESS_RUNNING (This is why Cloudflare returns HTTP 530 / Error 1033)"
}

Write-Output "`n=== 3. Local Origin Port Check (DocSearch API 4000 & Frontend 5173) ==="
foreach ($port in 4000, 5173) {
  $ok = Test-NetConnection -ComputerName 127.0.0.1 -Port $port -WarningAction SilentlyContinue | Select-Object -ExpandProperty TcpTestSucceeded
  Write-Output "127.0.0.1:$port listening = $ok"
}

Write-Output "`n=== Next Step to Fix Error 1033 ==="
Write-Output "1. Start DocSearch API (4000) and frontend (5173) if not listening."
Write-Output "2. In Cloudflare Zero Trust -> Networks -> Tunnels -> da4fc34a-50ea-42d2-8ff3-1e218a2a97d6, copy YOUR tunnel run token."
Write-Output "3. Run locally (DO NOT paste token into chat or Git):"
Write-Output "   cloudflared.exe tunnel run --token <DOCSEARCH_TUNNEL_TOKEN>"
Write-Output "   OR install as service: cloudflared.exe service install <DOCSEARCH_TUNNEL_TOKEN>"
