// A fake VPS for `vps.test.ts`, modeled on pesquisa-relacionamentos
// (`fake-docker.ts` there): the plan's scripts run in a real bash, in a
// temporary folder that plays `/`, and the `docker`, `curl`, `nginx`,
// `systemctl`, `pgrep`, `chown` and `uname` on the `PATH` are fake, and so is `sleep`.
// The `docker` remembers, in files, the images, the networks and the
// containers (the image, the port, the volume, whether they stopped, their
// `--env-file`, their `-e` and their networks). It pulls from a fake registry, a folder per pushed image
// with its `/app/public`, which `push` fills as `deploy.yml` would. `df` reports the free bytes the test sets, and `send` copies the
// file where rsync would put it. Each call goes to `calls`, in order.
//
// The VPS is not empty: like the real one, it already serves temestudo, with
// its containers (temestudo-app, temestudo-stats, saude-app), their images, its vhost and the package's default site, so the
// tests can show the deploy leaves them alone.

import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ADDONS, APP, HOST_CONFIG, vpsPaths, prologue } from './deploy-plan.ts'
import type { Vps } from './vps.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

/** Ends the script that called, before the program does anything: the deploy
 * whose runner or connection died (`diesAt`). */
const DIES = String.raw`if [ -f "$STATE/dies-at" ] && [[ "$(basename "$0") $*" == "$(cat "$STATE/dies-at")" ]]; then
  rm "$STATE/dies-at"
  kill -9 "$PPID"; exit 1
fi`

