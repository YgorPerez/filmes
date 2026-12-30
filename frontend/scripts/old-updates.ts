/** For how long the site's old files stay on the VPS (#5526): the assets of a
 * version no longer in use, and the updates of a runtime version. */
export const KEPT_DAYS = 14

/** Deletes the updates of the runtime versions nobody needs (#5526). A folder
 * stays while an APK on the server carries its runtime version, while it has a
 * rollback, for `KEPT_DAYS` after its last update, and while the access log has
 * a download from it: the log keeps the same 14 days. An app of a deleted
 * runtime version hears that there is no update and goes on with the one it has.
 *
 * What it cannot read may be in use: then it deletes nothing. The publication
 * is over by now, so it always ends well. The log of the workflow is public: it
 * says counts and the kind of a failure, never a line of the access log. */
const PROGRAM = String.raw`import gzip, os, re, shutil, sys, time, zipfile
updates, android, logs, days = sys.argv[1:]
since = time.time() - int(days) * 86400
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
CODE = re.compile(r"[1-9][0-9]*")
DOWNLOAD = re.compile(rb"/app/atualizacao/arquivos/([^/\s]+)/")

class Unknown(Exception):
    pass

def runtime_of(apk):
    with zipfile.ZipFile(apk) as files:
        if "assets/fingerprint" not in files.namelist():
            return None
        return files.read("assets/fingerprint").decode("ascii").strip()

def carried():
    folders = [f for f in os.listdir(android) if not os.path.islink(os.path.join(android, f)) and os.path.isdir(os.path.join(android, f))]
    for channel in ("teste", "estavel"):
        release = os.readlink(os.path.join(android, channel))
        if not CODE.fullmatch(release) or release not in folders:
            raise Unknown("a channel does not point to a release")
    found = set()
    for folder in folders:
        apks = [f for f in os.listdir(os.path.join(android, folder)) if f.endswith(".apk")]
        runtimes = [runtime_of(os.path.join(android, folder, apk)) for apk in apks]
        # An APK from before the updates has none; a release always has.
        if CODE.fullmatch(folder) and not (runtimes and all(r and NAME.fullmatch(r) for r in runtimes)):
            raise Unknown("a release does not say its runtime version")
        found.update(runtimes)
    return found

def downloaded():
    names = [f for f in os.listdir(logs) if f.startswith("access.log")]
    if "access.log" not in names:
        raise Unknown("there is no access log")
    found = set()
    for name in names:
        path = os.path.join(logs, name)
        if os.path.getmtime(path) < since:
            continue
        with (gzip.open if name.endswith(".gz") else open)(path, "rb") as lines:
            for line in lines:
                if b"/app/atualizacao/arquivos/" in line:
                    found.update(m.decode("ascii", "replace") for m in DOWNLOAD.findall(line))
    return found

def old():
    for name in os.listdir(updates):
        folder = os.path.join(updates, name)
        current = os.path.join(folder, "current")
        if name == "maps" or not NAME.fullmatch(name) or not os.path.isfile(current):
            continue
        if os.path.getmtime(current) < since and not os.path.lexists(os.path.join(folder, "rollback")):
            yield name

def unused():
    left = set(old())
    if left:
        left -= carried()
    if left:
        left -= downloaded()
    return sorted(left)

try:
    going = unused()
except Exception as error:
    why = str(error) if isinstance(error, Unknown) else type(error).__name__
    print(f"Old app updates: nothing deleted, could not tell what is in use ({why}).")
    sys.exit()
try:
    # Out of their address whole, so that no app finds half of one. What a run
    # that died renamed goes too.
    for name in going:
        os.rename(os.path.join(updates, name), os.path.join(updates, f".{name}.old"))
    for name in os.listdir(updates):
        if name.startswith(".") and name.endswith(".old"):
            shutil.rmtree(os.path.join(updates, name))
    print(f"Old app updates: {len(going)} runtime versions deleted.")
except OSError as error:
    print(f"Old app updates: the cleanup stopped halfway ({type(error).__name__}); the next one goes on.")
`

/** The cleanup as a bash command, for the end of a publication that holds the
 * lock of the updates. */
export const deleteOldUpdates = ({
  updates,
  android,
  logs,
}: Record<'updates' | 'android' | 'logs', string>) =>
  String.raw`ionice -c 3 nice -n 19 python3 - "${updates}" "${android}" "${logs}" ${KEPT_DAYS} <<'PYTHON' || echo "Old app updates: nothing deleted, the cleanup did not run."
${PROGRAM}PYTHON`
