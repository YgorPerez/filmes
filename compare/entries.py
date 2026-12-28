"""entries.py table <A> <B>: what differs in the built server/index.mjs, by kind, and whether anything else does.
entries.py list <apk or folder> <out>: one line for each entry (SHA-256, size, name), sorted, without META-INF.
entries.py compare <A> <B> <title>: what differs between two such lists, and how much is equal."""
import base64, difflib, hashlib, os, re, sys, zipfile
from collections import Counter

def entries(path):
    if os.path.isdir(path):
        for folder, _, names in os.walk(path):
            for name in names:
                full = os.path.join(folder, name)
                yield os.path.relpath(full, path).replace(os.sep, '/'), open(full, 'rb').read()
    else:
        with zipfile.ZipFile(path) as apk:
            for info in apk.infolist():
                if not info.is_dir() and not info.filename.startswith('META-INF/'):
                    yield info.filename, apk.read(info)

# The site's build names a file by its content, so one change renames every file that loads it.
HASH = re.compile(rb'(?<=-)[A-Za-z0-9_-]{8}(?=\.(?:js|mjs|css|map|json|webp|png|svg|woff2|wasm)\b)')
IDS = re.compile(rb'\d{4}-\d\d-\d\dT[\d:.]+Z')
# The table of the site's files in the built server: a block each, in the order of their hashes.
# An etag is a file's size and SHA-1, and each of those files is compared by itself: its size stays.
BLOCK = re.compile(rb'^\t"/[^"\n]*": \{\n(?:\t\t[^\n]*\n)+\t\},?\n', re.M)
ETAG = re.compile(rb'(?<="etag": "\\")([0-9a-f]+)-[A-Za-z0-9+/=]+(?=\\"")')
SERVER = 'frontend/.output/server/index.mjs'

def steady(data, build, times=True):
    """A file of the site without what is new in every build."""
    data = HASH.sub(b'<hash>', data).replace(build, b'<build>')
    if times: data = IDS.sub(b'<new>', data)
    return re.sub(rb'\d{8}\.\d{6}-[0-9a-f]{9}', b'<release>', data)

def server(data, build):
    """The built server: its code as it is, in its order, and then the table, sorted."""
    blocks = sorted(ETAG.sub(rb'\1-<etag>', steady(one.rstrip(b',\n'), build)) for one in BLOCK.findall(data))
    return steady(BLOCK.sub(b'', data), build, times=False) + b'\n'.join(blocks)

def build_of(rows):
    return next((m.group(1) for _, data in rows for m in [re.search(rb'"data-build": "([a-z0-9]+)"', data)] if m), b'<none>')

def plain(rows):
    rows = list(rows)
    # The id of this build, which the page, its service worker and the About page say.
    build = build_of(rows)
    seen = {}
    for name, data in rows:
        if not name.startswith('frontend/.output/'):
            seen.setdefault(name, []).append(data)
            continue
        data = server(data, build) if name == SERVER else steady(data, build)
        name = HASH.sub(b'<hash>', name.encode()).decode()
        seen.setdefault(name, []).append(data)
    for name, all_of in seen.items():
        for n, data in enumerate(sorted(all_of)):
            yield name + (f' #{n + 1}' if len(all_of) > 1 else ''), data

def read(path):
    rows = (line.rstrip('\n').split('  ', 2) for line in open(path, encoding='utf8'))
    return {name: (sha, int(size)) for sha, size, name in rows}

def table(a, b):
    raw, bare = [], []
    for folder in (a, b):
        rows = dict(entries(folder)); data = rows[SERVER]; build = build_of(rows.items()); raw.append(data); bare.append(server(data, build))
        blocks = BLOCK.findall(data); wrong = 0
        for block in blocks:
            path = re.search(rb'"path": "\.\./([^"]+)"', block).group(1).decode(); said = re.search(rb'"etag": "\\"([^\\]+)', block).group(1)
            file = rows.get('frontend/.output/' + path, b'')
            wrong += said != b'%x-%s' % (len(file), base64.b64encode(hashlib.sha1(file).digest())[:27])
        print(f'  server/index.mjs of {os.path.basename(folder)}: {len(blocks)} files of the site in its table, {wrong} whose etag is not that of the file')
        if not blocks or wrong: print('RESULT server/index.mjs: THE TABLE DOES NOT MATCH THE FILES')
    kinds = {'etag of a file of the site': ETAG, 'time of the build': IDS, 'hash in the name of a file': HASH, 'commit and time of the release': re.compile(rb'\d{8}\.\d{6}-[0-9a-f]{9}')}
    for kind, pattern in kinds.items():
        one, other = (set(m.group(0) for m in pattern.finditer(data)) for data in raw)
        print(f'  {kind}: {len(one - other)} only in A, {len(other - one)} only in B')
    if bare[0] == bare[1]: return print('RESULT server/index.mjs: only the kinds above differ; its code and the rest of the table are equal')
    print('RESULT server/index.mjs: MORE THAN THE USUAL DIFFERS')
    lines = [line for line in difflib.unified_diff(*(one.decode('utf8', 'replace').split('\n') for one in bare), 'A', 'B', lineterm='', n=0)]
    for line in lines[:120]: print('   ', line[:300])
    if len(lines) > 120: print(f'CUT: {len(lines) - 120} more lines of this difference are not shown')

if sys.argv[1] == 'table': table(sys.argv[2], sys.argv[3])
elif sys.argv[1] in ('list', 'plain'):
    found = entries(sys.argv[2])
    found = plain(found) if sys.argv[1] == 'plain' else found
    rows = sorted((name, hashlib.sha256(data).hexdigest(), len(data)) for name, data in found)
    with open(sys.argv[3], 'w', encoding='utf8', newline='\n') as out:
        out.writelines(f'{sha}  {size}  {name}\n' for name, sha, size in rows)
    print(f'{len(rows)} entries, the list itself is {hashlib.sha256(open(sys.argv[3], "rb").read()).hexdigest()}')
else:
    a, b, title = read(sys.argv[2]), read(sys.argv[3]), sys.argv[4]
    changed = sorted(n for n in a.keys() & b.keys() if a[n][0] != b[n][0])
    gone, new = sorted(a.keys() - b.keys()), sorted(b.keys() - a.keys())
    print(f'RESULT {title}: {len(a.keys() & b.keys()) - len(changed)} equal, {len(changed)} differ, {len(gone)} only in A, {len(new)} only in B')
    for name in changed[:200]:
        print(f'  differs  {name}  A {a[name][0][:16]} {a[name][1]}  B {b[name][0][:16]} {b[name][1]}')
    for name in gone[:200]: print(f'  only in A  {name}')
    for name in new[:200]: print(f'  only in B  {name}')
    if max(len(changed), len(gone), len(new)) > 200: print('CUT: more than 200 names of a kind, and only the first 200 are above')
    if len(changed) + len(gone) + len(new) > 200:
        print('  by folder:', Counter('/'.join(n.split('/')[:3]) for n in changed + gone + new).most_common(30))