const DOCKER = String.raw`#!/bin/bash
E="$STATE"; C="$E/c"
echo "docker $*" >> "$E/calls"
LAST="${'$'}{!#}"
${DIES}
# Taking away the container Nginx passes to is downtime.
if [ "$1" = stop ] || { [ "$1" = rm ] && [ -f "$C/$LAST" ]; }; then
  if [ -s "$E/serving" ] && [ "$(cat "$C/$LAST.port" 2>/dev/null)" = "$(cat "$E/serving")" ]; then echo "docker $*" >> "$E/downtime"; fi
fi
case "$1" in
  image) grep -qxF "$3" "$E/images" ;;
  images)
    # From newest to oldest, like docker.
    awk '{ l[NR] = $0 } END { for (i = NR; i > 0; i--) print l[i] }' "$E/images" | while IFS=: read -r REPO TAG; do
      if [ "$REPO" = "$2" ]; then echo "$TAG"; fi
    done ;;
  rmi)
    grep -vxF "$2" "$E/images" > "$E/images.new" || true
    mv "$E/images.new" "$E/images" ;;
  pull)
    # Docker Hub and lscr.io down: only the app's own registry answers.
    [ ! -f "$E/addon-registries-down" ] || [[ "$LAST" == ghcr.io/* ]] || { echo "Error response from daemon: timeout" >&2; exit 1; }
    [ -d "$E/registry/$LAST" ] || { echo "Error response from daemon: denied" >&2; exit 1; }
    echo "$LAST" >> "$E/images" ;;
  # The tag keeps the registry's folder under the new name too.
  tag)
    grep -qxF "$2" "$E/images" || { echo "No such image: $2" >&2; exit 1; }
    echo "$3" >> "$E/images"
    if [ -d "$E/registry/$2" ]; then mkdir -p "$E/registry/$(dirname "$3")"; cp -a "$E/registry/$2" "$E/registry/$3"; fi ;;
  # A created container is a file with its image, named by its id.
  create)
    grep -qxF "$LAST" "$E/images" || { echo "Unable to find image $LAST" >&2; exit 125; }
    ID=created-$RANDOM
    echo "$LAST" > "$C/$ID"; echo > "$C/$ID.port"
    echo "$ID" ;;
  cp)
    FROM=${'$'}{2%%:*}; IN=${'$'}{2#*:}
    cp -a "$E/registry/$(cat "$C/$FROM")$IN" "$3" ;;
  run)
    shift; NAME=; PORT=; IMAGE=; ENV_FILE=; VOLUME=; VARS=; RM=; NETWORK=; ENTRY=
    while [ $# -gt 0 ]; do
      case "$1" in
        --rm) RM=1; shift ;;
        --name) NAME=$2; shift 2 ;;
        -e) VARS="$VARS$2
"; shift 2 ;;
        -p) PORT=$(echo "$2" | cut -d: -f2); shift 2 ;;
        --env-file) ENV_FILE=$2; shift 2 ;;
        -v) VOLUME=$2; shift 2 ;;
        --network) NETWORK=$2; shift 2 ;;
        --entrypoint) ENTRY=$2; shift 2 ;;
        --restart|--tmpfs|--cap-drop|--cap-add|--security-opt|--log-opt|--memory|--memory-swap|--cpus|--cpu-shares|--user) shift 2 ;;
        -*) shift ;;
        *) IMAGE=$1; break ;;
      esac
    done
    grep -qxF "$IMAGE" "$E/images" || { echo "Unable to find image $IMAGE" >&2; exit 125; }
    if [ -n "$RM" ]; then
      # A throwaway container: its command runs here, with the env file, and
      # the volume's folder in VOLUME; node is the fake ops script.
      shift
      echo "$IMAGE" >> "$E/throwaway"
      HOST_VOLUME=${'$'}{VOLUME%%:*}
      exec env -i PATH="$PATH" STATE="$E" HOME="$E" IMAGE="$IMAGE" GIT_CONFIG_NOSYSTEM=1 \
        $( [ -z "$ENV_FILE" ] || grep -v '^#' "$ENV_FILE" ) VOLUME="$HOST_VOLUME" $ENTRY "$@"
    fi
    [ ! -f "$C/$NAME" ] || { echo "Conflict: $NAME already exists" >&2; exit 125; }
    echo "$IMAGE" > "$C/$NAME"; echo "$PORT" > "$C/$NAME.port"; echo "$VOLUME" > "$C/$NAME.volume"
    if [ -n "$ENV_FILE" ]; then cp "$ENV_FILE" "$C/$NAME.env"; fi
    printf '%s' "$VARS" > "$C/$NAME.vars"
    if [ -n "$NETWORK" ]; then echo "$NETWORK" > "$C/$NAME.networks"; fi ;;
  rm)
    [ -f "$C/$LAST" ] || { echo "No such container: $LAST" >&2; exit 1; }
    rm -f "$C/$LAST" "$C/$LAST.port" "$C/$LAST.volume" "$C/$LAST.stopped" "$C/$LAST.env" "$C/$LAST.vars" "$C/$LAST.networks" ;;
  stop) [ -f "$C/$LAST" ] && touch "$C/$LAST.stopped" ;;
  rename)
    for EXT in "" .port .volume .stopped .env .vars .networks; do
      if [ -f "$C/$2$EXT" ]; then mv "$C/$2$EXT" "$C/$3$EXT"; fi
    done ;;
  update) [ -f "$C/$LAST" ] ;;
  logs)
    echo "the log of $LAST"
    if [ "$2" = --timestamps ]; then
      echo "2026-11-20T10:00:00.1Z GET /sessoes/nova 200 12ms"
      echo "2026-11-20T10:00:00.2Z GET /casas 200 12ms serverWait 2000ms"
      echo "2026-11-20T10:00:01.1Z engine: storage: no answer"
    fi
    echo "engine: warmed 5 homes in 61000ms"
    echo "engine: warm: storage: a failure of 5ms, in words" ;;
  # A network is a file; connecting a container adds the network to its list.
  network)
    mkdir -p "$E/networks"
    case "$2" in
      inspect) [ -f "$E/networks/$3" ] ;;
      create) touch "$E/networks/$3" ;;
      connect)
        [ -f "$E/networks/$3" ] && [ -f "$C/$4" ] || { echo "No such network or container" >&2; exit 1; }
        echo "$3" >> "$C/$4.networks" ;;
    esac ;;
  inspect)
    [ -f "$C/$LAST" ] || exit 1
    if [ "$2" = -f ]; then cat "$C/$LAST"; fi ;;
  # A command in a running container: MediaFusion's health answers unless
  # the test says it does not.
  exec) [ -f "$C/$2" ] && [ ! -f "$E/mediafusion-does-not-answer" ] ;;
esac
`

