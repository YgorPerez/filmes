#!/usr/bin/env bash
# The release build of the fixture app, on this machine's checkout alone: x86_64, beside the real app, over local HTTP,
# with updates off (no certificate: `updatesFor` in app.config.ts), so it never asks the site for one.
set -euo pipefail
cd "$1"
rm -f certs/updates.pem
python3 - <<'P'
p='plugins/finder-app.gradle'; s=open(p).read()
old="""        release {
            ndk { abiFilters 'armeabi-v7a', 'arm64-v8a' }"""
assert s.count(old)==1
s=s.replace(old,"""        release {
            applicationIdSuffix '.fixture'
            manifestPlaceholders = [networkSecurity: '@xml/network_security_fixture']
            ndk { abiFilters 'x86_64' }""")
open(p,'w').write(s)
P
