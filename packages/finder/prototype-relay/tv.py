# Throwaway (#4925): what a real Cast receiver plays from the LAN, with no account. TV=<ip> python tv.py <http://LAN:port/secret> [status|finder|formats|third|stop]
# Muted clips only. Leaves the TV by STOP, and only takes it when nothing is cast.
import json, os, socket, ssl, struct, sys, time
from pychromecast.generated import cast_channel_pb2 as pb
R = 'urn:x-cast:com.google.cast.'
class Cast:
    def __init__(s, ip):
        x = ssl.create_default_context(); x.check_hostname = False; x.verify_mode = ssl.CERT_NONE
        s.s = x.wrap_socket(socket.create_connection((ip, 8009), 5)); s.n = 0; s.buf = b''
        s.connect('receiver-0')
    def send(s, to, ns, d):
        m = pb.CastMessage(); m.protocol_version = 0; m.source_id = 'sender-4925'; m.destination_id = to; m.namespace = ns; m.payload_type = 0; m.payload_utf8 = json.dumps(d)
        b = m.SerializeToString(); s.s.sendall(struct.pack('>I', len(b)) + b)
    def connect(s, to): s.send(to, R + 'tp.connection', {'type': 'CONNECT'})
    def ask(s, to, ns, d): s.n += 1; s.send(to, ns, {**d, 'requestId': s.n}); return s.n
    def frames(s, seconds):
        end = time.time() + seconds
        while time.time() < end:
            while len(s.buf) < 4 or len(s.buf) < 4 + struct.unpack('>I', s.buf[:4])[0]:
                s.s.settimeout(max(.05, end - time.time()))
                try: got = s.s.recv(65536)
                except (TimeoutError, ssl.SSLWantReadError): return
                if not got: raise EOFError
                s.buf += got
            n = struct.unpack('>I', s.buf[:4])[0]; m = pb.CastMessage(); m.ParseFromString(s.buf[4:4 + n]); s.buf = s.buf[4 + n:]
            d = json.loads(m.payload_utf8 or '{}')
            if d.get('type') == 'PING': s.send(m.source_id, R + 'tp.heartbeat', {'type': 'PONG'}); continue
            yield m.namespace, d
    def apps(s):
        n = s.ask('receiver-0', R + 'receiver', {'type': 'GET_STATUS'})
        for _, d in s.frames(5):
            if d.get('requestId') == n: return d['status'].get('applications', [])
        raise SystemExit('no status')
    def launch(s, app):
        n = s.ask('receiver-0', R + 'receiver', {'type': 'LAUNCH', 'appId': app})
        for _, d in s.frames(25):
            if 'ERROR' in d.get('type', ''): raise SystemExit(d)
            for a in d.get('status', {}).get('applications', []) if isinstance(d.get('status'), dict) else []:
                if a['appId'] == app and a.get('transportId'): s.connect(a['transportId']); return a
        raise SystemExit('not launched')
    def stop(s):
        for a in s.apps():
            if not a.get('isIdleScreen'): s.ask('receiver-0', R + 'receiver', {'type': 'STOP', 'sessionId': a['sessionId']})
        time.sleep(2)
t0 = time.time()
def log(*a): print('%6.2fs' % (time.time() - t0), *a, flush=True)
def load(c, a, url, kind, seconds, hls=False):
    t = time.time(); first = None; last = None
    media = {'contentId': url, 'contentType': kind, 'streamType': 'BUFFERED'}
    c.ask(a['transportId'], R + 'media', {'type': 'LOAD', 'media': media, 'autoplay': True})
    asked = 0
    while time.time() - t < seconds:
        if time.time() - asked > 1: asked = time.time(); c.ask(a['transportId'], R + 'media', {'type': 'GET_STATUS'})
        for ns, d in c.frames(.5):
            if d.get('type') in ('LOAD_FAILED', 'LOAD_CANCELLED', 'ERROR', 'INVALID_REQUEST'): log('  ', json.dumps(d)[:300]); last = d['type']
            for m in d.get('status', []) if d.get('type') == 'MEDIA_STATUS' else []:
                if m.get('playerState') == 'PLAYING' and first is None and m.get('currentTime', 0) > 0: first = time.time() - t
                last = (m.get('playerState'), round(m.get('currentTime', 0), 1), m.get('idleReason'), m.get('videoInfo'))
        if last == 'LOAD_FAILED': break
    log(url.rsplit('/', 1)[1], 'cors' if '/cors/' in url else 'no-cors', 'first PLAYING', first and round(first, 2), 'last', last)
def main():
    base, what = sys.argv[1], sys.argv[2]
    c = Cast(os.environ['TV']); apps = c.apps()
    log('on the TV:', [(a['appId'], a.get('displayName')) for a in apps])
    if what == 'status': return
    if what == 'stop': return c.stop()
    if [a for a in apps if not a.get('isIdleScreen')]: raise SystemExit('TV busy, nothing sent')
    c.ask('receiver-0', R + 'receiver', {'type': 'GET_STATUS'})
    try:
        if what == 'formats':
            a = c.launch('CC1AD845'); log('Default Media Receiver up')
            load(c, a, base + '/clip.mp4', 'video/mp4', 12)
            load(c, a, base + '/hls.m3u8', 'application/x-mpegurl', 8)
            load(c, a, base + '/cors/hls.m3u8', 'application/x-mpegurl', 10)
            for f in ('clip', 'hevc10', 'h264_ac3', 'h264_eac3', 'h264_dca'): load(c, a, f'{base}/{f}.mkv', 'video/x-matroska', 8)
            load(c, a, base + '/hevc10.mp4', 'video/mp4', 8)
        if what == 'finder':
            a = c.launch('1757CE0E'); log('Finder up', [n['name'] for n in a['namespaces']])
            time.sleep(3); load(c, a, base + '/clip.mp4', 'video/mp4', 12)
        if what == 'third':
            a = c.launch('84912283'); log('DashCast up'); time.sleep(2)
            for f in ('cors/clip.mp4', 'cors/hls.m3u8'):
                c.send(a['transportId'], 'urn:x-cast:es.offd.dashcast', {'url': f'https://shaka-project.github.io/shaka-player-release/demo/#asset={base}/{f};play', 'force': False})
                log('asked for', f)
                for ns, d in c.frames(22): log(ns.split('.')[-1], json.dumps(d)[:160])
    finally:
        c.stop(); log('left; on the TV:', [x['appId'] for x in c.apps()])
main()
