"""entries.py list <apk or folder> <out>: one line for each entry (SHA-256, size, name), sorted, without META-INF.
entries.py compare <A> <B> <title>: what differs between two such lists, and how much is equal."""
import hashlib, os, re, sys, zipfile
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
IDS = re.compile(rb'\d{4}-\d\d-\d\dT[\d:.]+Z|(?<="mtime":")[^"]+|(?<="etag":")(?:[^"\\\\]|\\\\.)+')

def plain(rows):
    rows = list(rows)
    # The id of this build, which the page, its service worker and the About page say.
    build = next((m.group(1) for _, data in rows for m in [re.search(rb'"data-build": "([a-z0-9]+)"', data)] if m), b'<none>')
    seen = {}
    for name, data in rows:
        if not name.startswith('frontend/.output/'):
            seen.setdefault(name, []).append(data)
            continue
        name = HASH.sub(b'<hash>', name.encode()).decode()
        data = IDS.sub(b'<new>', HASH.sub(b'<hash>', data)).replace(build, b'<build>')
        data = re.sub(rb'\d{8}\.\d{6}-[0-9a-f]{9}', b'<release>', data)
        # The table of the site's files is in the order of their hashes.
        if name.endswith('/server/index.mjs'): data = b'\n'.join(sorted(data.split(b'\n')))
        seen.setdefault(name, []).append(data)
    for name, all_of in seen.items():
        for n, data in enumerate(sorted(all_of)):
            yield name + (f' #{n + 1}' if len(all_of) > 1 else ''), data

def read(path):
    rows = (line.rstrip('\n').split('  ', 2) for line in open(path, encoding='utf8'))
    return {name: (sha, int(size)) for sha, size, name in rows}

if sys.argv[1] in ('list', 'plain'):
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
    if len(changed) + len(gone) + len(new) > 200:
        print('  by folder:', Counter('/'.join(n.split('/')[:3]) for n in changed + gone + new).most_common(30))
