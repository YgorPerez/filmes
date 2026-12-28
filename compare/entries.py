"""entries.py list <apk or folder> <out>: one line for each entry (SHA-256, size, name), sorted, without META-INF.
entries.py compare <A> <B> <title>: what differs between two such lists, and how much is equal."""
import hashlib, os, sys, zipfile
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

def read(path):
    rows = (line.rstrip('\n').split('  ', 2) for line in open(path, encoding='utf8'))
    return {name: (sha, int(size)) for sha, size, name in rows}

if sys.argv[1] == 'list':
    rows = sorted((name, hashlib.sha256(data).hexdigest(), len(data)) for name, data in entries(sys.argv[2]))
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
