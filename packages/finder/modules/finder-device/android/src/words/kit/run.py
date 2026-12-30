"""The cost of recognising words while a made-up film plays (#5957).

  python run.py --film v1080|v2160 --apk words.apk --out folder [--order off,on,on,off,...] [--skip-bench]

Uses the adb in ADB and the device in ANDROID_SERIAL. Serves the film itself on 127.0.0.1:18957, which the device must
reach through `adb reverse tcp:18957 tcp:18957`. Every play leaves the player by itself. No picture is taken."""
import argparse, http.server, json, os, re, statistics, subprocess, sys, threading, time, zipfile

import films

PORT = 18957
APP = "cloud.temestudo.finder.debug"
ADB = os.environ.get("ADB", "adb")
SECONDS, FROM = 150, 10
TAG = re.compile(r"WordsTrial\S*\s*:?\s*(.*)$")
served = {}


class Films(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *said):
        pass

    def do_HEAD(self):
        self.answer(False)

    def do_GET(self):
        self.answer(True)

    def answer(self, body):
        path = served.get(self.path.strip("/"))
        if not path:
            self.send_response(404); self.send_header("Content-Length", "0"); self.end_headers(); return
        size = os.path.getsize(path)
        first, last = 0, size - 1
        asked = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
        if asked:
            first, last = int(asked[1]), int(asked[2] or size - 1)
        last = min(last, size - 1)
        if first >= size:
            self.send_response(416); self.send_header("Content-Range", f"bytes */{size}"); self.send_header("Content-Length", "0"); self.end_headers(); return
        self.send_response(206 if asked else 200)
        self.send_header("Content-Type", "video/x-matroska")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("ETag", '"%s"' % self.path.strip("/"))
        if asked:
            self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
        self.send_header("Content-Length", str(last - first + 1))
        self.end_headers()
        if not body:
            return
        try:
            with open(path, "rb") as film:
                film.seek(first)
                left = last - first + 1
                while left > 0:
                    piece = film.read(min(1 << 18, left))
                    self.wfile.write(piece)
                    left -= len(piece)
        except OSError:
            self.close_connection = True  # The player went elsewhere in the film, or left.


def adb(*args, limit=30):
    return subprocess.run([ADB, *args], capture_output=True, text=True, errors="replace", timeout=limit).stdout


def shell(command, limit=30):
    return adb("shell", command, limit=limit)


class Log:
    """The trial's own lines as they come; they hold numbers only."""

    def __init__(self, path):
        self.lines, self.path, self.changed = [], path, threading.Condition()
        self.process = subprocess.Popen([ADB, "logcat", "-T", "1", "-s", "WordsTrial:V", "AndroidRuntime:E"],
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="replace")
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for line in self.process.stdout:
            said = TAG.search(line)
            text = said[1].strip() if said else ("FATAL EXCEPTION" if "FATAL EXCEPTION" in line else None)
            if text is None:
                continue
            with self.changed:
                self.lines.append((time.time(), text))
                self.changed.notify_all()

    def wait(self, words, limit):
        until, seen = time.time() + limit, 0
        with self.changed:
            while True:
                for _, text in self.lines[seen:]:
                    if text.startswith(tuple(words)):
                        return text
                seen = len(self.lines)
                if time.time() > until:
                    return None
                self.changed.wait(1)

    def close(self):
        self.process.terminate()
        with open(self.path, "w", encoding="utf-8") as out:
            out.writelines(f"{at:.3f} {text}\n" for at, text in self.lines)


def start(**extras):
    kinds = "".join(f" --e{'i' if isinstance(v, int) else 's'} {k} {v}" for k, v in extras.items())
    return shell(f"am start -n {APP}/cloud.temestudo.finder.WordsTrialActivity{kinds}")


def processor():
    """The TV's whole processor; None when adb gave no answer, which does not spoil the play's own numbers."""
    try:
        values = [int(x) for x in shell("head -1 /proc/stat", limit=10).split()[1:9]]
        return sum(values), values[3] + values[4]
    except (subprocess.TimeoutExpired, ValueError, IndexError):
        return None


