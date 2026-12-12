$ErrorActionPreference = 'Stop'

$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
if (-not (Test-Path -LiteralPath $openssl)) {
  Write-Host 'Git for Windows openssl not found; cannot generate dev certificate.'
  exit 1
}

$dir = Join-Path $PSScriptRoot '..\certs'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$key = Join-Path $dir 'key.pem'
$crt = Join-Path $dir 'cert.pem'

$ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -First 1 -ExpandProperty IPAddress

$san = 'DNS:localhost,IP:127.0.0.1'
if ($ip) { $san = "$san,IP:$ip" }

& $openssl req -x509 -newkey rsa:2048 -keyout $key -out $crt -days 365 -nodes `
  -subj '/CN=localhost' -addext "subjectAltName=$san"

if ($LASTEXITCODE -ne 0) {
  Write-Host 'subjectAltName (-addext) not supported; retrying without SAN.'
  & $openssl req -x509 -newkey rsa:2048 -keyout $key -out $crt -days 365 -nodes -subj '/CN=localhost'
}

Write-Host "Certificate generated: $crt"
Write-Host 'Self-signed: accept the browser warning once ("Advanced" -> proceed), then the PWA can be installed.'
if ($ip) { Write-Host "LAN IP in SAN: $ip" }