/** The app's `curl` answers if some container is on the requested port:
 * the body, then the ` %{http_code}` the swap asks for. `/saude` says
 * `banco-desatualizado` with 503 when the test broke the schema, and
 * `aquecendo` with 503 three times when the app warms up. */
const CURL = String.raw`#!/bin/bash
echo "curl $*" >> "$STATE/calls"
[ ! -f "$STATE/app-does-not-answer" ] || exit 7
URL="${'$'}{!#}"
PORT=$(echo "$URL" | sed -E 's|.*:([0-9]+)/.*|\1|')
for P in "$STATE"/c/*.port; do
  if [ -f "$P" ] && [ "$(cat "$P")" = "$PORT" ]; then
    CBASE=${'$'}{P%.port}
    CIMAGE=$(cat "$CBASE")
    CTAG=${'$'}{CIMAGE#*:}
    if [ -f "$STATE/schema-does-not-match" ] && [ "${'$'}{URL##*/}" = saude ]; then
      printf 'banco-desatualizado\n 503'
    elif [ "${'$'}{URL##*/}" = saude ] && [ -f "$STATE/image-schema/$CTAG" ] && [ -f "$CBASE.vars" ]; then
      DBPATH=$(sed -n 's|^FILMES_DATABASE=.*/\([^/]*\)$|\1|p' "$CBASE.vars" | head -n 1)
      DBVER=$(cat "$STATE/db-schema/$DBPATH" 2>/dev/null || echo 1)
      IMGVER=$(sed -n 's/^target=//p' "$STATE/image-schema/$CTAG" | head -n 1)
      if [ -n "$DBPATH" ] && [ -n "$IMGVER" ] && [ "$DBVER" != "$IMGVER" ]; then
        printf 'banco-desatualizado\n 503'
      elif [ -f "$STATE/app-warming" ] && [ "$(wc -l < "$STATE/app-warming")" -lt 3 ]; then
        echo >> "$STATE/app-warming"
        printf 'aquecendo\n 503'
      else
        printf 'ok\n 200'
      fi
    elif [ -f "$STATE/app-warming" ] && [ "${'$'}{URL##*/}" = saude ] && [ "$(wc -l < "$STATE/app-warming")" -lt 3 ]; then
      echo >> "$STATE/app-warming"
      printf 'aquecendo\n 503'
    else
      printf 'ok\n 200'
    fi
    exit 0
  fi
done
exit 7
`

/** The bundled `data-store.mjs` in a throwaway container: records the call
 * and answers like the engine with counts from the folder. \`import\`
 * refuses a second import, as the engine refuses a users.sqlite with
 * documents; \`nightly\` adds a file to the clone when the test asked for a
 * diff; \`export\` writes what the test put in \`$STATE/exported\`;
 * \`social\` answers counts, or a refusal when the test asked for one. */
