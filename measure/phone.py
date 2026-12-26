"""Drives the fixture app on the emulator and prints what each version of its JavaScript costs."""
import base64, json, urllib.request, os, re, shutil, statistics, subprocess, sys, time, zipfile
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

NATIVE = dict((l.split() + ['-', 'base'])[:1] + [(l.split() + ['', '', 'base'])[3] if len(l.split()) > 3 else 'base'] for l in open(os.path.join(os.path.dirname(__file__), 'variants.txt')) if l.strip())
def apk(name):
    """The one native app with this version's JavaScript in it."""
    out = f'{APK}/{name}.apk'
    if os.path.exists(out): return out
    raw = out + '.raw'
    with zipfile.ZipFile(f'{APK}/native-{NATIVE.get(name, "base")}.apk') as a, zipfile.ZipFile(raw, 'w') as b:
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
                nodes.append((n.get('text') or n.get('content-desc') or '', n.get('class', ''), b, n.get('content-desc') or '', (' · '.join(w for m in n.iter('node') for w in [m.get('content-desc') or m.get('text')] if w)[:120] or n.get('class', '')) if n.get('focused') == 'true' else ''))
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
    television = bool(find('^Entrar com senha'))
    if television:  # it opens on a QR, and a field is a choice that opens the keyboard
        tap('^Entrar com senha'); time.sleep(4)
        for want, word in (('^Identificador', 'salabruno'), ('^Senha da Casa', 'medida1234')):
            tap(want); time.sleep(3); shot('typing'); adb(f'input text {word}'); time.sleep(1); adb('input keyevent 66'); time.sleep(3); show('typed')
    else:
        for want, word in (('dentificador', 'salabruno'), ('enha', 'medida1234')):
            tap(want, 10, cls='Edit'); time.sleep(2); adb(f'input text {word}'); time.sleep(1); adb('input keyevent 111'); time.sleep(1)
    show('filled'); shot('filled')
    if find(r'^Entrar( na Casa)?$'): tap(r'^Entrar( na Casa)?$'); time.sleep(8); show('after the login'); shot('login')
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
def site(path): return urllib.request.urlopen('http://localhost:5190' + path).read().decode()
def focused(): return next((f for t, c, b, d, f in ui() if f), 'nothing')
DOWN, UP, RIGHT, LEFT = 20, 19, 22, 21
def keys(code, n, gap=.12): return f'for i in $(seq {n}); do input keyevent {code}; sleep {gap}; done'

def tvhome():
    launch(10)
    if find('^Bruno'): tap('^Bruno'); time.sleep(10)

def tvseries(look):
    """Mil Marés on the television: opened, then the remote down its list and up again, and where the focus is."""
    tvhome()
    got = record([('opening', f'am start -a android.intent.action.VIEW -d finder://serie/tt9347401 {PKG} > /dev/null', 14)])
    got['open'] = memory(); print('FOCUS open:', focused(), flush=True)
    if look: show('Mil Marés'); shot('series')
    adb(f'dumpsys gfxinfo {PKG} reset > /dev/null')
    got |= record([('down', keys(DOWN, 40), 2)]); got['down'] |= frames(); print('FOCUS down 40:', focused(), flush=True)
    if look: show('down'); shot('down')
    adb(f'dumpsys gfxinfo {PKG} reset > /dev/null')
    # As fast as one command after another goes: some 20 a second, a finger's hold.
    got |= record([('hold', keys(DOWN, 40, 0), 2)]); print('FOCUS hold 40:', focused(), flush=True)
    if look: shot('hold')
    # Held: Android repeats the key faster than a finger can.
    got |= record([('held', 'input keyevent ' + ' '.join(['20'] * 40), 2)]); got['held'] |= frames(); print('FOCUS held 40:', focused(), flush=True)
    if look: shot('held')
    got |= record([('up', keys(UP, 20), 2)]); print('FOCUS up 20:', focused(), flush=True)
    got['after'] = memory()
    if look:
        shot('up')
        adb('input keyevent 23'); time.sleep(4); show('the pressed card'); shot('pressed'); adb('input keyevent 4'); time.sleep(3); print('FOCUS back:', focused(), flush=True); shot('after-back')
    return got

def tvposters(look):
    """The television's Início: along its first shelves and down them."""
    tvhome(); got = {'open': memory()}; print('FOCUS open:', focused(), flush=True)
    if look: show('Início'); shot('tv-home')
    adb(f'dumpsys gfxinfo {PKG} reset > /dev/null')
    walk = '; '.join([keys(RIGHT, 10), keys(DOWN, 1, .3)] * 6)
    got |= record([('along six shelves', walk, 2)]); got['along six shelves'] |= frames(); got['after'] = memory(); print('FOCUS after:', focused(), flush=True)
    if look: show('after'); shot('tv-shelves')
    s = adb(f'dumpsys meminfo {PKG}'); g = lambda r: int((re.search(r, s) or [0, 0])[1]) / 1024
    got['after'] |= {'Graphics MB': g(r'Graphics:\s+(\d+)'), 'GL mtrack MB': g(r'GL mtrack\s+(\d+)')}
    return got