class Screen(threading.Thread):
    """When the screen showed each picture, by SurfaceFlinger, asked every 4 s in every play alike."""

    def __init__(self):
        super().__init__(daemon=True)
        self.shown, self.on, self.layer = [], True, None  # One set of times per look.

    def run(self):
        while self.on:
            try:
                if not self.layer:
                    names = [n.strip() for n in shell("dumpsys SurfaceFlinger --list").splitlines() if "SurfaceView" in n and APP in n]
                    # Android 12 and later draw in the BLAST one; "Background" is only a colour.
                    names = [n for n in names if "Background" not in n and "Bounds" not in n]
                    names.sort(key=lambda n: "BLAST" not in n)
                    for name in names:
                        inside = re.sub(r"^RequestedLayerState\{(.*?) parentId.*$", r"\1", name)
                        if len(self.ask(inside)) > 5:
                            self.layer = inside
                            break
                if self.layer:
                    self.shown.append(self.ask(self.layer))
            except Exception:
                pass  # One look lost; the holes it leaves are not counted as stops.
            time.sleep(4)

    def ask(self, layer):
        rows = [r.split() for r in shell(f"dumpsys SurfaceFlinger --latency '{layer}'").splitlines()[1:]]
        return {int(r[1]) for r in rows if len(r) == 3 and 0 < int(r[1]) < 1 << 62}

    def stops(self):
        """A look holds about 5 s. Two looks that share no picture leave a hole nobody saw, which is not a stop."""
        gaps = {}
        for look in self.shown:
            at = sorted(look)
            gaps.update({a: (b - a) / 1e9 for a, b in zip(at, at[1:])})
        every = set().union(*self.shown)
        return len(every), sum(1 for g in gaps.values() if g > .25), round(max(gaps.values(), default=0), 3), round(sum(gaps.values()))


def numbers(text):
    return {k: int(v) for k, v in re.findall(r"(\w+)=(-?\d+)(?=\s|$)", text)}


