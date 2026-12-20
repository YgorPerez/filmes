#!/usr/bin/env bash
# The production peer accepts only SSH to the VPS itself. No default route,
# DNS change or forwarding. Keep private material out of argv and logs.
set -euo pipefail
direct() {
  echo "::warning::WireGuard unavailable, using direct SSH."
  echo 'SSH transport — direct' >> "$GITHUB_STEP_SUMMARY"
  exit 0
}
[[ -n ${VPS_WIREGUARD:-} ]] || direct
read -r private peer extra <<< "$VPS_WIREGUARD"
unset VPS_WIREGUARD
[[ $private =~ ^[A-Za-z0-9+/]{43}=$ && $peer =~ ^[A-Za-z0-9+/]{43}=$ && -z $extra ]]
if ! command -v wg >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends wireguard-tools || direct
fi
sudo ip link add wg-filmes type wireguard || direct
sudo ip address add 10.203.197.2/32 dev wg-filmes
printf '%s\n' "$private" | sudo wg set wg-filmes private-key /dev/stdin peer "$peer" \
  allowed-ips 10.203.197.1/32 endpoint "$VPS_HOST:51820" 2>/dev/null
unset private
sudo ip link set wg-filmes mtu 1280 up
sudo ip route add 10.203.197.1/32 dev wg-filmes
# Probe the actual SSH listener before selecting the transport.
if ! nc -zw 8 10.203.197.1 "$VPS_PORT"; then
  sudo ip link del wg-filmes
  direct
fi
echo 'SSH transport — WireGuard' >> "$GITHUB_STEP_SUMMARY"
echo 'host=10.203.197.1' >> "$GITHUB_OUTPUT"
