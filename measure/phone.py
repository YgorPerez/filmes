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
    import io
    from PIL import Image
    raw = subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout
    try: image = Image.open(io.BytesIO(raw)).convert('RGB')
    except Exception as e: print('no picture', title, e); return
    image.thumbnail((540, 540 * 3)); out = io.BytesIO(); image.save(out, 'JPEG', quality=50)
    print(f'SHOT {title} {base64.b64encode(out.getvalue()).decode()}', flush=True)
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
    if find('^Bruno'): return  # the login of an earlier walk is still there
    for want, word in (('dentificador', 'salabruno'), ('enha', 'medida1234')):
        tap(want, cls='Edit'); time.sleep(1); adb(f'input text {word}'); time.sleep(1)
    adb('input keyevent 111'); time.sleep(1); show('filled')
    tap(r'^Entrar( na Casa)?$'); time.sleep(8); show('after the login'); shot('login')
    if find('^Bruno'): tap('^Bruno'); time.sleep(10); show('after the profile'); shot('profile')
    launch(12); show('the app again'); shot('home')

def home():
    """A cold start, up to Bruno's Início, at rest."""
    launch(8); tap('^Bruno'); time.sleep(8)

def series(look):
    """Mil Marés, 1,180 Episódios: opened from Início, then ten flings down its list."""
    home()
    got = record([('opening', f'am start -a android.intent.action.VIEW -d finder://serie/tt9347401 {PKG} > /dev/null', 14)])
    got['open'] = memory()
    if look: show('Mil Marés'); shot('series')
    adb(f'dumpsys gfxinfo {PKG} reset > /dev/null')
    fling = 'input swipe 540 1800 540 500 120; sleep 0.6; ' * 10
    got |= record([('ten flings', fling + 'true', 2)])
    got['ten flings'] |= frames()
    got['after the flings'] = memory()
    if look: show('after the flings'); shot('flung')
    return got

def pages(look):
    """The tabs, twice, a title and back to Início."""
    home()
    at = {t: find(f'^{t}$') for t in ('Início', 'Explorar', 'Sessões', 'Você')}
    if not all(at.values()): show('no tabs'); shot('missing'); raise SystemExit('no tabs')
    go = lambda t: f'input tap {at[t][0]} {at[t][1]}'
    tour = ['Explorar', 'Sessões', 'Você', 'Início']
    steps = [(f'{t}_first'.replace('ç','c').replace('ê','e').replace('õ','o').replace('í','i'), go(t), 4) for t in tour]
    steps += [(f'{t}_again'.replace('ç','c').replace('ê','e').replace('õ','o').replace('í','i'), go(t), 3) for t in tour]
    got = record(steps)
    got |= record([('title', f'am start -a android.intent.action.VIEW -d finder://filme/tt9000601 {PKG} > /dev/null', 6)])
    if look: show('a title'); shot('title')
    got |= record([('back_to_inicio', 'input keyevent 4', 4)])
    if look: show('back on Início'); shot('back')
    return got

def looks(first):
    """Nothing timed: how the long page looks, still, in a fling, jumped, on its side and with large text."""
    if not first: return {}
    home()
    adb(f'am start -a android.intent.action.VIEW -d finder://serie/tt9347401 {PKG}'); time.sleep(8); shot('open')
    for n in range(3): adb('input swipe 540 1800 540 500 120')
    shot('in-a-fling'); time.sleep(2); shot('after-flings'); show('after flings')
    for n in range(12): adb('input swipe 540 500 540 1900 100')
    time.sleep(2); shot('back-up')
    at = find('Escolher episódio')
    if at: adb(f'input tap {at[0]} {at[1]}'); time.sleep(3); shot('jumped'); show('jumped')
    adb('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); time.sleep(4); shot('on-its-side')
    adb('settings put system user_rotation 0'); time.sleep(3); shot('upright-again')
    adb('settings put system font_scale 1.6'); time.sleep(5); shot('large-text')
    for n in range(4): adb('input swipe 540 1800 540 600 150')
    time.sleep(2); shot('large-text-down'); adb('settings put system font_scale 1.0')
    return {}
SCENARIOS = {'looks': looks, 'series': series, 'pages': pages}

if __name__ == '__main__':
    what, variants = sys.argv[1], sys.argv[2].split(',')
    runs = int(os.environ.get('RUNS', 5))
    adb('settings put global hidden_api_policy 1'); sh('adb', 'reverse', 'tcp:5182', 'tcp:5182'); sh('adb', 'reverse', 'tcp:5181', 'tcp:5181')
    names = variants
    sign_in(names[0])
    rows = {n: [] for n in names}
    for run in range(runs + 1):  # the first run of each warms its caches and is thrown away
        for name in (names if run % 2 else names[::-1]):
            install(name)
            try: got = SCENARIOS[what](run == 0)
            except SystemExit as e: print(name, run, 'failed:', e, flush=True); continue
            print('RAW', name, run, {k: {a: round(b) for a, b in v.items()} for k, v in got.items()}, flush=True)
            if run: rows[name].append(got)
    table(rows, what)
