"""What an atrace says of the app: its frames on the UI thread, and how long each thread ran, from each mark on."""
import re, collections
LINE = re.compile(r'^\s*(.+)-(\d+)\s+(?:\(\s*([\d-]+)\)\s+)?\[(\d+)\]\s+\S+\s+([\d.]+): (\w+): (.*)$')
SWITCH = re.compile(r'prev_comm=(.*) prev_pid=(\d+) .*==> next_comm=(.*) next_pid=(\d+) ')

def parse(path, pid):
    """marks [(t, name)], frames [(start, end)], runs {thread: [(start, end)]}"""
    marks, frames, runs = [], [], collections.defaultdict(list)
    on, depth, names = {}, [], {}
    threads = set()
    for line in open(path, encoding='utf-8', errors='replace'):
        m = LINE.match(line)
        if not m: continue
        comm, tid, tgid, _cpu, t, kind, rest = m.groups()
        tid, t = int(tid), float(t)
        if tgid and tgid.lstrip('-').isdigit() and int(tgid) == pid:
            threads.add(tid); names.setdefault(tid, comm.strip())
        if kind == 'sched_switch':
            s = SWITCH.search(rest)
            if not s: continue
            prev, nxt = int(s[2]), int(s[4])
            names[prev] = s[1]; names[nxt] = s[3]
            if prev in on: runs[prev].append((on.pop(prev), t))
            on[nxt] = t
        elif kind == 'tracing_mark_write':
            if rest.startswith('C|1|mark_'): marks.append((t, rest.split('|')[2][5:]))
            elif tid == pid:
                if rest.startswith('B|'): depth.append((t, rest.split('|', 2)[2]))
                elif rest.startswith('E') and depth:
                    start, name = depth.pop()
                    if name.startswith('Choreographer#doFrame'): frames.append((start, t))
    return marks, frames, {k: v for k, v in runs.items() if k in threads or k == pid}, names

def cpu(slices, a, b): return sum(max(0, min(e, b) - max(s, a)) for s, e in slices) * 1000

def between(parsed, pid, a, b):
    """From the mark at a to b: ms."""
    marks, frames, runs, names = parsed
    js = [t for t in runs if re.match(r'mqt_(v_)?js', names.get(t, ''))]
    render = [t for t in runs if names.get(t, '') == 'RenderThread']
    all_js = [s for t in js for s in runs[t]]
    ui = runs.get(pid, [])
    inside = [(e - s) * 1000 for s, e in frames if a <= s < b]
    # Busy until: the last 100 ms in which the UI and JS threads together ran 30 ms or more.
    busy, t = 0, a
    while t < b:
        if cpu(ui, t, t + .1) + cpu(all_js, t, t + .1) >= 30: busy = (t + .1 - a) * 1000
        t += .1
    return {'busy until': busy, 'JS thread': cpu(all_js, a, b), 'UI thread': cpu(ui, a, b),
            'render thread': cpu([s for t in render for s in runs[t]], a, b),
            'longest UI frame': max(inside, default=0), 'UI frames over 100 ms': sum(f > 100 for f in inside),
            'UI frames': len(inside), 'all UI frames': sum(inside)}
