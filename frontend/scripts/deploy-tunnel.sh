#!/usr/bin/env bash
# The production peer accepts only SSH to the VPS itself. No default route,
# DNS change or forwarding. Keep private material out of argv and logs.
set -euo pipefail
created=false
direct() {
  if $created; then sudo ip link del wg-filmes || true; fi
  echo "::warning::WireGuard unavailable (${1:-setup}), using direct SSH."
  echo 'SSH transport — direct' >> "$GITHUB_STEP_SUMMARY"
  exit 0
}
[[ -n ${VPS_WIREGUARD:-} ]] || direct missing-secret
read -r private peer extra <<< "$VPS_WIREGUARD"
unset VPS_WIREGUARD
[[ $private =~ ^[A-Za-z0-9+/]{43}=$ && $peer =~ ^[A-Za-z0-9+/]{43}=$ && -z $extra ]] || direct invalid-secret
if ! command -v wg >/dev/null; then
  sudo apt-get update -qq || direct apt-update
  sudo apt-get install -y --no-install-recommends wireguard-tools || direct apt-install
fi
sudo ip link add wg-filmes type wireguard || direct
created=true
sudo ip address add 10.203.197.2/32 dev wg-filmes || direct address
# Give sudo a real file, independent of how the runner handles stdin.
key=$(mktemp) || direct key-file
trap 'rm -f "$key"' EXIT
printf '%s\n' "$private" > "$key"
unset private
sudo wg set wg-filmes private-key "$key" || direct private-key
rm -f "$key"
sudo wg set wg-filmes peer "$peer" allowed-ips 10.203.197.1/32 2>/dev/null || direct peer
sudo wg set wg-filmes peer "$peer" endpoint "$VPS_HOST:51820" 2>/dev/null || direct endpoint
sudo ip link set wg-filmes mtu 1280 up || direct link
sudo ip route add 10.203.197.1/32 dev wg-filmes || direct route
# Probe the actual SSH listener before selecting the transport.
nc -zw 8 10.203.197.1 "$VPS_PORT" || direct probe
echo 'SSH transport — WireGuard' >> "$GITHUB_STEP_SUMMARY"
echo 'host=10.203.197.1' >> "$GITHUB_OUTPUT"
