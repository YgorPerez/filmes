# PROTOTYPE #4922: throwaway, never merge

Question: can the phone app cast to Finder's receiver, and open the closed Finder app of an Android TV, with no Google SDK? Yes to both; the answer is in the issue.

- `build.sh [out]` builds a 21 KB APK (`cloud.temestudo.finder.prototype4922`) with the Android SDK's tools alone. The buttons go in order: search, cast, end, pair, send the code, open Finder. It logs under `proto4922`.
- `src/Cast.java` is the Cast v2 sender, `src/TvRemote.java` the Android TV Remote v2 pairing and app link, `src/Wire.java` the protobuf both use, `src/Tls.java` the TLS and the pairing key in the Android Keystore.
- `pc/` is the first proof, from a PC: `pip install pychromecast androidtvremote2`, then `TV=<ip> python disc.py | launch.py | pair.py | openapp.py <link> | stop.py`. `pair.py` waits for a file named `code` with what the TV shows.

Skipped on purpose: tests, errors, reconnection, and checking the TV's certificate against the one seen at pairing, which the real one must do.