const NODE = String.raw`#!/bin/bash
if [ "$1" = -e ] && [[ "$3" = /data/db/* ]]; then
  exec "${process.execPath}" -e "$2" "$VOLUME${'$'}{3#/data}"
fi
echo "node $*" >> "$STATE/calls"
case "$2" in
  import)
    [ ! -f "$4" ] || { echo '{"error":{"code":"invalid_usage","message":"users.sqlite já tem documentos"}}'; exit 2; }
    N=$(git -C "$3" ls-files | wc -l | tr -d ' ')
    if [ -f "$STATE/import-short" ]; then N=$((N - 1)); fi
    echo imported > "$4"
    echo "{\"files\":$N,\"head\":\"$(git -C "$3" rev-parse HEAD)\"}" ;;
  nightly)
    if [ -f "$STATE/nightly-differs" ]; then
      echo other > "$VOLUME/filmes-dados/extra.md"
      git -C "$VOLUME/filmes-dados" add --all
    fi
    # Like the engine (#917): one root commit with the clone's tree.
    ROOT=$(GIT_AUTHOR_NAME=filmes GIT_AUTHOR_EMAIL= GIT_COMMITTER_NAME=filmes GIT_COMMITTER_EMAIL= git -C "$VOLUME/filmes-dados" commit-tree "$(git -C "$VOLUME/filmes-dados" write-tree)" -m 'nightly export')
    git -C "$VOLUME/filmes-dados" update-ref HEAD "$ROOT"
    echo '{"commit":"'"$ROOT"'"}' ;;
  export)
    if [ -f "$STATE/exported" ]; then cp "$STATE/exported" "$4/exported.md"; fi
    echo '{"files":1,"written":1,"removed":0}' ;;
  social)
    [ ! -f "$STATE/social-refuses" ] || { echo '{"error":{"code":"invalid_usage"}}'; exit 2; }
    case "$*" in
      *--apply*) echo '{"applied":true,"profiles":3,"closed":1}' ;;
      *) echo '{"applied":false,"profiles":3,"closed":1}' ;;
    esac ;;
  migrate-check)
    [ ! -f "$STATE/migration-check-fails" ] || { echo '{"error":{"code":"internal","message":"corrupt database"}}'; exit 1; }
    [ ! -f "$STATE/migration-check-garbage" ] || { echo 'not-json-at-all'; exit 0; }
    TAG=${'$'}{IMAGE#*:}
    if [ -f "$STATE/image-schema/$TAG" ] && grep -qx 'legacy=1' "$STATE/image-schema/$TAG"; then
      echo 'Usage: pnpm data:import <filmes-dados> <users.sqlite>'
      exit 2
    fi
    DBNAME=$(basename "$3")
    CUR=$(cat "$STATE/db-schema/$DBNAME" 2>/dev/null || echo 1)
    TGT=$(sed -n 's/^target=//p' "$STATE/image-schema/$TAG" 2>/dev/null || true)
    FROM=$(sed -n 's/^from=//p' "$STATE/image-schema/$TAG" 2>/dev/null || true)
    [ -n "$TGT" ] || TGT=1
    if [ "$CUR" = "$TGT" ]; then
      echo "{\"status\":\"up_to_date\",\"from\":$CUR,\"to\":$TGT,\"steps\":0}"
    elif [ -n "$FROM" ] && [ "$CUR" = "$FROM" ]; then
      echo "{\"status\":\"migratable\",\"from\":$CUR,\"to\":$TGT,\"steps\":1}"
    else
      echo "{\"status\":\"rebuild_required\",\"from\":$CUR,\"to\":$TGT,\"steps\":0}"
    fi ;;
  migrate)
    TAG=${'$'}{IMAGE#*:}
    DBNAME=$(basename "$3")
    DSTNAME=$(basename "$4")
    CUR=$(cat "$STATE/db-schema/$DBNAME" 2>/dev/null || echo 1)
    TGT=$(sed -n 's/^target=//p' "$STATE/image-schema/$TAG" 2>/dev/null || true)
    [ -n "$TGT" ] || TGT=1
    if [ -f "$STATE/migration-fails" ]; then
      printf 'partial' > "$4.part"
      echo '{"error":{"code":"internal","message":"migration sql failed"}}'
      exit 1
    fi
    cp "$3" "$4.part"
    printf -- '-migrated-to-%s' "$TGT" >> "$4.part"
    mv "$4.part" "$4"
    mkdir -p "$STATE/db-schema"
    echo "$TGT" > "$STATE/db-schema/$DSTNAME"
    echo "{\"status\":\"migrated\",\"from\":$CUR,\"to\":$TGT,\"steps\":1}" ;;
esac
`