def queue(look):
    """A title's page is held by the network for 8 s; she goes back and opens Explorar. When does its request leave?"""
    home(); at = find('^Explorar$')
    if look: site('/__asked')
    site('/__hold?ms=8000&path=/api/tv/titulo'); site('/__asked')
    adb(f'am start -a android.intent.action.VIEW -d finder://filme/tt9000601 {PKG}'); time.sleep(1.5)
    adb('input keyevent 4'); time.sleep(.8)
    start = time.time() * 1000; adb(f'input tap {at[0]} {at[1]}'); time.sleep(1.2)
    if look: shot('explorar-2s')
    time.sleep(9)
    if look: shot('explorar-late'); show('Explorar')
    asked = json.loads(site('/__asked')); site('/__hold')
    if look: print('ASKED', [(round(t - start), p) for t, p in asked], flush=True)
    after = [round(t - start) for t, p in asked if t > start and '/titulo' not in p and '/ao-vivo' not in p]
    return {'Explorar': {'first request after the tap': min(after, default=99999), 'requests in the first 3 s': sum(a < 3000 for a in after)}}

VOTES = [0]
def vote(look):
    """The card of a vote under a finger: slow drags that come back, then a pull that votes."""
    home(); all_ = open('/tmp/session').read().split(); session = all_[VOTES[0] % len(all_)]; VOTES[0] += 1
    adb(f'am start -a android.intent.action.VIEW -d finder://sessoes/{session} {PKG}'); time.sleep(7)
    if look: show('the Sessão'); shot('session')
    for label in ('^Votar$', '^Votar neste|^Neste aparelho', '^Começar com Bruno', '^Pular'):
        at = find(label)
        if at: adb(f'input tap {at[0]} {at[1]}'); time.sleep(4)
        if look: show(f'after {label}'); shot('vote-' + re.sub(r'\W', '', label))
    if not find('^(Quero|Topo)'): show('no vote'); shot('missing'); raise SystemExit('the vote did not open')
    adb(f'dumpsys gfxinfo {PKG} reset > /dev/null')
    # 40 points each way: short of the 48 that answer, so the card follows and comes back.
    drag = 'input swipe 540 1000 650 1000 700; sleep 0.7; input swipe 540 1000 430 1000 700; sleep 0.7; ' * 4
    got = record([('eight drags', drag + 'true', 1)]); got['eight drags'] |= frames()
    if look: shot('vote-dragged')
    adb(f'dumpsys gfxinfo {PKG} reset > /dev/null')
    got |= record([('a vote', 'input swipe 540 1000 1000 1000 250', 3)]); got['a vote'] |= frames()
    if look: show('after a vote'); shot('voted')
    print('titles', next((t for t, *_ in ui() if t.startswith('Título ')), '?'), flush=True)
    return got

def zoom(look):
    """The poster over the whole screen: opened, closer by two taps, and left by Back."""
    home(); adb(f'am start -a android.intent.action.VIEW -d finder://filme/tt9000601 {PKG}'); time.sleep(8)
    at = find('^Ampliar o pôster')
    if not at: show('no poster'); shot('missing'); raise SystemExit('no poster')
    got = record([('the poster opens', f'input tap {at[0]} {at[1]}', 3)])
    if look: show('poster'); shot('poster')
    got |= record([('two taps', 'input tap 540 1100; sleep 0.08; input tap 540 1100', 2)])
    if look: shot('poster-closer')
    got |= record([('a finger along it', 'input swipe 540 1100 300 800 600', 1)])
    if look: shot('poster-moved')
    adb('input keyevent 4'); time.sleep(2); print('back on the title:', bool(find('^Ampliar o pôster')), flush=True)
    if look: shot('poster-left')
    return got
def start(look):
    """A cold start, to the choice of a profile: what the libraries in the file cost before anyone uses them."""
    adb(f'am force-stop {PKG}'); time.sleep(2)
    script = f'atrace --async_start -b 200000 -c sched gfx view am > /dev/null; am start -W -n $(cmd package resolve-activity --brief {PKG} | tail -1) | grep -E "TotalTime"; sleep 6'
    said = adb(script); adb('atrace --async_stop > /data/local/tmp/t.txt'); sh('adb', 'pull', '/data/local/tmp/t.txt', '/tmp/t.txt')
    p = pid(); marks, fr, runs, names = T.parse('/tmp/t.txt', p); first = min(s for v in runs.values() for s, e in v)
    n = T.between((marks, fr, runs, names), p, first, first + 6)
    return {'start': {'first picture': int(re.search(r'TotalTime: (\d+)', said)[1]), 'busy until': n['busy until'], 'JS thread': n['JS thread'], 'UI thread': n['UI thread']}, 'at rest': memory()}
SCENARIOS = {'start': start, 'tvseries': tvseries, 'tvposters': tvposters, 'queue': queue, 'vote': vote, 'zoom': zoom, 'looks': looks, 'series': series, 'pages': pages}

if __name__ == '__main__':
    what, variants = sys.argv[1], sys.argv[2].split(',')
    runs = int(os.environ.get('RUNS', 5))
    adb('settings put global hidden_api_policy 1'); sh('adb', 'reverse', 'tcp:5182', 'tcp:5190'); sh('adb', 'reverse', 'tcp:5181', 'tcp:5181')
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
