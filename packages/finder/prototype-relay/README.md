# PROTOTYPE #4925: throwaway, never merge

Question: may a plain Chromecast on Finder's receiver play a file served over the Wi-Fi? The answer is in the issue.

- `serve.mjs <folder> <port> <secret>` serves generated clips on the LAN, as the phone would.
- `desktop.mjs <http://LAN:port/secret>`, run from `frontend/`, opens production's `/receptor` in a headless Chrome, as published and with only `http:` added to its CSP.
- `tv.py` drives a real receiver: `TV=<ip> python tv.py <base> status|finder|formats|third|stop` (needs `pychromecast`). It refuses a TV that is casting something and ends its own session.