const NGINX = String.raw`#!/bin/bash
echo "nginx $*" >> "$STATE/calls"
${DIES}
if [ -f "$STATE/nginx-refuses" ]; then
  echo "nginx: [emerg] unknown directive \"proxy_pas\"" >&2; exit 1
fi
`

/** `df -PB1 <folder>`: a header and one line whose fourth column is the
 * free bytes, 100 GB unless the test set fewer. */
const DF = String.raw`#!/bin/bash
echo "df $*" >> "$STATE/calls"
FREE=$(cat "$STATE/free-bytes" 2>/dev/null || echo 107374182400)
echo "Filesystem 1-blocks Used Available Capacity Mounted"
echo "/dev/sda1 0 0 $FREE 0% /"
`

/** Only records the call and exits fine. */
const RECORD = String.raw`#!/bin/bash
echo "$(basename "$0") $*" >> "$STATE/calls"
`

/** The reload passes to the port of the include, in `serving`. */
const SYSTEMCTL = String.raw`#!/bin/bash
echo "systemctl $*" >> "$STATE/calls"
${DIES}
sed -n 's/^# 127.0.0.1://p' "$INCLUDE" 2>/dev/null > "$STATE/serving" || true
`

/** Nothing waits. A function, not a program: a deploy whose app does not
 * answer sleeps 180 times, and each program is a process. */
const SLEEP = 'sleep() { :; }\n'

/** `install -o root -g root` for a non-root user: drops the owner and
 * installs. */
const INSTALL = String.raw`#!/bin/bash
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    -o|-g) shift 2 ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
exec /usr/bin/install "${'$'}{ARGS[@]}"
`

/** What the VPS has, or comes to have, before the next script. */
type Fault =
  | 'app-does-not-answer'
  | 'nginx-refuses'
  | 'schema-does-not-match'
  | 'app-warming'
  // The registries of Comet's, Prowlarr's and MediaFusion's images
  // (`docker pull`).
  | 'addon-registries-down'
  // MediaFusion's `/health` (`docker exec`).
  | 'mediafusion-does-not-answer'
  // The cutover's ops script (`NODE`).
  | 'import-short'
  | 'nightly-differs'
  // Schema migration ops (`NODE`).
  | 'migration-fails'
  | 'migration-check-fails'
  | 'migration-check-garbage'

/** What temestudo already has on the VPS: a path from the root and its
 * content. */
const NEIGHBOUR_FILES = [
  ['etc/nginx/sites-available/temestudo.conf', 'temestudo vhost\n'],
  ['etc/nginx/sites-enabled/temestudo.conf', 'temestudo vhost\n'],
  ['etc/nginx/sites-enabled/default', 'default site\n'],
  ['etc/nginx/conf.d/temestudo-log-sem-query.conf', 'temestudo log\n'],
  ['etc/nginx/temestudo/temestudo-app.conf', 'proxy_pass 3031\n'],
  ['etc/logrotate.d/temestudo', 'temestudo rotation\n'],
  ['opt/temestudo/no-ar', 'temestudo sha\n'],
] as const

/** The other apps' containers on the VPS: name, image and host port. */
export const NEIGHBOUR_CONTAINERS = [
  ['temestudo-app', 'temestudo-app:sha-2c1f1d9', '3031'],
  ['temestudo-stats', 'temestudo-stats:sha-2c1f1d9', '3051'],
  ['saude-app', 'saude-app:sha-7e0b4a1', '3071'],
] as const

