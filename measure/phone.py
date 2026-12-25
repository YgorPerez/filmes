"""Drives the fixture app on the emulator and prints what each version of its JavaScript costs."""
import base64, os, re, shutil, statistics, subprocess, sys, time, zipfile
import xml.etree.ElementTree as X
sys.path.insert(0, os.path.dirname(__file__))
import trace as T
PKG = 'cloud.temestudo.finder.fixture'
HOME = os.path.expanduser('~'); JS = f'{HOME}/measure-js'; APK = f'{HOME}/measure-apk'
SDK = os.environ['ANDROID_HOME']
TOOLS = f'{SDK}/build-tools/' + sorted(os.listdir(f'{SDK}/build-tools'), key=lambda v: [int(x) if x.isdigit() else 0 for x in v.split('.')])[-1]

def sh(*a, check=True, **k):
    r = subprocess.run(a, capture_output=True, text=True, errors='replace', **k)
    if check and r.returncode: raise SystemExit(f'{a}: {r.stdout[-800:]}{r.stderr[-800:]}')
    return r.stdout
def adb(cmd, check=False): return sh('adb', 'shell', cmd, check=check)

def apk(name):
    """The one native app with this version's JavaScript in it."""
    out = f'{APK}/{name}.apk'
    if os.path.exists(out): return out
    raw = out + '.raw'
    with zipfile.ZipFile(f'{APK}/base.apk') as a, zipfile.ZipFile(raw, 'w') as b:
        for i in a.infolist():
            if i.filename.startswith('META-INF/') and i.filename.endswith(('.RSA', '.SF', '.MF')): continue
            data = open(f'{JS}/{name}.hbc', 'rb').read() if i.filename == 'assets/index.android.bundle' else a.read(i)
            b.writestr(zipfile.ZipInfo(i.filename), data, compress_type=i.compress_type)
    sh(f'{TOOLS}/zipalign', '-f', '-P', '16', '4', raw, out + '.al'); os.remove(raw)
    sh(f'{TOOLS}/apksigner', 'sign', '--ks', f'{APK}/throwaway.keystore', '--ks-pass', 'pass:measure', '--out', out, out + '.al')
    os.remove(out + '.al')
    return out

def ui():
    for _ in range(6):
        adb('rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml')
        s = sh('adb', 'exec-out', 'cat /data/local/tmp/ui.xml', check=False)
        if '<hierarchy' in s:
            nodes = []
            for n in X.fromstring(s[s.index('<?xml'):] if '<?xml' in s else s).iter('node'):
                b = [int(v) for v in re.findall(r'\d+', n.get('bounds', '')) ]
                nodes.append((n.get('text') or n.get('content-desc') or '', n.get('class', ''), b, n.get('content-desc') or '', n.get('resource-id') or ''))
            return nodes
        time.sleep(1)
    return []
def show(title):
    seen = [f'{t[:50]}' + (f'<{c.split(".")[-1]}>' if 'Edit' in c else '') for t, c, b, d, r in ui() if t or 'Edit' in c]
    print(f'-- {title}:', ' | '.join(seen)[:1500], flush=True)
def shot(title):
    p = subprocess.run('adb exec-out screencap -p | convert - -resize 300x -quality 55 jpg:- | base64 -w0', shell=True, capture_output=True, text=True).stdout
    print(f'SHOT {title} {p}', flush=True)
def find(pattern, cls=''):
    for t, c, b, d, r in ui():
        if (re.search(pattern, t) or re.search(pattern, d)) and cls in c and len(b) == 4 and b[2] > b[0]: return ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
def tap(pattern, wait=30, cls=''):
    end = time.time() + wait
    while time.time() < end:
        at = find(pattern, cls)
        if at: adb(f'input tap {at[0]} {at[1]}'); return at
        time.sleep(.5)
    show(f'no {pattern}'); shot('missing'); raise SystemExit(f'no {pattern} on the screen')

def install(name):
    sh('adb', 'install', '-r', apk(name))
    adb(f'cmd package compile -m speed -f {PKG}')
def launch(wait=12):
    adb(f'am force-stop {PKG}'); time.sleep(1)
    adb(f'monkey -p {PKG} -c android.intent.category.LAUNCHER 1'); time.sleep(wait)
def pid(): return int(adb(f'pidof {PKG}').split()[0])