def play(kind, on, name, out):
    shell(f"am force-stop {APP}")
    shell("input keyevent KEYCODE_WAKEUP")  # Counts as a key, so the screensaver's 10 minutes start over.
    time.sleep(2)
    # The app's own home first, so its memory is there as when a person opens a film.
    shell(f"am start -n {APP}/cloud.temestudo.finder.MainActivity")
    time.sleep(12)
    key = f"{name}-{int(time.time())}.mkv"  # A new address each time: nothing of the last play is on the disk under it.
    served[key] = f"{kind}-long.mkv"
    log, screen = Log(os.path.join(out, name + ".log")), Screen()
    try:
        start(do="play", film=f"http://127.0.0.1:{PORT}/{key}", words=int(on), seconds=SECONDS)
        if not log.wait(["picture"], 40):
            return {"play": name, "words": on, "problem": "no picture in 40 s"}
        began = time.time()
        time.sleep(FROM)
        screen.start()
        before = processor()
        time.sleep(max(0, began + SECONDS - 3 - time.time()))
        after = processor()
        screen.on = False
        left = log.wait(["left"], 30)
    finally:
        log.close()
        served.pop(key, None)
    lines = [text for _, text in log.lines]
    ticks = [numbers(t) for t in lines if t.startswith("tick")]
    ticks = [t for t in ticks if t["t"] >= FROM * 1000]
    if len(ticks) < 100:
        return {"play": name, "words": on, "problem": f"only {len(ticks)} s counted"}
    a, b = ticks[0], ticks[-1]
    span = (b["t"] - a["t"]) / 1000
    stops = [numbers(t) for t in lines if t.startswith("stop ")]
    memory = [numbers(t) for t in lines if t.startswith("memory")]
    sound = b["w_done"] - a["w_done"]
    lag = [t["w_lag"] for t in ticks if "w_lag" in t]
    seen, held, longest, watched = screen.stops()
    row = {
        "play": name, "words": on, "counted_s": round(span), "shown": b["rendered"] - a["rendered"],
        "dropped": b["dropped"] - a["dropped"], "dropped_opening": a["dropped"],
        "over_80ms": b["gaps80"] - a["gaps80"],
        "stops_250ms": sum(1 for s in stops if s["t"] >= FROM * 1000), "stops_opening": sum(1 for s in stops if s["t"] < FROM * 1000),
        "longest_stop_ms": max([s["ms"] for s in stops if s["t"] >= FROM * 1000], default=0),
        "screen_frames": seen, "screen_stops_250ms": held if seen else None, "screen_longest_s": longest if seen else None, "screen_watched_s": watched,
        "buffering": b["stalls"] - a["stalls"], "sound_underruns": b["underruns"] - a["underruns"],
        "app_cpu_pct_of_core": round((b["cpu"] - a["cpu"]) / span / 10, 1),
        "tv_cpu_pct": round(100 * (1 - (after[1] - before[1]) / max(1, after[0] - before[0])), 1) if before and after else None,
        "heap_max_mb": round(max(t["heap_kb"] for t in ticks) / 1024, 1), "heap_limit_mb": b["heap_max_kb"] // 1024,
        "native_max_mb": round(max(t["native_kb"] for t in ticks) / 1024, 1),
        "pss_mb": round(statistics.median(m["pss_kb"] for m in memory) / 1024) if memory else None,
        "native_pss_mb": round(statistics.median(m["native_pss_kb"] for m in memory) / 1024) if memory else None,
        "left": bool(left), "crash": "FATAL EXCEPTION" in lines, "interrupted": any(t.startswith("interrupted") for t in lines),
        "output": next((t for t in lines if t.startswith("output")), None), "decoder": next((t for t in lines if t.startswith("decoder")), None),
    }
    if on:
        loaded = next((numbers(t) for t in lines if t.startswith("loaded")), {})
        row.update({
            "load_ms": loaded.get("ms"), "load_cpu_ms": loaded.get("cpu_ms"),
            "cpu_s_per_sound_s": round((b["w_cpu"] - a["w_cpu"]) / sound, 3) if sound > 0 else None,
            "sound_done_s": round(sound / 1000), "lag_median_ms": statistics.median(lag) if lag else None,
            "lag_max_ms": max(lag, default=None), "lag_end_ms": lag[-1] if lag else None,
            "queue_max_ms": max(t["w_queue"] for t in ticks), "sound_lost_ms": b["w_lost"], "tokens": b["w_tokens"],
            "stretches": b["w_stretches"], "thread": next((t for t in lines if t.startswith("thread")), None),
            "broke": next((t for t in lines if t.startswith("broke")), None),
        })
    return row


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument("--film", choices=["v1080", "v2160"], required=True)
    ask.add_argument("--apk", required=True, help="the trial's APK, which carries the made-up clips")
    ask.add_argument("--out", required=True)
    ask.add_argument("--order", default="off,on,on,off,off,on,on,off")
    ask.add_argument("--skip-bench", action="store_true")
    a = ask.parse_args()
    os.makedirs(a.out, exist_ok=True)
    with zipfile.ZipFile(a.apk) as apk, open(f"{a.film}.mkv", "wb") as clip:
        clip.write(apk.read(f"assets/clips/{a.film}.mkv"))
    films.main(f"{a.film}.mkv", f"{a.film}-long.mkv", 4)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Films)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    result = {"film": a.film, "abi": shell("getprop ro.product.cpu.abilist").strip(), "sdk": shell("getprop ro.build.version.sdk").strip(),
              "app": re.findall(r"primaryCpuAbi=\S+", shell(f"dumpsys package {APP}"))[:1], "bench": [], "plays": []}

    def save():
        with open(os.path.join(a.out, "result.json"), "w", encoding="utf-8") as out:
            json.dump(result, out, indent=1)

    log = Log(os.path.join(a.out, "bench.log"))
    start(do="prepare")
    print(log.wait(["prepared"], 60) or sys.exit("STOP: the model was not copied"), flush=True)
    log.wait(["left"], 15)  # A start that meets the last one still closing is lost.
    time.sleep(2)
    if not a.skip_bench:
        for priority in (0, 10, 0, 10):
            seen = len(log.lines)
            start(do="bench", priority=priority)
            until = time.time() + 240
            while time.time() < until and not any(t.startswith("benched") for _, t in log.lines[seen:]):
                time.sleep(1)
            said = next((t for _, t in log.lines[seen:] if t.startswith("bench ")), "bench gave nothing in 240 s")
            result["bench"].append(said)
            print(said, flush=True)
            time.sleep(3)
    log.close()
    save()
    for i, on in enumerate(a.order.split(","), 1):
        name = f"{a.film}-{i}-{on}"
        for again in ("", "-again"):
            try:
                row = play(a.film, on == "on", name + again, a.out)
            except Exception as error:
                row = {"play": name + again, "words": on == "on", "problem": type(error).__name__}
            result["plays"].append(row)
            save()
            print(json.dumps(row), flush=True)
            if "problem" not in row and not row["interrupted"]:
                break
        if sum(1 for r in result["plays"][-4:] if "problem" in r or r["interrupted"]) == 4:
            print("STOP: two plays running gave no numbers", flush=True)
            break
    shell(f"am force-stop {APP}")
    log = Log(os.path.join(a.out, "clean.log"))
    start(do="clean")
    print(log.wait(["cleaned"], 30) or "the model was NOT deleted", flush=True)
    log.close()
    os.remove(f"{a.film}.mkv")
    os.remove(f"{a.film}-long.mkv")
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