/** A VPS with Nginx up, temestudo live and nothing of filmes. */
export function fakeVps() {
  const root = tempFolder('fake-vps')
  const state = join(root, 'docker')
  const bin = join(root, 'bin')
  const paths = vpsPaths(root)
  // The folders Ubuntu's Nginx and logrotate already bring.
  const fromSystem = [
    'etc/nginx/conf.d',
    'etc/nginx/sites-available',
    'etc/logrotate.d',
    'etc/nginx/temestudo',
    'opt/temestudo',
    'run',
    'tmp',
  ]
  for (const folder of [
    join(state, 'c'),
    bin,
    paths.sitesEnabled,
    ...fromSystem.map((p) => join(root, p)),
  ])
    mkdirSync(folder, { recursive: true })
  for (const [path, text] of NEIGHBOUR_FILES)
    writeFileSync(join(root, path), text)
  writeFileSync(
    join(state, 'images'),
    NEIGHBOUR_CONTAINERS.map(([, image]) => `${image}\n`).join(''),
  )
  for (const [name, image, port] of NEIGHBOUR_CONTAINERS) {
    writeFileSync(join(state, 'c', name), `${image}\n`)
    writeFileSync(join(state, 'c', `${name}.port`), `${port}\n`)
  }
  writeFileSync(join(state, 'calls'), '')
  writeFileSync(paths.nginxPid, '1\n')
  // The addons' images, public on their registries.
  for (const image of [
    ADDONS.comet.image,
    ADDONS.prowlarr.image,
    ADDONS.mediafusion.image,
  ])
    mkdirSync(join(state, 'registry', image), { recursive: true })
  const programs = {
    docker: DOCKER,
    curl: CURL,
    nginx: NGINX,
    systemctl: SYSTEMCTL,
    chown: RECORD,
    pgrep: '#!/bin/bash\nexit 1\n',
    install: INSTALL,
    df: DF,
    rsync: RECORD,
    node: NODE,
    // Comet's Python in the throwaway container that adds Prowlarr's indexers.
    python: RECORD,
    uname: String.raw`#!/bin/bash
cat "$STATE/arch" 2>/dev/null || echo x86_64
`,
  }
  for (const [name, text] of Object.entries(programs)) {
    writeFileSync(join(bin, name), text)
    chmodSync(join(bin, name), 0o755)
  }

  const vps: Vps = {
    run(script) {
      const r = spawnSync('bash', ['-s'], {
        cwd: root,
        input: `${SLEEP}${prologue(paths)}${script}`,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          STATE: state,
          INCLUDE: paths.include,
        },
      })
      if (r.status !== 0)
        throw new Error(
          `the script exited with ${r.status}: ${r.stderr.trim()}`,
        )
      return r.stdout
    },
    upload(folder, names) {
      for (const name of names)
        copyFileSync(join(folder, name), join(paths.upload, name))
    },
    send(file, to) {
      writeFileSync(join(state, 'calls'), `send ${file} ${to}\n`, {
        flag: 'a',
      })
      copyFileSync(file, to)
    },
    receive(from, to) {
      writeFileSync(join(state, 'calls'), `receive ${from} ${to}\n`, {
        flag: 'a',
      })
      copyFileSync(from, to)
    },
  }

  const read = (path: string) =>
    existsSync(path) ? readFileSync(path, 'utf8') : null
  const container = (name: string) => {
    const base = join(state, 'c', name)
    if (!existsSync(base)) return null
    return {
      image: readFileSync(base, 'utf8').trim(),
      port: readFileSync(`${base}.port`, 'utf8').trim(),
      volume: read(`${base}.volume`)?.trim() ?? '',
      running: !existsSync(`${base}.stopped`),
    }
  }
  /** The networks a container is on, in the order it joined them. */
  const networks = (name: string) =>
    (read(join(state, 'c', `${name}.networks`)) ?? '')
      .split('\n')
      .filter(Boolean)

  /** The `-e` variables a container was started with. */
  const variables = (name: string) =>
    (read(join(state, 'c', `${name}.vars`)) ?? '').split('\n').filter(Boolean)

  /** The `--env-file` a container was started with, as it was then. */
  const envFile = (name: string) => read(join(state, 'c', `${name}.env`))

  return {
    vps,
    paths,
    read,
    container,
    variables,
    envFile,
    networks,
    seedLiveImage() {
      writeFileSync(join(paths.folder, 'live'), 'fixture')
      writeFileSync(join(state, 'images'), 'filmes-app:sha-fixture\n', {
        flag: 'a',
      })
    },
    /** The images throwaway containers (`--rm`) ran, in order. */
    throwaway: () =>
      (read(join(state, 'throwaway')) ?? '').split('\n').filter(Boolean),
    /** temestudo's files, by path from the root, with what they hold now. */
    neighbour: () =>
      Object.fromEntries(
        NEIGHBOUR_FILES.map(([path]) => [path, read(join(root, path))]),
      ),
    containers: () =>
      readdirSync(join(state, 'c')).filter((n) => !n.includes('.')),
    images: () =>
      readFileSync(join(state, 'images'), 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean),
    /** The calls to the fake programs since the last time they were read. */
    calls() {
      const file = join(state, 'calls')
      const lines = readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
      writeFileSync(file, '')
      return lines
    },
    breakWith(fault: Fault) {
      writeFileSync(join(state, fault), '')
    },
    /** The next script dies at this call of a fake program. */
    diesAt(call: string) {
      writeFileSync(join(state, 'dies-at'), call)
    },
    /** The port Nginx passes to since its last reload. */
    serving: () => read(join(state, 'serving'))?.trim() ?? null,
    /** The calls that took away the container Nginx passed to. */
    downtime: () => read(join(state, 'downtime')),
    /** The fault is gone from the next script on. */
    heal(fault: Fault) {
      rmSync(join(state, fault), { force: true })
    },
    /** The image `deploy.yml` pushes for a SHA: in the fake registry, with
     * the `.output/public` of a `frontend/` from `fakeFrontend`. */
    push(sha: string, frontend: string, digest?: string) {
      const name = digest ? `@${digest}` : `:sha-${sha}`
      const image = join(state, 'registry', `${APP.registry}${name}`)
      mkdirSync(join(image, 'app'), { recursive: true })
      cpSync(
        join(frontend, '.output', 'public'),
        join(image, 'app', 'public'),
        {
          recursive: true,
        },
      )
    },
    /** What `uname -m` says from now on. */
    arch(machine: string) {
      writeFileSync(join(state, 'arch'), `${machine}\n`)
    },
    /** What `df` reports free on the disk from now on. */
    freeBytes(bytes: number) {
      writeFileSync(join(state, 'free-bytes'), `${bytes}\n`)
    },
    /** Configures the schema version (and optional migration source) of an image. */
    setImageSchema(
      sha: string,
      spec: { target: number; from?: number; legacy?: boolean },
    ) {
      mkdirSync(join(state, 'image-schema'), { recursive: true })
      const lines = [`target=${spec.target}`]
      if (spec.from !== undefined) lines.push(`from=${spec.from}`)
      if (spec.legacy) lines.push('legacy=1')
      writeFileSync(
        join(state, 'image-schema', `sha-${sha}`),
        `${lines.join('\n')}\n`,
      )
    },
    /** Records the schema version of a database file in `db/`. */
    setDatabaseSchema(fileName: string, version: number) {
      mkdirSync(join(state, 'db-schema'), { recursive: true })
      writeFileSync(join(state, 'db-schema', fileName), `${version}\n`)
    },
  }
}

/** A `frontend/` with an `.output` and `nginx/`: what `deploy.yml` builds
 * the image from, and the host configuration `publish` sends. The version
 * goes inside each file. */
export function fakeFrontend(version: string) {
  const frontend = tempFolder('fake-frontend')
  mkdirSync(join(frontend, '.output', 'server'), { recursive: true })
  writeFileSync(join(frontend, '.output', 'server', 'index.mjs'), version)
  mkdirSync(join(frontend, '.output', 'public', 'assets'), { recursive: true })
  const assetTag = version.replace(/[^A-Za-z0-9_-]/g, '_')
  writeFileSync(
    join(frontend, '.output', 'public', 'assets', `index-${assetTag}.js`),
    `// asset ${version}\n`,
  )
  mkdirSync(join(frontend, 'nginx'))
  for (const [name] of HOST_CONFIG)
    writeFileSync(join(frontend, 'nginx', name), `${name} ${version}\n`)
  return frontend
}