def record(steps):
    """steps: [(name, shell command, seconds)] in one trace. Gives {name: numbers}."""
    script = '; '.join(f'echo "C|1|mark_{n}|1" > /sys/kernel/tracing/trace_marker; {c}; sleep {s}' for n, c, s in steps)
    adb('atrace --async_start -b 200000 -c sched gfx view am > /dev/null')
    adb(script + '; echo "C|1|mark_end|1" > /sys/kernel/tracing/trace_marker')
    adb('atrace --async_stop > /data/local/tmp/t.txt'); sh('adb', 'pull', '/data/local/tmp/t.txt', '/tmp/t.txt')
    p = pid(); parsed = T.parse('/tmp/t.txt', p); marks = parsed[0]
    if [n for _, n in marks] != [n for n, _, _ in steps] + ['end']: print('marks', marks, 'size', os.path.getsize('/tmp/t.txt'))
    return {n: T.between(parsed, p, t, marks[i + 1][0]) for i, (t, n) in enumerate(marks[:-1])}
def memory():
    s = adb(f'dumpsys meminfo {PKG}')
    g = lambda r: int((re.search(r, s) or [0, 0])[1])
    return {'PSS MB': g(r'TOTAL PSS:\s+(\d+)') / 1024, 'Java heap MB': g(r'Java Heap:\s+(\d+)') / 1024, 'native heap MB': g(r'Native Heap:\s+(\d+)') / 1024, 'views': g(r'\bViews:\s+(\d+)')}
def frames():
    s = adb(f'dumpsys gfxinfo {PKG}'); g = lambda r: float((re.search(r, s) or [0, 0])[1])
    return {'frames': g(r'Total frames rendered: (\d+)'), 'janky %': g(r'Janky frames: \d+ \(([\d.]+)%'), 'p50 ms': g(r'50th percentile: (\d+)'), 'p90 ms': g(r'90th percentile: (\d+)'), 'p99 ms': g(r'99th percentile: (\d+)')}

def table(rows, title):
    """rows: {variant: [ {step: {number: value}} ]}"""
    print(f'\n### {title} (GitHub runner, no GPU): median (lowest–highest) of cold runs')
    names = list(rows)
    steps = list(dict.fromkeys(s for v in rows.values() for r in v for s in r))
    for s in steps:
        for k in list(dict.fromkeys(k for v in rows.values() for r in v for k in r.get(s, {}))):
            cells = []
            for n in names:
                v = [r[s][k] for r in rows[n] if k in r.get(s, {})]
                cells.append(f'{n} {statistics.median(v):.0f} ({min(v):.0f}–{max(v):.0f}) n={len(v)}' if v else f'{n} –')
            print(f'{s} · {k}: ' + ' → '.join(cells))
    sys.stdout.flush()

def sign_in(first):
    install(first); launch(15); show('first screen'); shot('first')
    # The Casa's login, then Bruno's profile. What each screen said is in the log.
    if find('Entrar com senha'): tap('Entrar com senha')
    for want, word in (('dentificador', 'salabruno'), ('enha', 'medida1234')):
        tap(want, cls='Edit'); time.sleep(1); adb(f'input text {word}'); time.sleep(1)
    adb('input keyevent 111'); time.sleep(1); show('filled')
    tap(r'^Entrar( na Casa)?$'); time.sleep(8); show('after the login'); shot('login')
    if find('^Bruno'): tap('^Bruno'); time.sleep(10); show('after the profile'); shot('profile')
    launch(12); show('the app again'); shot('home')

if __name__ == '__main__':
    what, variants = sys.argv[1], sys.argv[2].split(',')
    runs = int(os.environ.get('RUNS', 5))
    adb('settings put global hidden_api_policy 1'); sh('adb', 'reverse', 'tcp:5182', 'tcp:5182'); sh('adb', 'reverse', 'tcp:5181', 'tcp:5181')
    if what == 'learn':
        sign_in(variants[0])
        adb(f'am start -a android.intent.action.VIEW -d finder://serie/tt9347401 {PKG}'); time.sleep(25); show('Mil Marés'); shot('series'); print(memory())
        adb('input swipe 540 1700 540 600 150'); time.sleep(3); shot('scrolled')
        adb(f'dumpsys activity top | grep -c "EpisodeCard\\|ReactViewGroup"')
        print(record([('scroll', 'input swipe 540 1700 540 600 150', 2)]))
        print(sh('bash', '-c', "grep -oE 'next_comm=.* next_pid' /tmp/t.txt | sort | uniq -c | sort -rn | head -30; head -20 /tmp/t.txt; ls -l /tmp/t.txt"))
