# PROTOTYPE #4925: throwaway, never merge

Question: may a plain Chromecast on Finder's receiver play a file served over the Wi-Fi? The answer is in the issue.

- `serve.mjs <folder> <port> <secret>` serves generated clips on the LAN, as the phone would.
- `desktop.mjs <http://LAN:port/secret>`, run from `frontend/`, opens production's `/receptor` in a headless Chrome, as published and with only `http:` added to its CSP.
- `tv.py` drives a real receiver: `TV=<ip> python tv.py <base> status|finder|formats|frame|third <file>|measure|stop` (needs `pychromecast`). It refuses a TV that is casting something and ends its own session.
- `phone/` is a separate APK: the Finder's own torrent engine on the loopback and a relay on the Wi-Fi address, open to one TV address and one random path. `build.sh <folder>` needs `lib/arm64-v8a/*.so` from a built Finder APK in that folder. It starts by `proto4925://go?tv=<ip>&hash=<infoHash>&file=<n>` and stops by `proto4925://end`.
- `frame` is the check that counts for a page that is not Google's: a small page inside DashCast, a public `https` receiver, tries `<video>` and `fetch` and writes on the TV what happened.
