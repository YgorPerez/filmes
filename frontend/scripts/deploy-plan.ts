// The deploy plan: what goes up to the VPS, what is swapped and what is
// deleted, and in which steps (ADR 0006). Here only text is built: the bash
// scripts each step runs on the VPS. What talks to the VPS is `vps.ts`, which
// follows the plan over SSH, and `vps.test.ts` follows the same plan in a
// bash with a fake docker (`fake-vps.ts`).
//
// Modeled on pesquisa-relacionamentos (`frontend/scripts/deploy-plan.ts`
// there), without GoatCounter and the comment token.
//
// The VPS is shared: temestudo-app, saude-app and temestudo-stats live there
// too. Every name below (folder, container, ports, vhost, include, log
// format, TLS cache) is filmes' own, and no script touches anything else:
// no `default_server`, no `sites-enabled/default`, no other container's
// image.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.
import { appBundle } from '../server/source-maps.ts'
import { deleteOldUpdates, KEPT_DAYS } from './old-updates.ts'

/** The app on the VPS. */
export const APP = {
  container: 'filmes-app',
  folder: '/opt/filmes',
  /** The blue/green pair. temestudo has 3011/3031 and 3051, saude 3071. */
  ports: [3091, 3092],
  /** The Finder's address (#1807): the vhost's name, the probe's `Host` and
   * `APP_ORIGIN`, which every deploy pins in `app.env`. */
  host: 'finder.temestudo.cloud',
  /** The address before the Finder: the vhost sends every path of it to
   * the same path on `host`, with a 301, so old links keep working. */
  oldHost: 'cinema.temestudo.cloud',
  /** The include the vhost reads the port from (`../nginx/filmes.conf`):
   * the upstream of that port, which keeps connections to it open. The swap
   * writes it with a comment that carries the address it reads the live port
   * from, as in the include of before, so a deploy of older code still finds
   * it. It also sets `$filmes_version`, the app's SHA, which names the files
   * of that version in Nginx's cache (#5289). */
  include: '/etc/nginx/filmes/filmes-app.conf',
  vhost: '/etc/nginx/sites-available/filmes.conf',
  /** Where `deploy.yml` pushes the image, tagged `sha-<sha>`, built on
   * GitHub Actions for `linux/amd64`. A public package: the VPS pulls it
   * without a credential. */
  registry: 'ghcr.io/ygorperez/filmes-app',
  /** The package's settings, where its visibility is changed. */
  registrySettings:
    'https://github.com/users/YgorPerez/packages/container/filmes-app/settings',
} as const

/** The container's memory and the V8 heap inside it, for the 1 vCPU and
 * 3.9 GB VPS that temestudo, saude and GoatCounter share; the two containers
 * of a swap overlap for a moment. The heap stays well under the limit, for
 * SQLite's page cache and Node's buffers, and past the limit the container
 * may use up to 1 GB of the host's swap. */
const APP_MEMORY = {
  limit: '1536m',
  withSwap: '2560m',
  nodeOptions: '--max-old-space-size=1024',
} as const

/** The app's CPU weight, of docker's 1024. The two containers of a swap share
 * the one vCPU for the minutes the new one reloads and warms up: a quarter
 * of the weight leaves the pages people open on the old one the CPU they
 * ask for (#3168), and costs the warm-up only what they use. */
const APP_CPU_SHARES = { warming: 256, live: 1024 } as const

/** The self-hosted Stremio addons (#1933, map #1932): Comet, which source
 * resolution asks beside the public addons, and Prowlarr, the indexer
 * manager Comet searches through. Neither publishes a port to the internet:
 * the app reaches Comet over `network`, only Comet reaches Prowlarr over
 * `indexers`, and Prowlarr's port is on the VPS's loopback, for its page
 * through an SSH tunnel. Their caps keep them under what the VPS has free
 * beside temestudo, saude, stats and both filmes containers of a swap
 * (measured on 2026-12-16: 2.85 GB available with the app idle), and their
 * CPU shares are a quarter of the app's, so a burst of lookups waits for
 * the app rather than the other way around. The images are pinned. */
export const ADDONS = {
  /** In the app folder, owned by root: the key, the env files and a folder
   * of data for each. */
  folder: 'addons',
  /** The app and Comet. */
  network: 'filmes-addons',
  /** Comet and Prowlarr. */
  indexers: 'filmes-indexers',
  comet: {
    container: 'filmes-comet',
    image:
      'g0ldyy/comet@sha256:3dcb2b1802bcc45ea9c1f1206088985baa88a8321ab3cb3408976356bfa8bbb3',
    memory: '512m',
    withSwap: '768m',
    cpus: '0.5',
    /** The address the app asks (`FILMES_COMET_URL`). */
    url: 'http://filmes-comet:8000/',
  },
  prowlarr: {
    container: 'filmes-prowlarr',
    image: 'lscr.io/linuxserver/prowlarr:3.1.0.5799-ls172',
    memory: '384m',
    withSwap: '512m',
    cpus: '0.5',
    /** On 127.0.0.1 only: temestudo has 3011/3031/3051, saude 3071, filmes
     * 3091/3092. */
    port: 3094,
  },
  /** CPU weight against the default 1024 of every other container. */
  cpuShares: 256,
  /** MediaFusion (#1934): the app asks it beside Comet, with Postgres and
   * Redis on the owner's free Supabase (or Neon) and Upstash, never on the
   * VPS. Only its API runs: it searches inside each request, so the
   * background worker and its browser pool stay out. Idle it holds about
   * 10 MB, and about 80 MB during a cold search (measured on 2026-12-16). */
  mediafusion: {
    container: 'filmes-mediafusion',
    image:
      'mhdzumair/mediafusion@sha256:3126227450f91519cab21e0fc543b2186bf2f9097d4b4de20429097647dc27d6',
    memory: '256m',
    withSwap: '384m',
    cpus: '0.5',
    /** The address the app asks (`FILMES_MEDIAFUSION_URL`). */
    url: 'http://filmes-mediafusion:8000/',
  },
} as const

/** The addon settings a deploy brings from its secrets (#2613), so the code
 * names no addon address and no indexer, by their variable's name: the
 * public addons' addresses the app asks (an http(s) address ending in `/`),
 * the addons beside them (`FILMES_ADDONS`, a JSON array the app checks entry
 * by entry, #3601; `[]` takes them off), the id of Finder's Cast receiver
 * (#4029),
 * Prowlarr's starting indexers (definition names, separated by spaces), and
 * the settings of Comet's and our MediaFusion's searches (`NAME=value`
 * lines of their env files). Each one given replaces the VPS's, and each
 * one left out keeps it: an addon whose settings the VPS has never had is
 * off. */
export const ADDON_SETTINGS = {
  FILMES_TORRENTIO_URL: 'url',
  FILMES_BRAZUCA_URL: 'url',
  FILMES_MEDIAFUSION_PUBLIC_URL: 'url',
  FILMES_ADDONS: 'json',
  FILMES_CAST_RECEIVER: 'cast',
  FILMES_PROWLARR_INDEXERS: 'indexers',
  FILMES_COMET_SETTINGS: 'lines',
  FILMES_MEDIAFUSION_SETTINGS: 'lines',
} as const
export type AddonSettings = Partial<Record<keyof typeof ADDON_SETTINGS, string>>

/** Each kind of setting reaches the VPS inside a script: no quote,
 * backslash or space beyond its separators. */
const SETTING_LINE = String.raw`[A-Z][A-Z0-9_]*=[^\s'"\\]*`
const SETTING_KINDS = {
  cast: [/^[0-9A-F]{8}$/, "a Cast receiver's id"],
  json: [/^\[[^\r\n'\\]*\]$/, "a JSON array without ' or \\"],
  url: [
    /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?\/(?:[^\s'"\\?#]*\/)?$/,
    'an http(s) address ending in /',
  ],
  indexers: [
    /^[A-Za-z0-9._-]+(?: [A-Za-z0-9._-]+)*$/,
    'indexer names separated by spaces',
  ],
  lines: [
    new RegExp(`^${SETTING_LINE}(?:\\n${SETTING_LINE})*$`),
    'NAME=value lines',
  ],
} as const

/** What is wrong with a setting's value, by the variable's name, never the
 * value; none when it is right. */
export function addonSettingProblem(
  name: keyof typeof ADDON_SETTINGS,
  value: string,
) {
  const [pattern, shape] = SETTING_KINDS[ADDON_SETTINGS[name]]
  if (!pattern.test(value)) return `${name} is not ${shape}.`
}

/** MediaFusion's databases, on the owner's own accounts: a Postgres URL
 * and a Redis URL (`rediss://` on Upstash). */
export type MediaFusionStores = { postgres: string; redis: string }

const POSTGRES_URL = /^postgres(?:ql)?:\/\/[^\s'"\\]+$/
const REDIS_URL = /^rediss?:\/\/[^\s'"\\]+$/

/** Which of MediaFusion's URLs is wrong, by its variable's name, never its
 * value; none when both are right. */
export function mediafusionStoresProblem({
  postgres,
  redis,
}: MediaFusionStores) {
  if (!POSTGRES_URL.test(postgres))
    return 'FILMES_MEDIAFUSION_POSTGRES_URL is not a postgresql:// URL.'
  if (!REDIS_URL.test(redis))
    return 'FILMES_MEDIAFUSION_REDIS_URL is not a redis:// or rediss:// URL.'
}

/** The host configuration that comes from `../nginx/` on each deploy: the
 * name in the repository and the path on the VPS. */
export const HOST_CONFIG = [
  ['log-without-query.conf', '/etc/nginx/conf.d/filmes-log-without-query.conf'],
  ['filmes.conf', APP.vhost],
  ['tls.conf', '/etc/nginx/filmes/tls.conf'],
  ['cloudflare-ips.conf', '/etc/nginx/filmes/cloudflare-ips.conf'],
  ['logrotate-filmes', '/etc/logrotate.d/filmes'],
] as const

/** What goes up to `upload/` on the VPS on each publish: the host
 * configuration. The app and its static assets come in the image. */
const UPLOAD = HOST_CONFIG.map(([name]) => name)

/** The app's environment on the VPS, in the app folder, read by
 * `docker run --env-file` on every swap when it exists. Only root reads it.
 * Each step that sets variables replaces its own lines and keeps the rest
 * (`setAppEnv`); the OAuth and source keys go here by hand. */
const APP_ENV = 'app.env'

/** users.sqlite in the volume, beside `db/`, never in it: the retention of
 * `db/` deletes all but two versions, and the engine's default puts the
 * file beside the database (ADR 0010, #483). Holds the Contas from the
 * first deploy of map #458, and the user data after the cutover. */
const USERS_DB = '/data/users.sqlite'

/** The codes of the TVs and phones that wait to be paired (ADR 0014, #4634),
 * in the volume: the two containers of a swap share them. */
const TV_CODES = '/data/tv-codes.sqlite'

/** Where the cutover writes the filmes-dados commit it imported and that
 * commit's tree, in the volume, for the empty diff after the first nightly
 * export. */
const CUTOVER_HEAD = 'cutover-head'

/** The bundled `data-store.ts` in the image (`vite.ops.config.ts`). */
const OPS = 'node /app/ops/data-store.mjs'

/** filmes-dados on the volume (ADR 0005): the clone the app writes and
 * commits to, the deploy key that pushes it, and the hosts ssh has seen,
 * by their path on the VPS and inside the container. */
const DATA_REPO = {
  clone: 'filmes-dados',
  backups: 'backups',
  key: 'filmes-dados.key',
  knownHosts: 'filmes-dados.key.known_hosts',
} as const

/** A git URL that goes into a script and into `app.env` as it is: no
 * quote, no space, no `$`. */
const REMOTE = /^[A-Za-z0-9@._~:/+-]+$/

/** An OpenSSH private key, which goes into a script in a quoted
 * here-document: only its own lines. */
const PRIVATE_KEY =
  /^-----BEGIN [A-Z ]+-----\n[A-Za-z0-9+/=\n]+-----END [A-Z ]+-----\n?$/

/** The UID and GID of the `node` user in `node:24-alpine`, which the
 * container runs as: the volume is its. */
const NODE_USER = '1000:1000'

/** Goes on the `ssh` command line: only a SHA passes. */
const SHA = /^[0-9a-f]{7,40}$/

/** The image's digest, on the same command line. */
const DIGEST = /^sha256:[0-9a-f]{64}$/

/** A database version's name, which becomes `db/<version>.sqlite` on the VPS
 * and goes into the scripts. No dot, so `<version>.sqlite-wal` and
 * `<version>.sqlite.part` belong to it unambiguously. */
const VERSION = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/** The variable that tells the app which database version to open, as the
 * path inside the container. */
const DATABASE_ENV = 'FILMES_DATABASE'

/** Free room the VPS keeps after a database upload, in bytes: the disk is
 * shared with temestudo and saude. */
export const DISK_MARGIN = 1024 ** 3

/** The VPS paths the scripts touch. On the VPS the root is `/`; in the test
 * it is a temporary folder, and the script is the same. */
export type VpsPaths = ReturnType<typeof vpsPaths>

export function vpsPaths(root = '') {
  const at = (path: string) => `${root}${path}`
  return {
    folder: at(APP.folder),
    /** Where the deploy's files arrive, in the app folder. */
    upload: at(`${APP.folder}/upload`),
    include: at(APP.include),
    vhost: at(APP.vhost),
    config: HOST_CONFIG.map(([name, target]) => [name, at(target)] as const),
    /** The static assets copied from `.output/public/` on deploy and served
     * directly by Nginx (`../nginx/filmes.conf`, #1736). */
    public: at(`${APP.folder}/public`),
    /** The Finder's releases and the channels' links (`finder-release.ts`). */
    android: at(`${APP.folder}/android`),
    siteLogs: at('/var/log/nginx/filmes'),
    /** The folders the vhost and the rotation expect to find. */
    hostFolders: [
      at('/var/log/nginx/filmes'),
      at(`${APP.folder}/acme`),
      at(`${APP.folder}/public`),
      at('/etc/nginx/filmes'),
      // The vhost's proxy_cache_path; Nginx hands it to its workers.
      at('/var/cache/nginx/filmes'),
    ],
    /** The volume, mounted at `/data` in the container: the database
     * versions in `db/` (`<version>.sqlite`, from `db:publish`), and
     * `auth.sqlite` and the sources' cache beside them, outside the swap
     * (ADR 0005). */
    data: at(`${APP.folder}/data`),
    /** The private store of the pinned dumps (`catalog-store-plan.ts`),
     * outside the volume: the app never reads it. */
    catalog: at(`${APP.folder}/catalog`),
    sitesEnabled: at('/etc/nginx/sites-enabled'),
    nginxPid: at('/run/nginx.pid'),
    nginxTOutput: at('/tmp/filmes-nginx-t.txt'),
  }
}

const ON_VPS = vpsPaths()

/** The start of every script on the VPS: stops at the first error, in the
 * app folder. */
export function prologue(paths: VpsPaths = ON_VPS) {
  return `set -euo pipefail\nmkdir -p ${paths.folder}\ncd ${paths.folder}\n`
}

/** The Nginx reload on the swap. The reload starts new workers, which
 * already talk to the new port, and the old ones finish the requests they
 * had. `drain_nginx` waits for their PIDs, kept in `draining`, to exit, up to
 * 30 s, before the old container stops: stopping before gives 502. */
function nginxHelpers(pid: string) {
  return String.raw`reload_nginx() {
  pgrep -P "$(cat ${pid})" >> draining || true
  systemctl reload nginx
}
pass_to_new() {
  docker update --cpu-shares ${APP_CPU_SHARES.live} "$NEW" >/dev/null || echo "Warning: the live app keeps the CPU weight of the warm-up." >&2
  reload_nginx
}
drain_nginx() {
  for i in $(seq 1 300); do
    ALIVE=0
    for P in $(cat draining 2>/dev/null || true); do
      if [ -d "/proc/$P" ]; then ALIVE=1; fi
    done
    if [ "$ALIVE" = 0 ]; then break; fi
    sleep 0.1
  done
  rm -f draining
}`
}

/** The previous image stays, to roll back to it, and the ones before it go.
 * Only `filmes-app` images. The `|| true`: on the first deploy grep finds
 * nothing and exits with 1. */
const OLDER_IMAGES = String.raw`{ docker images ${APP.container} --format '{{.Tag}}' | grep -vx "sha-$SHA" || true; } | tail -n +2 \
  | while read -r TAG; do docker rmi "${APP.container}:$TAG" >/dev/null || true; done`

/** One deploy at a time on the VPS. */
export const LOCK = String.raw`exec 9>publish.lock
flock -w 600 9 || { echo "Another deploy has been running on the VPS for 10 min." >&2; exit 1; }`

/** The image, pulled from the registry and tagged `filmes-app:sha-<sha>`,
 * the name the swap, the rollback and `db:publish` know. With the digest
 * `image-ready.ts` checked, only that image is pulled, wherever the tag points
 * by then. The registry's name goes, so `docker images` keeps one name per image. The static assets
 * Nginx serves come out of it into `upload/public`, for the swap: the image
 * is the only source of what goes live. */
function pullImage(sha: string, digest?: string) {
  const { container, registry, registrySettings } = APP
  const source = digest ? `${registry}@${digest}` : `${registry}:sha-${sha}`
  return String.raw`${LOCK}
ARCH=$(uname -m)
[ "$ARCH" = x86_64 ] || { echo "The image is built for linux/amd64, and the VPS is $ARCH; what was live stays." >&2; exit 1; }
rm -rf upload/public
docker pull -q ${source} >/dev/null || { echo "Could not pull ${source}; what was live stays. If the package is private, make it public: ${registrySettings}" >&2; exit 1; }
docker tag ${source} ${container}:sha-${sha}
docker rmi ${source} >/dev/null
ASSETS=$(docker create ${container}:sha-${sha})
docker cp "$ASSETS:/app/public" upload/public
docker rm "$ASSETS" >/dev/null
echo "Image ${container}:sha-${sha} pulled."
`
}

/** Replaces the variables' lines in `app.env`, adds `set`'s and drops
 * `unset`'s, keeping every other line. The values come from this file or
 * from checked input (`REMOTE`, `ADDON_SETTINGS`): one line, no single
 * quote. */
function setAppEnv(
  set: Readonly<Record<string, string>>,
  unset: readonly string[] = [],
) {
  const names = [...Object.keys(set), ...unset]
  const lines = Object.entries(set).map(([name, value]) => `'${name}=${value}'`)
  const add = lines.length ? `\n    printf '%s\n' ${lines.join(' ')}` : ''
  return String.raw`( umask 077
  { grep -v ${names.map((name) => `-e '^${name}='`).join(' ')} ${APP_ENV} 2>/dev/null || true${add}
  } > ${APP_ENV}.new )
mv -f ${APP_ENV}.new ${APP_ENV}`
}

/** The app's own address: the Google, Trakt and MCP redirects, the Link
 * da Sessão and push are built from it. */
const APP_ORIGIN = `https://${APP.host}`

/** The volume, the places of users.sqlite and of the TV codes in it, the app's
 * address and the Relatórios de falha, on since #2934, in `app.env`, with the
 * source maps' key when the deploy brings it (#2929);
 * the addon settings and MediaFusion's databases the deploy
 * brings, and the addresses of Comet and our MediaFusion for the app while
 * the VPS has what each needs. */
function volumeStep(
  paths: VpsPaths,
  settings: AddonSettings,
  stores?: MediaFusionStores,
  sourceMaps?: string,
) {
  return String.raw`${ensureVolume(paths)}${setAppEnv({
    APP_ORIGIN,
    FILMES_USERS_DB: USERS_DB,
    FILMES_TV_CODES: TV_CODES,
    FILMES_FAILURE_REPORTS: 'on',
    ...(sourceMaps && { FILMES_SOURCE_MAPS_KEY: sourceMaps }),
  })}
echo "users.sqlite is ${USERS_DB}; the app is ${APP_ORIGIN}."
${addonSettings(paths, settings)}${mediafusionStores(paths, stores)}`
}

/** The files of the addon settings that are not addresses, in the addons
 * folder. */
const SETTING_FILES = {
  FILMES_PROWLARR_INDEXERS: 'prowlarr.indexers',
  FILMES_COMET_SETTINGS: 'comet.settings',
  FILMES_MEDIAFUSION_SETTINGS: 'mediafusion.settings',
} as const

/** The kinds of setting the app itself reads, in `app.env`. */
const APP_KINDS: readonly string[] = ['url', 'json', 'cast']

/** The settings the deploy brings: the app's own in `app.env`, the rest in
 * files only root reads, each kept when the deploy does not bring it. The
 * app asks Comet while the VPS has Prowlarr's indexers and Comet's
 * settings. The values reach the VPS inside the script, through ssh's
 * stdin, never on a command line. */
function addonSettings(paths: VpsPaths, settings: AddonSettings) {
  const folder = `${paths.folder}/${ADDONS.folder}`
  const files = Object.entries(SETTING_FILES).map(([name, file]) => {
    const value = settings[name as keyof typeof SETTING_FILES]
    if (value === undefined) return ''
    return String.raw`( umask 077; cat > "${folder}/${file}.new" <<'FILMES_ADDON'
${value}
FILMES_ADDON
)
mv -f "${folder}/${file}.new" "${folder}/${file}"
`
  })
  const own = Object.fromEntries(
    Object.entries(settings).filter(([name]) =>
      APP_KINDS.includes(ADDON_SETTINGS[name as keyof AddonSettings]),
    ),
  )
  return String.raw`install -d -m 700 ${folder}
${files.join('')}${Object.keys(own).length ? `${setAppEnv(own)}\n` : ''}if [ -s "${folder}/${SETTING_FILES.FILMES_PROWLARR_INDEXERS}" ] && [ -s "${folder}/${SETTING_FILES.FILMES_COMET_SETTINGS}" ]; then
${setAppEnv({ FILMES_COMET_URL: ADDONS.comet.url })}
else
${setAppEnv({}, ['FILMES_COMET_URL'])}
fi
`
}

/** MediaFusion's URLs in a file only root reads, written when the deploy
 * brings them and kept when it does not; the app asks our MediaFusion while
 * the file is there, and the public one when it is not. The URLs reach the
 * VPS inside the script, through ssh's stdin, never on a command line. */
function mediafusionStores(paths: VpsPaths, stores?: MediaFusionStores) {
  const file = `${paths.folder}/${ADDONS.folder}/mediafusion.stores`
  const write = stores
    ? String.raw`( umask 077; cat > "${file}.new" <<'FILMES_MEDIAFUSION'
POSTGRES_URI=${stores.postgres}
REDIS_URL=${stores.redis}
FILMES_MEDIAFUSION
)
mv -f "${file}.new" "${file}"
`
    : ''
  return String.raw`${write}if [ -s "${file}" ] && [ -s "${paths.folder}/${ADDONS.folder}/${SETTING_FILES.FILMES_MEDIAFUSION_SETTINGS}" ]; then
${setAppEnv({ FILMES_MEDIAFUSION_URL: ADDONS.mediafusion.url })}
else
${setAppEnv({}, ['FILMES_MEDIAFUSION_URL'])}
fi
`
}

/** The volume the container mounts, owned by its user. Creating it twice
 * changes nothing. */
function ensureVolume(paths: VpsPaths) {
  return String.raw`install -d -m 750 ${paths.data} ${paths.data}/db
chown ${NODE_USER} ${paths.data} ${paths.data}/db
echo "Volume ${paths.data} ready."
`
}

/** What the app needs to push filmes-dados: the remote and the deploy
 * key's text (a GitHub deploy key with write access to that repository
 * only). */
export type DataRepo = { remote: string; key: string }

/** The deploy key in the volume, readable by the container only; the clone
 * of filmes-dados, made once, with that key; the folder of the nightly
 * copies of users.sqlite (#480); and `app.env` with `FILMES_DADOS`,
 * `FILMES_DATA_REMOTE`, `FILMES_DATA_KEY` and `FILMES_BACKUPS`, the rest of
 * the file kept. The backups only run under the sqlite store. The
 * key goes inside the script, which reaches the VPS through ssh's stdin,
 * never on a command line. An existing clone is left as it is: it may hold
 * commits not pushed yet. */
function dataRepo({ remote, key }: DataRepo, paths: VpsPaths) {
  const keyFile = `${paths.data}/${DATA_REPO.key}`
  const knownHosts = `${paths.data}/${DATA_REPO.knownHosts}`
  const clone = `${paths.data}/${DATA_REPO.clone}`
  const backups = `${paths.data}/${DATA_REPO.backups}`
  const text = key.endsWith('\n') ? key : `${key}\n`
  return String.raw`( umask 077; cat > "${keyFile}.new" <<'FILMES_DATA_KEY'
${text}FILMES_DATA_KEY
)
mv -f "${keyFile}.new" "${keyFile}"
touch "${knownHosts}"
chmod 600 "${keyFile}" "${knownHosts}"
if [ ! -d "${clone}/.git" ]; then
  command -v git >/dev/null || { echo "The VPS has no git: run prepare-vps.sh again." >&2; exit 1; }
  rm -rf "${clone}.part"
  GIT_SSH_COMMAND="ssh -F /dev/null -i '${keyFile}' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile='${knownHosts}'" \
    git clone --quiet '${remote}' "${clone}.part"
  mv "${clone}.part" "${clone}"
  chown -R ${NODE_USER} "${clone}"
  echo "filmes-dados cloned into ${clone}."
fi
chown ${NODE_USER} "${keyFile}" "${knownHosts}"
install -d -m 750 "${backups}"
chown ${NODE_USER} "${backups}"
${setAppEnv({
  FILMES_DADOS: `/data/${DATA_REPO.clone}`,
  FILMES_DATA_REMOTE: remote,
  FILMES_DATA_KEY: `/data/${DATA_REPO.key}`,
  FILMES_BACKUPS: `/data/${DATA_REPO.backups}`,
})}
echo "The push of filmes-dados is set in ${APP_ENV}."
`
}

/** The app's updates in the volume (#2757): the folder `app-update.ts
 * publish` publishes into and the key the site signs them with, both
 * named in `app.env`. The key comes from the FILMES_UPDATES_KEY secret
 * inside the script, through ssh's stdin, never on a command line; without
 * it the VPS keeps the key it has. */
const UPDATES = { folder: 'updates', key: 'updates.key' } as const

function updatesKey(key: string, paths: VpsPaths) {
  const keyFile = `${paths.data}/${UPDATES.key}`
  const text = key.endsWith('\n') ? key : `${key}\n`
  return String.raw`( umask 077; cat > "${keyFile}.new" <<'FILMES_UPDATES_KEY'
${text}FILMES_UPDATES_KEY
)
mv -f "${keyFile}.new" "${keyFile}"
chmod 600 "${keyFile}"
install -d -m 750 "${paths.data}/${UPDATES.folder}"
chown ${NODE_USER} "${keyFile}" "${paths.data}/${UPDATES.folder}"
${setAppEnv({
  FILMES_UPDATES: `/data/${UPDATES.folder}`,
  FILMES_UPDATES_KEY: `/data/${UPDATES.key}`,
})}
echo "The app's updates are signed with ${UPDATES.key}."
`
}

/** A runtime version or an update id, which become folder names on the
 * VPS. */
const UPDATE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** The folder of a runtime version's updates on the VPS, which goes into
 * the scripts: only a checked runtime version passes. */
export function updatesFolder(runtime: string, paths: VpsPaths = ON_VPS) {
  if (!UPDATE_SEGMENT.test(runtime))
    throw new Error(`"${runtime}" is not a runtime version.`)
  return `${paths.data}/${UPDATES.folder}/${runtime}`
}

const receiveIn = (root: string) =>
  String.raw`[ -d "${root}" ] || { echo "The VPS has no ${root}: deploy with the FILMES_UPDATES_KEY secret first (frontend/scripts/updates-wizard.sh)." >&2; exit 1; }
install -d -m 750 "${root}/.incoming"`

/** Unpacks the update received in `incoming` into `<folder>/<id>/` once,
 * points `current` at it, ends a rollback and keeps only it and the update
 * before. */
function unpackUpdate({
  root,
  folder,
  incoming,
  id,
  runtime,
  paths,
}: Record<'root' | 'folder' | 'incoming' | 'id' | 'runtime', string> & {
  paths: VpsPaths
}) {
  return String.raw`exec 8>"${root}/.lock"
flock -w 300 8 || { echo "Another update is being published." >&2; exit 1; }
install -d -m 750 "${folder}"
if [ ! -f "${folder}/${id}/update.json" ]; then
  rm -rf "${folder}/${id}.part"
  mkdir "${folder}/${id}.part"
  tar -xf "${incoming}" -C "${folder}/${id}.part" --no-same-owner
  [ -f "${folder}/${id}.part/update.json" ] || { echo "The update has no update.json." >&2; exit 1; }
  mv "${folder}/${id}.part" "${folder}/${id}"
fi
install -d -m 750 "${root}/maps"
if [ -f "${folder}/${id}/${appBundle(id)}" ]; then
  mv -f "${folder}/${id}/${appBundle(id)}" "${root}/maps/"
fi
find "${root}/maps" -name 'finder-*-*.js' -mtime +30 -delete
rm -f "${incoming}"
PREVIOUS=$(cat "${folder}/current" 2>/dev/null || true)
printf '%s
' '${id}' > "${folder}/current.new"
mv -f "${folder}/current.new" "${folder}/current"
rm -f "${folder}/rollback"
for DIR in "${folder}"/*/; do
  NAME=$(basename "$DIR")
  if [ "$NAME" != '${id}' ] && [ "$NAME" != "$PREVIOUS" ]; then rm -rf "$DIR"; fi
done
chown -R ${NODE_USER} "${root}"
echo "Update ${id} is live for runtime ${runtime}."
${deleteOldUpdates({ updates: root, android: paths.android, logs: paths.siteLogs })}`
}

/** Publishing an update of the app's JS (#2757): the export, tarred, goes to
 * `updates/.incoming/`, unpacks into `<runtime>/<id>/`, and `current` names
 * it; the folder of the update before stays for a rollback, older ones go, and
 * so do the runtime versions nobody needs (`old-updates.ts`). A
 * new update ends a rollback to the embedded bundle. Its sealed source map
 * (#2935) goes to `updates/maps/` for the 30 days a report may wait. The site serves it at
 * once (`frontend/src/platform/app-updates.ts`): no swap. */
export function appUpdatePlan({
  runtime,
  id,
  tar,
  paths = ON_VPS,
}: {
  runtime: string
  id: string
  /** The local tar of the export, with `update.json` at its root. */
  tar: string
  paths?: VpsPaths
}): Step[] {
  for (const [name, value] of [
    ['runtime version', runtime],
    ['update id', id],
  ])
    if (!UPDATE_SEGMENT.test(value))
      throw new Error(`"${value}" is not an ${name}.`)
  const root = `${paths.data}/${UPDATES.folder}`
  const incoming = `${root}/.incoming/${id}.tar`
  const folder = updatesFolder(runtime, paths)
  return [
    {
      name: 'Receive',
      script: receiveIn(root),
      send: { file: tar, to: incoming },
    },
    {
      name: 'Publish',
      script: unpackUpdate({ root, folder, incoming, id, runtime, paths }),
    },
  ]
}

/** The sealed source map of the JS inside an APK (#2935), beside those of the
 * updates; it stays, as the APK does. */
export function apkMapPlan({
  name,
  file,
  paths = ON_VPS,
}: {
  name: string
  file: string
  paths?: VpsPaths
}): Step[] {
  const root = `${paths.data}/${UPDATES.folder}`
  const incoming = `${root}/.incoming/${name}`
  return [
    {
      name: 'Receive',
      script: receiveIn(root),
      send: { file, to: incoming },
    },
    {
      name: 'Keep the map',
      script: String.raw`install -d -m 750 "${root}/maps"
mv -f "${incoming}" "${root}/maps/${name}"
chown -R ${NODE_USER} "${root}/maps"`,
    },
  ]
}

function checkDataRepo({ remote, key }: DataRepo) {
  if (!REMOTE.test(remote))
    throw new Error('FILMES_DATA_REMOTE is not a git URL.')
  if (!PRIVATE_KEY.test(key))
    throw new Error('FILMES_DATA_DEPLOY_KEY is not a private key.')
}

/** Which image the swap starts: a deploy's SHA, or the one already live,
 * read from `live` on the VPS. Either way it lands in `$SHA`. */
type Image = { sha: string } | 'live'

/** Which database version the new container opens, in `$DB`: the live one
 * (`db-live`, none before the first `db:publish`), a version just uploaded
 * or asked for, or the one before the live one (`db-previous`). */
type Database = 'live' | { version: string } | 'previous'

function chooseImage(image: Image) {
  if (image !== 'live') return `SHA=${image.sha}`
  return String.raw`SHA=$(cat live 2>/dev/null || true)
[ -n "$SHA" ] || { echo "No app is live on the VPS: publish the app first (vps.ts --publish)." >&2; exit 1; }`
}

function chooseDatabase(database: Database, paths: VpsPaths) {
  const pick =
    database === 'live'
      ? 'DB=$(cat db-live 2>/dev/null || true)'
      : database === 'previous'
        ? String.raw`DB=$(cat db-previous 2>/dev/null || true)
[ -n "$DB" ] || { echo "The VPS kept no previous database: give the version." >&2; exit 1; }`
        : `DB=${database.version}`
  return String.raw`${pick}
DB_ENV=()
if [ -n "$DB" ]; then
  [ -f "${paths.data}/db/$DB.sqlite" ] || { echo "The VPS does not have the database $DB." >&2; exit 1; }
  DB_ENV=(-e "${DATABASE_ENV}=/data/db/$DB.sqlite")
fi`
}

function swapConfig(paths: VpsPaths) {
  const { vhost, config, sitesEnabled } = paths
  const targets = config.map(([, target]) => `"${target}"`).join(' ')
  const install = String.raw`install -d -m 755 ${paths.hostFolders.join(' ')}
if [ -d upload/public ]; then cp -a upload/public/. "${paths.public}/"; fi
for FILE in ${targets}; do
  if [ -f "$FILE" ]; then cp -a "$FILE" "$FILE.previous"; else rm -f "$FILE.previous"; fi
done
${config.map(([name, target]) => `install -o root -g root -m 644 upload/${name} "${target}"`).join('\n')}
ln -sfn "${vhost}" ${sitesEnabled}/filmes.conf
# The temporary vhost from prepare-vps.sh has already done its job.
rm -f ${sitesEnabled}/filmes-acme.conf`
  const undo = String.raw`  for FILE in ${targets}; do
    if [ -f "$FILE.previous" ]; then mv -f "$FILE.previous" "$FILE"; else rm -f "$FILE"; fi
  done
  if [ ! -f "${vhost}" ]; then rm -f ${sitesEnabled}/filmes.conf; fi`
  return { install, undo }
}

/** Runs `data-store.mjs` in a throwaway container of `filmes-app:sha-$SHA`
 * against `/data/db/<version>.sqlite`, passing the version name safely as a
 * positional argument. */
function opsDatabaseHelpers(paths: VpsPaths) {
  const { container } = APP
  return String.raw`schema_status() {
  printf '%s' "$1" | sed -n 's/.*"status":"\([a-z_]*\)".*/\1/p'
}
check_db_schema() {
  docker run --rm --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    -e VOLUME=/data -v ${paths.data}:/data "${container}:sha-$SHA" \
    sh -c 'exec ${OPS} migrate-check "$VOLUME/db/$1.sqlite"' _ "$1"
}
migrate_db_copy() {
  docker run --rm --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    -e VOLUME=/data -v ${paths.data}:/data "${container}:sha-$SHA" \
    sh -c 'exec ${OPS} migrate "$VOLUME/db/$1.sqlite" "$VOLUME/db/$2.sqlite"' _ "$1" "$2"
}`
}

/** Checks whether the live database matches `sha-$SHA`, migrates a coherent
 * copy when a migration path exists, or fails closed when none does (#1834).
 * Leaves the live database untouched on every path. */
function prepareDatabaseForPublish(paths: VpsPaths) {
  const dbDir = `${paths.data}/db`
  return String.raw`${opsDatabaseHelpers(paths)}
MIGRATED_DB=
if [ -n "$DB" ]; then
  CHECK_OUT=$(check_db_schema "$DB") || {
    echo "Could not check the schema of database $DB for sha-$SHA; what was live stays. $CHECK_OUT" >&2
    exit 1
  }
  STATUS=$(schema_status "$CHECK_OUT")
  case "$STATUS" in
    up_to_date) ;;
    rebuild_required)
      echo "The image sha-$SHA was built for another schema than the database ${'$'}{DB}; what was live stays. Build and publish its database: pnpm db:publish --build --sha $SHA." >&2
      exit 1 ;;
    migratable)
      TARGET_DB="migrated-${'$'}{SHA:0:7}-$(date -u +%Y%m%d-%H%M%S)"
      if compgen -G "${dbDir}/$TARGET_DB.sqlite*" >/dev/null; then
        TARGET_DB="migrated-${'$'}{SHA:0:7}-$(date -u +%Y%m%d-%H%M%S)-$$"
      fi
      ! compgen -G "${dbDir}/$TARGET_DB.sqlite*" >/dev/null || { echo "The VPS already has the database $TARGET_DB; what was live stays." >&2; exit 1; }
      SRC_SIZE=$(stat -c %s "${dbDir}/$DB.sqlite")
      WAL_SIZE=$(stat -c %s "${dbDir}/$DB.sqlite-wal" 2>/dev/null || echo 0)
      FREE=$(df -PB1 "${dbDir}" | awk 'NR == 2 { print $4 }')
      NEED=$(( SRC_SIZE + WAL_SIZE + ${DISK_MARGIN} ))
      if [ "$FREE" -lt "$NEED" ]; then
        echo "The VPS has $FREE bytes free in ${dbDir}; migrating $DB needs $NEED, with 1 GB left for the neighbours. What was live stays." >&2
        exit 1
      fi
      echo "Migrating a copy of $DB to $TARGET_DB for sha-$SHA."
      if ! MIG_OUT=$(migrate_db_copy "$DB" "$TARGET_DB"); then
        rm -f "${dbDir}/$TARGET_DB.sqlite" "${dbDir}/$TARGET_DB.sqlite.part" \
          "${dbDir}/$TARGET_DB.sqlite-wal" "${dbDir}/$TARGET_DB.sqlite-shm" "${dbDir}/$TARGET_DB.sqlite-journal" \
          "${dbDir}/$TARGET_DB.sqlite.part-wal" "${dbDir}/$TARGET_DB.sqlite.part-shm" "${dbDir}/$TARGET_DB.sqlite.part-journal"
        echo "Migration of $DB failed; what was live stays. $MIG_OUT" >&2
        exit 1
      fi
      if [ ! -f "${dbDir}/$TARGET_DB.sqlite" ] || [ "$(head -c 15 "${dbDir}/$TARGET_DB.sqlite")" != "SQLite format 3" ]; then
        rm -f "${dbDir}/$TARGET_DB.sqlite"*
        echo "Migration did not produce a SQLite database at $TARGET_DB; what was live stays." >&2
        exit 1
      fi
      # The copy came from the same dumps: the store keeps them for it too.
      MANIFEST="${paths.catalog}/manifests/$DB"
      if [ -f "$MANIFEST" ]; then
        cp "$MANIFEST" "${paths.catalog}/manifests/$TARGET_DB" || echo "Warning: the store has no manifest for $TARGET_DB." >&2
      fi
      MIGRATED_DB="$TARGET_DB"
      DB="$TARGET_DB"
      DB_ENV=(-e "${DATABASE_ENV}=/data/db/$DB.sqlite")
      echo "Database $DB migrated from $(cat db-live)." ;;
    *)
      echo "Unexpected schema check answer for $DB ($CHECK_OUT); what was live stays." >&2
      exit 1 ;;
  esac
fi`
}

/** Picks `db-live` or `db-previous` when rolling back to `sha-$SHA` so a
 * rollback after a migrated deploy restores the matching untouched database,
 * failing closed if neither matches (#1834). Never runs a migration. */
function prepareDatabaseForRollback(paths: VpsPaths) {
  const dbDir = `${paths.data}/db`
  return String.raw`${opsDatabaseHelpers(paths)}
ROLLBACK_FALLBACK_PREV=0
if [ -n "$DB" ]; then
  CHECK_RC=0
  CHECK_OUT=$(check_db_schema "$DB") || CHECK_RC=$?
  if [ "$CHECK_RC" = 0 ]; then
    STATUS=$(schema_status "$CHECK_OUT")
    case "$STATUS" in
      up_to_date) ;;
      migratable|rebuild_required)
        PREV_DB=$(cat db-previous 2>/dev/null || true)
        if [ -n "$PREV_DB" ] && [ "$PREV_DB" != "$DB" ] && [ -f "${dbDir}/$PREV_DB.sqlite" ]; then
          PREV_OUT=$(check_db_schema "$PREV_DB") || {
            echo "Could not check previous database $PREV_DB for rollback to sha-$SHA; what was live stays. $PREV_OUT" >&2
            exit 1
          }
          PREV_STATUS=$(schema_status "$PREV_OUT")
          if [ "$PREV_STATUS" = up_to_date ]; then
            echo "Rolling back database from $DB to $PREV_DB to match sha-$SHA."
            DB="$PREV_DB"
            DB_ENV=(-e "${DATABASE_ENV}=/data/db/$DB.sqlite")
          else
            echo "Neither live database $DB nor previous database $PREV_DB matches sha-$SHA's schema; what was live stays." >&2
            exit 1
          fi
        else
          echo "The live database $DB does not match sha-$SHA's schema and no matching previous database is kept; what was live stays." >&2
          exit 1
        fi ;;
      *)
        echo "Unexpected schema check answer for $DB ($CHECK_OUT); what was live stays." >&2
        exit 1 ;;
    esac
  elif [ "$CHECK_RC" = 2 ] && printf '%s' "$CHECK_OUT" | grep -q 'Usage: pnpm data:import'; then
    ROLLBACK_FALLBACK_PREV=1
  else
    echo "Could not check the schema of database $DB for rollback to sha-$SHA; what was live stays. $CHECK_OUT" >&2
    exit 1
  fi
fi`
}

/** How many times the swap asks the new container, 2 s apart: the reload
 * and the warm-up take about 100 s on the VPS (#1798), and the homes made
 * ahead (#2795) up to 2 minutes more. */
const PROBE_TRIES = 180

/** Keeps what a container that is about to go wrote (#3406): the errors and
 * the engine's lines, with their time. The request lines stay out, since
 * Nginx's access log has them. The privacy policy gives this log 14 days: a
 * line goes in at most 3 days old, and `logrotate-filmes` deletes it at most
 * 11 days later. The file never passes 20 MB: the oldest lines go. A log that
 * cannot be kept never stops the swap. */
const KEEP_LOG = String.raw`keep_log() {
  (
    umask 077
    mkdir -p logs && {
      echo "== $2"
      docker logs --timestamps --since 72h "$1" 2>&1 | grep -vE '^[^ ]+ [A-Z]+ /[^ ]* [0-9]+ [0-9]+ms( serverWait [0-9]+ms)?$' || true
    } >> logs/app.log && tail -c 20000000 logs/app.log > logs/app.log.cut && mv -f logs/app.log.cut logs/app.log
  ) || echo "Warning: the log of $1 was not kept." >&2
}`

/** Asks the new container on `$PORT` until it answers, in `$UP`. */
const WAIT_FOR_NEW = String.raw`wait_for_new() {
  # With a database, the probe is /saude, which opens it: code of another
  # schema than the database's says banco-desatualizado and is refused at once.
  # It says aquecendo while the new app warms up, a minute or more of a held
  # event loop on the VPS's one vCPU (#1798): Nginx stays on the old one until
  # ok. Before the first db:publish there is none, and / is enough.
  PROBE=/saude
  [ -n "$DB" ] || PROBE=/
  UP=0
  for i in $(seq 1 ${PROBE_TRIES}); do
    ANSWER=$(curl -s -H 'Host: ${APP.host}' -H 'X-Forwarded-Proto: https' -w ' %{http_code}' "http://127.0.0.1:$PORT$PROBE" 2>/dev/null || true)
    case "$ANSWER" in
      *' 200') UP=1; break ;;
      banco-desatualizado*) UP=outdated; break ;;
    esac
    sleep 2
  done
}`

/** Starts the new container and waits until it is warm. Then it says how long
 * that took and what the engine timed of it, for the deploy's log. */
function startAndProbe(paths: VpsPaths) {
  const { container, ports } = APP
  return String.raw`LIVE=$(grep -o '127\.0\.0\.1:[0-9]*' "$INCLUDE" 2>/dev/null | head -n 1 | cut -d: -f2 || true)
if [ "$LIVE" = "${ports[0]}" ]; then PORT=${ports[1]}; else PORT=${ports[0]}; fi
probe_new_container() {
  docker rm -f "$NEW" >/dev/null 2>&1 || true
  docker network inspect ${ADDONS.network} >/dev/null 2>&1 || docker network create ${ADDONS.network} >/dev/null
  ENV_FILE=()
  if [ -f ${APP_ENV} ]; then ENV_FILE=(--env-file ${APP_ENV}); fi
  if grep -qx 'FILMES_CINEMARK=1' app.env 2>/dev/null; then
    ENV_FILE+=(--mount=type=volume,src=filmes-cinemark-run,dst=/run/cinemark,readonly)
  fi
  docker run -d --name "$NEW" --restart unless-stopped --init \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    --log-opt max-size=10m --log-opt max-file=3 "${'$'}{ENV_FILE[@]}" "${'$'}{DB_ENV[@]}" \
    --memory ${APP_MEMORY.limit} --memory-swap ${APP_MEMORY.withSwap} -e NODE_OPTIONS=${APP_MEMORY.nodeOptions} \
    --cpu-shares ${APP_CPU_SHARES.warming} \
    --network ${ADDONS.network} -v ${paths.data}:/data \
    -p "127.0.0.1:$PORT:3000" "${container}:sha-$SHA" >/dev/null
  wait_for_new
}
WARMING=$SECONDS
probe_new_container
if [ "$UP" = outdated ] && [ "${'$'}{ROLLBACK_FALLBACK_PREV:-0}" = 1 ]; then
  PREV_DB=$(cat db-previous 2>/dev/null || true)
  if [ -n "$PREV_DB" ] && [ "$PREV_DB" != "$DB" ] && [ -f "${paths.data}/db/$PREV_DB.sqlite" ]; then
    echo "Rolling back database from $DB to $PREV_DB to match sha-$SHA."
    DB="$PREV_DB"
    DB_ENV=(-e "${DATABASE_ENV}=/data/db/$DB.sqlite")
    probe_new_container
  fi
fi
if [ "$UP" = outdated ]; then
  echo "The image sha-$SHA was built for another schema than the database ${'$'}{DB}; what was live stays. Build and publish its database: pnpm db:publish --build --sha $SHA." >&2
  keep_log "$NEW" "sha-$SHA, refused"
  docker rm -f "$NEW" >/dev/null
  if [ -n "${'$'}{MIGRATED_DB:-}" ]; then rm -f "${paths.data}/db/$MIGRATED_DB.sqlite"*; fi
  exit 1
fi
if [ "$UP" != 1 ]; then
  echo "The new app did not answer on $PROBE at port $PORT; what was live stays. Last logs:" >&2
  docker logs --tail 50 "$NEW" >&2
  keep_log "$NEW" "sha-$SHA, refused"
  docker rm -f "$NEW" >/dev/null
  if [ -n "${'$'}{MIGRATED_DB:-}" ]; then rm -f "${paths.data}/db/$MIGRATED_DB.sqlite"*; fi
  exit 1
fi
echo "The new app answered after $((SECONDS - WARMING)) s; $WARMING s went before it started."
docker logs "$NEW" 2>&1 | grep -E '^engine: .*[0-9]ms\)?$' || true`
}

/** Deletes every database file in `db/` except `db-live` and `db-previous`. */
function pruneOlderDatabasesBody(paths: VpsPaths) {
  return String.raw`KEEP_LIVE=$(cat db-live)
KEEP_PREVIOUS=$(cat db-previous 2>/dev/null || true)
for FILE in ${paths.data}/db/*; do
  [ -e "$FILE" ] || continue
  NAME=$(basename "$FILE")
  VERSION=${'$'}{NAME%%.*}
  if [ "$VERSION" != "$KEEP_LIVE" ] && [ "$VERSION" != "$KEEP_PREVIOUS" ]; then
    rm -f "$FILE"
    echo "Deleted db/$NAME."
  fi
done`
}

/** What a container goes through once Nginx passes to it, and once it no
 * longer does. */
const PROMOTE_AND_RETIRE = String.raw`# Nginx already passes to the new container: it takes the app's name and the
# pointers name its image and database. Each line may be the last one that
# ran, and all of it runs again then.
promote() {
  if docker inspect "$NEW" >/dev/null 2>&1; then
    if docker inspect ${APP.container} >/dev/null 2>&1; then docker rename ${APP.container} "$OLD"; fi
    docker rename "$NEW" ${APP.container}
  fi
  LIVE_BEFORE=$(cat live 2>/dev/null || true)
  if [ -n "$LIVE_BEFORE" ] && [ "$LIVE_BEFORE" != "$SHA" ]; then echo "$LIVE_BEFORE" > previous; fi
  echo "$SHA" > live
  if [ -n "$DB" ]; then
    DB_BEFORE=$(cat db-live 2>/dev/null || true)
    if [ -n "$DB_BEFORE" ] && [ "$DB_BEFORE" != "$DB" ]; then echo "$DB_BEFORE" > db-previous; fi
    echo "$DB" > db-live
  fi
  rm -f switching
}
# The container Nginx left goes, once its requests are done.
retire_old() {
  docker inspect "$OLD" >/dev/null 2>&1 || return 0
  drain_nginx
  docker stop --timeout 30 "$OLD" >/dev/null || true
  IMAGE=$(docker inspect -f '{{.Config.Image}}' "$OLD" || echo unknown)
  keep_log "$OLD" "${'$'}{IMAGE#${APP.container}:}, replaced"
  docker rm -f "$OLD" >/dev/null
}`

/** What the scripts that touch the app's containers share. */
function swapHelpers(paths: VpsPaths) {
  return String.raw`INCLUDE=${paths.include}
NEW=${APP.container}-next
OLD=${APP.container}-old
${KEEP_LOG}
${nginxHelpers(paths.nginxPid)}
${WAIT_FOR_NEW}
# The configuration of before, when Nginx refuses the new one.
undo_switch() {
  if [ -f "$INCLUDE.previous" ]; then mv -f "$INCLUDE.previous" "$INCLUDE"; else rm -f "$INCLUDE"; fi
  if [ "$CONFIG" = 1 ]; then
${swapConfig(paths).undo}
  fi
}
${PROMOTE_AND_RETIRE}`
}

/** Ends what a deploy that died left halfway, before anything else touches
 * the containers. `switching` says which one was going live, on which port:
 * with the include already on that port, Nginx may pass to it at any reload,
 * so the switch is finished, or undone when it does not answer or Nginx
 * refuses it. Without this the next deploy would delete the container the
 * visitors are on. */
function settle() {
  const { container } = APP
  return String.raw`if [ -f switching ]; then
  { read -r PORT; read -r CONFIG; read -r SHA; read -r DB; } < switching
  if grep -q "127\.0\.0\.1:$PORT\$" "$INCLUDE" 2>/dev/null; then
    UP=1
    if docker inspect "$NEW" >/dev/null 2>&1; then wait_for_new; fi
    if [ "$UP" = 1 ] && nginx -t 2>/dev/null; then
      if docker inspect "$NEW" >/dev/null 2>&1; then pass_to_new; fi
      promote
      echo "Finished the swap to sha-$SHA, which another deploy left halfway."
    else
      undo_switch
      if ! docker inspect ${container} >/dev/null 2>&1 && docker inspect "$OLD" >/dev/null 2>&1; then docker rename "$OLD" ${container}; fi
      if nginx -t; then reload_nginx; drain_nginx; fi
      keep_log "$NEW" "sha-$SHA, refused"
      docker rm -f "$NEW" >/dev/null 2>&1 || true
      echo "Undid the swap to sha-$SHA, which another deploy left halfway."
    fi
  fi
  rm -f switching
fi
retire_old`
}

/** Only settles, before a rollback reads which deploy is the previous one. */
export const settleScript = (paths: VpsPaths = ON_VPS) =>
  `${LOCK}\n${swapHelpers(paths)}\n${settle()}\n`

/** The swap with no downtime window. The new container starts on the pair's
 * free port, next to the old one, and Nginx only passes to it after it
 * answers. The new one then takes the app's name and the pointers, and the
 * old one stops after Nginx's old workers finish the requests they had: here,
 * or with `keepOld` in a later step (`retireOld`), so the live site is checked
 * without waiting for it. If something fails before the reload, what was live
 * stays live, and so do `live` and `db-live`; a script that dies after it is
 * finished by the next one (`settle`).
 *
 * Every swap passes the database version: an app deploy keeps the live one
 * (or migrates a copy when `allowMigrate` is set and a migration path exists),
 * a rollback restores `db-previous` when `allowRollbackDb` is set and the live
 * database no longer matches, and a `db:publish` starts the live image with a
 * new one.
 *
 * With `withConfig`, the vhost and the rotation that came in `upload/` go in
 * together with the new port, and go back to what they were if `nginx -t`
 * refuses. */
function swapApp(
  {
    image,
    database,
    withConfig,
    allowMigrate = false,
    allowRollbackDb = false,
    keepOld = false,
  }: {
    image: Image
    database: Database
    withConfig: boolean
    allowMigrate?: boolean
    allowRollbackDb?: boolean
    keepOld?: boolean
  },
  paths: VpsPaths,
) {
  const { container, host } = APP
  const prepareDatabase = allowMigrate
    ? prepareDatabaseForPublish(paths)
    : allowRollbackDb
      ? prepareDatabaseForRollback(paths)
      : ''
  return String.raw`${LOCK}
${swapHelpers(paths)}
${settle()}
${chooseImage(image)}
docker image inspect "${container}:sha-$SHA" >/dev/null 2>&1 || { echo "The VPS does not have the image ${container}:sha-$SHA." >&2; exit 1; }
${chooseDatabase(database, paths)}
${prepareDatabase}
${startAndProbe(paths)}
mkdir -p "$(dirname "$INCLUDE")"
CONFIG=${withConfig ? 1 : 0}
printf '%s\n' "$PORT" "$CONFIG" "$SHA" "$DB" > switching.new
mv -f switching.new switching
if [ -f "$INCLUDE" ]; then cp -a "$INCLUDE" "$INCLUDE.previous"; else rm -f "$INCLUDE.previous"; fi
${withConfig ? swapConfig(paths).install : ''}
printf '# 127.0.0.1:%s\nset $filmes_version %s;\nproxy_pass http://filmes_%s;\n' "$PORT" "$SHA" "$PORT" > "$INCLUDE"
if ! nginx -t 2>${paths.nginxTOutput}; then
  cat ${paths.nginxTOutput} >&2
  undo_switch
  rm -f switching
  keep_log "$NEW" "sha-$SHA, refused"
  docker rm -f "$NEW" >/dev/null
  if [ -n "${'$'}{MIGRATED_DB:-}" ]; then rm -f "${paths.data}/db/$MIGRATED_DB.sqlite"*; fi
  echo "nginx -t refused the new configuration; the old app stays live." >&2
  exit 1
fi
pass_to_new
promote
echo "App sha-$SHA live on port $PORT${'$'}{DB:+, with the database $DB}, for ${host}."
if [ -n "${'$'}{MIGRATED_DB:-}" ]; then
${pruneOlderDatabasesBody(paths)}
fi
${keepOld ? '' : `retire_old\n${cleanUp(paths)}`}`
}

/** Deletes the site's assets no version used for `KEPT_DAYS` (#5526). Those of
 * the live version and of the one a rollback returns to count as used now: a
 * file has the date of its build, and a version may be live for weeks. So an open tab
 * has the days counted from when its version left. When it cannot read what a
 * version has, it deletes nothing. The swap is over by now: a failure is only said. */
function deleteOldAssets(paths: VpsPaths) {
  return String.raw`mark_used_assets() {
  VERSIONS=$SHA
  if [ -e previous ]; then
    PREVIOUS_SHA=$(cat previous) && [ -n "$PREVIOUS_SHA" ] || return 1
    VERSIONS="$SHA $PREVIOUS_SHA"
  fi
  rm -rf upload/in-use && mkdir -p upload/in-use || return 1
  for VERSION in $VERSIONS; do
    BOX=$(docker create "${APP.container}:sha-$VERSION") || return 1
    COPIED=1
    docker cp "$BOX:/app/public/assets" "upload/in-use/$VERSION" || COPIED=0
    docker rm "$BOX" >/dev/null || true
    [ "$COPIED" = 1 ] && [ -n "$(ls -A "upload/in-use/$VERSION")" ] || return 1
    find "upload/in-use/$VERSION" -type f -printf '%P\0' | (cd "${paths.public}/assets" && xargs -0r touch -c --) || return 1
  done
}
if mark_used_assets; then
  GONE=$(find "${paths.public}/assets" -type f -mmin +${KEPT_DAYS * 24 * 60} -print -delete | wc -l) || true
  echo "Old site assets: $GONE files deleted."
else
  echo "Old site assets: nothing deleted, could not read what the live and the previous versions use."
fi
rm -rf upload/in-use`
}

/** The older images, the assets of the upload and the old ones of the site.
 * `$SHA` is the live one. The assets go first: they need the images. */
function cleanUp(paths: VpsPaths) {
  return String.raw`${deleteOldAssets(paths)}
${OLDER_IMAGES}
rm -rf upload/public
`
}

/** The end of a swap made with `keepOld`. */
function retireOld(paths: VpsPaths) {
  return String.raw`${LOCK}
${swapHelpers(paths)}
${settle()}
SHA=$(cat live)
${cleanUp(paths)}`
}

/** Adds Prowlarr's starting indexers, in a throwaway container of Comet's
 * image (it has Python; its entrypoint is Comet's server) on the indexers network: only when Prowlarr has
 * none, so an indexer the owner removes on Prowlarr's page stays removed.
 * An indexer Prowlarr refuses is said and skipped. */
const SEED_INDEXERS = String.raw`import json, os, sys, urllib.error, urllib.request
BASE = "http://${ADDONS.prowlarr.container}:9696/api/v1/"
KEY = os.environ["PROWLARR__AUTH__APIKEY"]
def call(path, body=None):
    request = urllib.request.Request(
        BASE + path,
        data=None if body is None else json.dumps(body).encode(),
        headers={"X-Api-Key": KEY, "Content-Type": "application/json"},
        method="GET" if body is None else "POST",
    )
    with urllib.request.urlopen(request, timeout=60) as reply:
        return json.load(reply)
if call("indexer"):
    sys.exit(0)
schema = {i["definitionName"]: i for i in call("indexer/schema")}
for name in sys.argv[1:]:
    if name not in schema:
        print("Prowlarr has no indexer " + name + ".", file=sys.stderr)
        continue
    try:
        call("indexer", dict(schema[name], enable=True, appProfileId=1))
        print("Prowlarr: added " + name + ".")
    except urllib.error.HTTPError as error:
        print("Prowlarr refused " + name + " (" + str(error.code) + ").", file=sys.stderr)
`

/** Comet and Prowlarr, after the swap: the app is already live, and it
 * answers without Comet. The Prowlarr key is made once, in a file only root
 * reads, and reaches the containers through their env files, never a
 * command line. A container is replaced only when its image, flags or env
 * file changed (`<name>.spec`); Comet's SQLite and Prowlarr's settings stay
 * in their folders across deploys. Prowlarr gets its indexers before Comet
 * first starts, because a title Comet looks up with no indexer is kept as
 * having nothing for a week. Nothing here prints the key or the containers'
 * logs, which go to the deploy's public log. */
function addonsStep(paths: VpsPaths) {
  return `${LOCK}\n${addonsSetup(paths)}${addonsStart()}`
}

/** The folders, the key, the env files, the networks and the images. */
function addonsSetup(paths: VpsPaths) {
  const { comet, prowlarr, network, indexers } = ADDONS
  return String.raw`ADDONS=${paths.folder}/${ADDONS.folder}
install -d -m 700 "$ADDONS"
if [ ! -s "$ADDONS/${SETTING_FILES.FILMES_PROWLARR_INDEXERS}" ] || [ ! -s "$ADDONS/${SETTING_FILES.FILMES_COMET_SETTINGS}" ]; then
  for NAME in ${comet.container} ${prowlarr.container}; do
    if docker inspect "$NAME" >/dev/null 2>&1; then docker rm -f "$NAME" >/dev/null || true; rm -f "$ADDONS/$NAME.spec"; fi
  done
  echo "Warning: Comet and Prowlarr are off: the deploy has no FILMES_PROWLARR_INDEXERS and FILMES_COMET_SETTINGS."
  exit 0
fi
install -d -m 750 "$ADDONS/comet" "$ADDONS/prowlarr"
chown ${NODE_USER} "$ADDONS/comet" "$ADDONS/prowlarr"
if [ ! -s "$ADDONS/prowlarr.key" ]; then
  ( umask 077; od -An -N16 -tx1 /dev/urandom | tr -d ' \n' > "$ADDONS/prowlarr.key" )
fi
KEY=$(cat "$ADDONS/prowlarr.key")
( umask 077
  printf '%s\n' PUID=1000 PGID=1000 TZ=America/Sao_Paulo "PROWLARR__AUTH__APIKEY=$KEY" \
    PROWLARR__AUTH__METHOD=External PROWLARR__LOG__ANALYTICSENABLED=False > "$ADDONS/prowlarr.env"
  { cat "$ADDONS/${SETTING_FILES.FILMES_COMET_SETTINGS}"
    printf '%s\n' TZ=America/Sao_Paulo DATABASE_TYPE=sqlite DATABASE_PATH=data/comet.db \
      USE_GUNICORN=False FASTAPI_WORKERS=1 EXECUTOR_MAX_WORKERS=1 BACKGROUND_SCRAPER_ENABLED=False \
      ANIME_MAPPING_ENABLED=False DOWNLOAD_GENERIC_TRACKERS=False LIVE_SCRAPE_TIMEOUT=8 \
      PROWLARR_URL=http://${prowlarr.container}:9696 "PROWLARR_API_KEY=$KEY"
  } > "$ADDONS/comet.env" )
for NET in ${network} ${indexers}; do
  docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null
done
for IMAGE in ${comet.image} ${prowlarr.image}; do
  docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull -q "$IMAGE" >/dev/null \
    || { echo "Could not pull $IMAGE; the app is live without the change to its addons." >&2; exit 1; }
done
`
}

/** Prowlarr, its indexers, then Comet. */
function addonsStart() {
  const { comet, prowlarr, network, indexers, cpuShares } = ADDONS
  const common = `--restart unless-stopped --cpu-shares ${cpuShares} --security-opt no-new-privileges --log-opt max-size=10m --log-opt max-file=3`
  return String.raw`# Starts the container with the flags given, unless it runs with those
# already: 0 when it started it, 1 when it was left alone.
start_addon() {
  local NAME=$1 ENV_FILE=$2; shift 2
  local SPEC
  SPEC="$* $(sha256sum < "$ENV_FILE")"
  if docker inspect "$NAME" >/dev/null 2>&1 && [ "$(cat "$ADDONS/$NAME.spec" 2>/dev/null)" = "$SPEC" ]; then return 1; fi
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" --env-file "$ENV_FILE" "$@" >/dev/null
  printf '%s' "$SPEC" > "$ADDONS/$NAME.spec"
}
if start_addon ${prowlarr.container} "$ADDONS/prowlarr.env" ${common} \
  --cap-drop ALL --cap-add CHOWN --cap-add SETUID --cap-add SETGID --cap-add DAC_OVERRIDE --cap-add FOWNER \
  --tmpfs /tmp --memory ${prowlarr.memory} --memory-swap ${prowlarr.withSwap} --cpus ${prowlarr.cpus} \
  --network ${indexers} -v "$ADDONS/prowlarr:/config" -p 127.0.0.1:${prowlarr.port}:9696 ${prowlarr.image}; then
  echo "Prowlarr started."
fi
UP=0
for i in $(seq 1 60); do
  if curl -fs -o /dev/null http://127.0.0.1:${prowlarr.port}/ping; then UP=1; break; fi
  sleep 2
done
[ "$UP" = 1 ] || { echo "Prowlarr did not answer on 127.0.0.1:${prowlarr.port}; the app is live, and Comet stays as it was." >&2; exit 1; }
docker run --rm -i --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  --user ${NODE_USER} --network ${indexers} --env-file "$ADDONS/prowlarr.env" --entrypoint python ${comet.image} \
  - $(cat "$ADDONS/${SETTING_FILES.FILMES_PROWLARR_INDEXERS}") <<'FILMES_SEED' || echo "Could not add Prowlarr's indexers; add them on its page." >&2
${SEED_INDEXERS}FILMES_SEED
if start_addon ${comet.container} "$ADDONS/comet.env" ${common} --init \
  --read-only --tmpfs /tmp:size=64m --cap-drop ALL --user ${NODE_USER} \
  --memory ${comet.memory} --memory-swap ${comet.withSwap} --cpus ${comet.cpus} \
  --network ${network} -v "$ADDONS/comet:/app/data" ${comet.image}; then
  docker network connect ${indexers} ${comet.container}
  echo "Comet started."
fi
echo "Comet answers the app at ${comet.url}; Prowlarr's page is on 127.0.0.1:${prowlarr.port}."
`
}

/** Our MediaFusion, after the swap and before Comet: it never fails the
 * deploy, and without its databases it is stopped and the app asks the
 * public one. Its secret key is made once, in a file only root reads; the
 * env file joins it to the URLs, the search settings the deploy brought
 * (`FILMES_MEDIAFUSION_SETTINGS`) and MediaFusion's own: no scheduler (no
 * worker runs), no watchdog pinging debrid services, and few database
 * connections, closed when idle. The container is replaced
 * only when its image, flags or env file changed. Nothing here prints the
 * URLs, the key or the container's log. */
function mediafusionStep(paths: VpsPaths) {
  const { mediafusion, network, cpuShares } = ADDONS
  const name = mediafusion.container
  return String.raw`ADDONS=${paths.folder}/${ADDONS.folder}
install -d -m 700 "$ADDONS"
if [ ! -s "$ADDONS/mediafusion.stores" ] || [ ! -s "$ADDONS/${SETTING_FILES.FILMES_MEDIAFUSION_SETTINGS}" ]; then
  if docker inspect ${name} >/dev/null 2>&1; then docker rm -f ${name} >/dev/null || true; rm -f "$ADDONS/${name}.spec"; fi
  echo "Warning: MediaFusion is off: the deploy has no FILMES_MEDIAFUSION_POSTGRES_URL, FILMES_MEDIAFUSION_REDIS_URL and FILMES_MEDIAFUSION_SETTINGS (frontend/scripts/mediafusion-wizard.sh). The app asks the public one, if it has its address."
  exit 0
fi
mediafusion() {
  if [ ! -s "$ADDONS/mediafusion.key" ]; then
    ( umask 077; od -An -N16 -tx1 /dev/urandom | tr -d ' \n' > "$ADDONS/mediafusion.key" ) || return 1
  fi
  ( umask 077
    { cat "$ADDONS/mediafusion.stores" "$ADDONS/${SETTING_FILES.FILMES_MEDIAFUSION_SETTINGS}"
      printf 'SECRET_KEY=%s\n' "$(cat "$ADDONS/mediafusion.key")"
      printf '%s\n' TZ=America/Sao_Paulo HOST_URL=${mediafusion.url.slice(0, -1)} IS_PUBLIC_INSTANCE=true ENABLE_RATE_LIMIT=false \
        DISABLE_ALL_SCHEDULER=true EGRESS_WATCHDOG_ENABLED=false \
        DB_POOL_SIZE=4 DB_POOL_MIN=0 DB_IDLE_TIMEOUT_SECS=120 REDIS_MAX_CONNECTIONS=8
    } > "$ADDONS/mediafusion.env" ) || return 1
  docker network inspect ${network} >/dev/null 2>&1 || docker network create ${network} >/dev/null || return 1
  docker image inspect ${mediafusion.image} >/dev/null 2>&1 || docker pull -q ${mediafusion.image} >/dev/null || return 1
  local SPEC
  set -- --restart unless-stopped --cpu-shares ${cpuShares} --security-opt no-new-privileges \
    --log-opt max-size=10m --log-opt max-file=3 --init --read-only --tmpfs /tmp:size=64m --cap-drop ALL \
    --memory ${mediafusion.memory} --memory-swap ${mediafusion.withSwap} --cpus ${mediafusion.cpus} \
    --network ${network} ${mediafusion.image}
  SPEC="$* $(sha256sum < "$ADDONS/mediafusion.env")"
  if ! docker inspect ${name} >/dev/null 2>&1 || [ "$(cat "$ADDONS/${name}.spec" 2>/dev/null)" != "$SPEC" ]; then
    docker rm -f ${name} >/dev/null 2>&1 || true
    docker run -d --name ${name} --env-file "$ADDONS/mediafusion.env" "$@" >/dev/null || return 1
    printf '%s' "$SPEC" > "$ADDONS/${name}.spec"
    echo "MediaFusion started."
  fi
  for i in $(seq 1 90); do
    if docker exec ${name} curl -fs -o /dev/null http://localhost:8000/health; then
      echo "MediaFusion answers the app at ${mediafusion.url}."
      return 0
    fi
    sleep 2
  done
  return 1
}
mediafusion || echo "Warning: MediaFusion did not start or does not answer (docker logs ${name} on the VPS). The app is live; it gives up on MediaFusion after a few seconds and lists the other addons' torrents."
`
}

/** A deploy step: a script on the VPS, which the log times by name. */
export type Step = {
  name: string
  /** Before the script, what goes up from the upload folder to `upload/`. */
  upload?: readonly string[]
  /** After the script, a local file that goes to a path on the VPS, with
   * resume (the database, which is too big for `upload/` and `scp`). */
  send?: { file: string; to: string }
  script: string
}

function checkSha(sha: string) {
  if (!SHA.test(sha)) throw new Error(`"${sha}" is not a SHA.`)
}

/** Publishing the image `deploy.yml` pushed: the upload of the host
 * configuration, the pull, the volume, filmes-dados when its remote and key
 * are given, and the swap, which installs the host configuration along with
 * it. The database stays the live one. The old container still runs at the
 * end: `finishPlan` retires it, after the live site is checked. */
export function publishPlan({
  sha,
  digest,
  dataRepo: data,
  mediafusion,
  addons = {},
  updates,
  sourceMaps,
  paths = ON_VPS,
}: {
  sha: string
  /** The digest of the image of `sha`; without it, what its tag names. */
  digest?: string
  dataRepo?: DataRepo
  /** The private key the site signs the app's updates with (#2757); without
   * it the VPS keeps the one it has. */
  updates?: string
  /** What sealed the build's source maps (#2929); without it the VPS keeps
   * the one it has. */
  sourceMaps?: string
  /** The addon settings; each one left out keeps the VPS's. */
  addons?: AddonSettings
  /** MediaFusion's databases; without them the VPS keeps the ones it has. */
  mediafusion?: MediaFusionStores
  paths?: VpsPaths
}): Step[] {
  checkSha(sha)
  if (digest !== undefined && !DIGEST.test(digest))
    throw new Error(`"${digest}" is not an image digest.`)
  if (data) checkDataRepo(data)
  checkSettings(addons, mediafusion, updates)
  if (sourceMaps !== undefined && !/^[\w-]{32,}$/.test(sourceMaps))
    throw new Error(
      'FILMES_SOURCE_MAPS_KEY is not 32 or more letters, digits, - and _.',
    )
  return [
    {
      name: 'Upload',
      upload: UPLOAD,
      script: 'rm -rf upload && mkdir -p upload',
    },
    { name: 'Pull', script: pullImage(sha, digest) },
    {
      name: 'Volume',
      script: volumeStep(paths, addons, mediafusion, sourceMaps),
    },
    ...(data ? [{ name: 'Data repo', script: dataRepo(data, paths) }] : []),
    ...(updates
      ? [{ name: 'Updates key', script: updatesKey(updates, paths) }]
      : []),
    {
      name: 'Swap',
      script: swapApp(
        {
          image: { sha },
          database: 'live',
          withConfig: true,
          allowMigrate: true,
          keepOld: true,
        },
        paths,
      ),
    },
  ]
}

/** After `publishPlan`, with the new app live: the old container goes, and
 * the addons follow (MediaFusion, then Comet and Prowlarr). A deploy that
 * never gets here leaves the old container to the next swap. */
export function finishPlan(paths: VpsPaths = ON_VPS): Step[] {
  return [
    { name: 'Retire', script: retireOld(paths) },
    { name: 'MediaFusion', script: `${LOCK}\n${mediafusionStep(paths)}` },
    { name: 'Addons', script: addonsStep(paths) },
  ]
}

/** The addon settings, MediaFusion's databases and the update key a deploy
 * brings, before anything goes into a script. */
function checkSettings(
  addons: AddonSettings,
  mediafusion?: MediaFusionStores,
  updates?: string,
) {
  if (updates !== undefined && !PRIVATE_KEY.test(updates))
    throw new Error('FILMES_UPDATES_KEY is not a private key.')
  const problem =
    (mediafusion && mediafusionStoresProblem(mediafusion)) ||
    Object.entries(addons)
      .map(([name, value]) =>
        addonSettingProblem(name as keyof AddonSettings, value),
      )
      .find(Boolean)
  if (problem) throw new Error(problem)
}

/** Rolling back to an image the VPS kept. The vhost stays as it is; when the
 * live database no longer matches the image's schema, rolls back to the
 * previous database if it matches (#1834). */
export function rollbackPlan({
  sha,
  paths = ON_VPS,
}: {
  sha: string
  paths?: VpsPaths
}): Step[] {
  checkSha(sha)
  return [
    {
      name: 'Swap',
      script: swapApp(
        {
          image: { sha },
          database: 'live',
          withConfig: false,
          allowRollbackDb: true,
        },
        paths,
      ),
    },
  ]
}

export function checkVersion(version: string) {
  if (!VERSION.test(version))
    throw new Error(
      `"${version}" is not a database version: letters, digits, - and _, up to 64.`,
    )
}

/** Before the database goes up: the image to swap onto it is on the VPS
 * (the live one, or the SHA asked for), the version is new,
 * and the disk keeps its margin after it. A part left by an interrupted
 * upload of the same version counts as already there, and rsync resumes
 * it. */
function makeRoom(
  version: string,
  size: number,
  image: Image,
  paths: VpsPaths,
) {
  const db = `${paths.data}/db`
  return String.raw`${chooseImage(image)}
docker image inspect "${APP.container}:sha-$SHA" >/dev/null 2>&1 || { echo "The VPS does not have the image ${APP.container}:sha-$SHA: deploy it first (a deploy its database refused leaves it there)." >&2; exit 1; }
command -v rsync >/dev/null || { echo "The VPS has no rsync: run prepare-vps.sh again." >&2; exit 1; }
${ensureVolume(paths)}[ ! -e "${db}/${version}.sqlite" ] || { echo "The VPS already has the database ${version}." >&2; exit 1; }
FREE=$(df -PB1 "${db}" | awk 'NR == 2 { print $4 }')
HAVE=$(stat -c %s "${db}/${version}.sqlite.part" 2>/dev/null || echo 0)
NEED=$(( ${size} - HAVE + ${DISK_MARGIN} ))
if [ "$FREE" -lt "$NEED" ]; then
  echo "The VPS has $FREE bytes free in ${db}; the database needs $NEED, with 1 GB left for the neighbours." >&2
  exit 1
fi
echo "The database ${version} goes up to ${db}."
`
}

/** The uploaded part becomes the version, owned by the container's user,
 * which writes to it (the data loaders on start). The rename is atomic: a
 * half-uploaded file never has the version's name. */
function installDatabase(version: string, size: number, paths: VpsPaths) {
  const part = `${paths.data}/db/${version}.sqlite.part`
  return String.raw`PART="${part}"
[ "$(head -c 15 "$PART")" = "SQLite format 3" ] || { echo "The upload of ${version} is not a SQLite database; it stays in $PART." >&2; exit 1; }
[ "$(stat -c %s "$PART")" = "${size}" ] || { echo "The upload of ${version} does not have ${size} bytes; it stays in $PART." >&2; exit 1; }
chown ${NODE_USER} "$PART"
chmod 640 "$PART"
mv -f "$PART" "${paths.data}/db/${version}.sqlite"
echo "Database ${version} installed."
`
}

/** Only the live database and the previous one stay in `db/`, with their
 * `-wal` and `-shm`: everything else goes, parts of interrupted uploads
 * included. */
function olderDatabases(paths: VpsPaths) {
  return String.raw`${LOCK}
${pruneOlderDatabasesBody(paths)}
`
}

type DatabasePublish = {
  /** The local database file. */
  file: string
  /** Its size in bytes, checked against the upload. */
  size: number
  version: string
  /** The image that goes live with it; the live one when absent. */
  sha?: string
  paths?: VpsPaths
}

const imageOf = (sha: string | undefined): Image =>
  sha === undefined ? 'live' : { sha }

/** The first part of `databasePublishPlan`: the version is on the VPS, and
 * what was live stays. */
export function databaseUploadPlan({
  file,
  size,
  version,
  sha,
  paths = ON_VPS,
}: DatabasePublish): Step[] {
  checkVersion(version)
  if (sha !== undefined) checkSha(sha)
  if (!Number.isSafeInteger(size) || size <= 0)
    throw new Error(`${size} is not a file size.`)
  return [
    {
      name: 'Upload',
      script: makeRoom(version, size, imageOf(sha), paths),
      send: { file, to: `${paths.data}/db/${version}.sqlite.part` },
    },
    { name: 'Install', script: installDatabase(version, size, paths) },
  ]
}

/** The swap onto a version the VPS has. */
export function databaseSwapPlan({
  version,
  sha,
  paths = ON_VPS,
}: Pick<DatabasePublish, 'version' | 'sha' | 'paths'>): Step[] {
  checkVersion(version)
  if (sha !== undefined) checkSha(sha)
  return [
    {
      name: 'Swap',
      script: swapApp(
        { image: imageOf(sha), database: { version }, withConfig: false },
        paths,
      ),
    },
  ]
}

/** What a publish ends with (`olderDatabases`). */
export const databaseRetentionPlan = (paths: VpsPaths = ON_VPS): Step[] => [
  { name: 'Retention', script: olderDatabases(paths) },
]

/** Publishing a database built on the Owner's PC (ADR 0005): the upload to
 * `db/<version>.sqlite`, then the swap onto it, then the retention. The weekly
 * update takes the same parts one by one (`weekly-publish.ts`). The
 * swap starts the live image, or with `sha` that commit's (#258): when the
 * schema changes, the deploy of the new code is refused on the old database,
 * and the new database is refused by the old code, so both go live
 * together here. `auth.sqlite` and the sources' cache, beside `db/`, are not
 * touched. */
export const databasePublishPlan = (publish: DatabasePublish): Step[] => [
  ...databaseUploadPlan(publish),
  ...databaseSwapPlan(publish),
  ...databaseRetentionPlan(publish.paths),
]

/** Rolling the live image back to a database version the VPS kept: the
 * asked one, or the previous one. */
export function databaseRollbackPlan({
  version,
  paths = ON_VPS,
}: {
  version?: string
  paths?: VpsPaths
}): Step[] {
  if (version !== undefined) checkVersion(version)
  return [
    {
      name: 'Swap',
      script: swapApp(
        {
          image: 'live',
          database: version === undefined ? 'previous' : { version },
          withConfig: false,
        },
        paths,
      ),
    },
  ]
}

/** What `db:pull` and `db:publish --build` ask the VPS: the live database's
 * version, size and effective schema, including committed WAL pages.
 * Use Node from the live image, even before it had migration ops. With
 * `allowMissing`, an absent live database prints nothing instead of failing. */
export function liveDatabaseProbe(
  paths: VpsPaths = ON_VPS,
  { allowMissing = false }: { allowMissing?: boolean } = {},
) {
  const missingDb = allowMissing
    ? 'exit 0'
    : '{ echo "No database is live on the VPS: publish one first (pnpm db:publish --build)." >&2; exit 1; }'
  const missingFile = allowMissing
    ? 'exit 0'
    : '{ echo "The VPS does not have the database $DB." >&2; exit 1; }'
  return String.raw`DB=$(cat db-live 2>/dev/null || true)
[ -n "$DB" ] || ${missingDb}
FILE="${paths.data}/db/$DB.sqlite"
[ -f "$FILE" ] || ${missingFile}
${chooseImage('live')}
STAMP=$(docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v ${paths.data}:/data "${APP.container}:sha-$SHA" \
  node -e 'const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
    const db = new DatabaseSync(process.argv[1], {readOnly:true})
    console.log(db.prepare("PRAGMA user_version").get().user_version)
    db.close()' "/data/db/$DB.sqlite")
${
  allowMissing
    ? ''
    : `# rsync transfers only the main file. Never replace the local file with a stale schema.
[ "$STAMP" = "$(od -An -tu4 --endian=big -j60 -N4 "$FILE" | tr -d ' ')" ] || { echo "Live schema is still in the WAL. Retry after checkpoint." >&2; exit 1; }`
}
echo "$DB $(stat -c %s "$FILE") $STAMP"
`
}

/** The live database, from `liveDatabaseProbe`'s line:
 * `<version> <size> <stamp>`. */
export function parseLiveDatabaseProbe(line: string) {
  const parts = line.trim().split(' ')
  const [version, size, stamp] = parts
  if (
    parts.length !== 3 ||
    !version ||
    !/^\d+$/.test(size ?? '') ||
    !/^\d+$/.test(stamp ?? '')
  )
    throw new Error(`The VPS answered the probe with "${line.trim()}".`)
  return { version, size: Number(size), stamp: Number(stamp) }
}

/** Where `anon:copy` (#1005) leaves its snapshot of users.sqlite, in the
 * backups folder the app's user writes to, by its path on the VPS and in
 * the container. */
const USERS_SNAPSHOT = `${DATA_REPO.backups}/anon-copy-users.sqlite`

/** The snapshot `anon:copy` pulls: a `VACUUM INTO` of users.sqlite, run
 * by a throwaway container of the live image, as the nightly backup copies
 * it: one moment of the file even while the app writes. Prints its path
 * on the VPS. */
export function usersSnapshotScript(paths: VpsPaths = ON_VPS) {
  return String.raw`${chooseImage('live')}
rm -f "${paths.data}/${USERS_SNAPSHOT}"
docker run --rm --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -v ${paths.data}:/data "${APP.container}:sha-$SHA" \
  node -e 'const { DatabaseSync } = process.getBuiltinModule("node:sqlite"); new DatabaseSync("${USERS_DB}").prepare("VACUUM INTO ?").run("/data/${USERS_SNAPSHOT}")'
echo "${paths.data}/${USERS_SNAPSHOT}"
`
}

/** Takes the snapshot out of the VPS once it came down. */
export function dropUsersSnapshotScript(paths: VpsPaths = ON_VPS) {
  return `rm -f "${paths.data}/${USERS_SNAPSHOT}"\n`
}
// --- the cutover to users.sqlite (#483, ADR 0010) ----------------------------
//
// One switch, step by step, each run by `vps.ts --store <step>` from the
// wizard (`cutover-wizard.sh`), which asks before each:
//
//   maintenance  FILMES_MAINTENANCE=1 in app.env and a swap: the store
//                refuses every write, reads go on
//   pull         the clone of filmes-dados clean and in step with its remote
//   import       `data:import` of the clone into users.sqlite, with the
//                commit and tree it came from kept in `cutover-head`
//   sqlite       FILMES_DATA_STORE=sqlite in app.env, still in maintenance,
//                and a swap
//   nightly      the nightly backup and export once by hand; the clone must
//                then hold the very tree it was imported from
//   open         FILMES_MAINTENANCE out of app.env and a swap
//
// and the way back, with users.sqlite as the truth:
//
//   maintenance  as above
//   export       `data:export` into the clone, one commit, the push
//   git          FILMES_DATA_STORE=git, FILMES_MAINTENANCE out, and a swap
//
// What runs on the user data runs in a throwaway container of the live image
// (`inLiveImage`), as its `node` user, with app.env and the volume: the
// bundled `ops/data-store.mjs` and git. The scripts print counts, commits and
// HEADs, never a document.

/** The steps `--store` takes, in the cutover's order, then the rollback's. */
const STORE_STEPS = [
  'maintenance',
  'pull',
  'import',
  'sqlite',
  'nightly',
  'open',
  'export',
  'git',
] as const

export type StoreStep = (typeof STORE_STEPS)[number]

/** The script runs in a container of the live image, which leaves when it
 * ends: `$VOLUME` is the volume, `/data` inside. */
function inLiveImage(script: string, paths: VpsPaths) {
  return String.raw`${chooseImage('live')}
ENV_FILE=()
if [ -f ${APP_ENV} ]; then ENV_FILE=(--env-file ${APP_ENV}); fi
docker run --rm -i --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  "${'$'}{ENV_FILE[@]}" -e HOME=/tmp -e VOLUME=/data -v ${paths.data}:/data \
  "${APP.container}:sha-$SHA" sh -s <<'FILMES_OPS'
set -eu
CLONE="$VOLUME/${DATA_REPO.clone}"
export GIT_SSH_COMMAND="ssh -F /dev/null -i $VOLUME/${DATA_REPO.key} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$VOLUME/${DATA_REPO.knownHosts}"
[ -d "$CLONE/.git" ] || { echo "The VPS has no clone of filmes-dados: deploy with FILMES_DATA_REMOTE and FILMES_DATA_DEPLOY_KEY first." >&2; exit 1; }
files() { git -C "$CLONE" ls-files | wc -l | tr -d ' '; }
${script}
FILMES_OPS
`
}

/** The clean clone, in step with its remote: what the import takes. A
 * commit the remote lacks waits for the app's push queue. */
const PULL = String.raw`[ -z "$(git -C "$CLONE" status --porcelain)" ] || { echo "filmes-dados has changes outside a commit; nothing was imported." >&2; exit 1; }
BRANCH=$(git -C "$CLONE" symbolic-ref --short HEAD)
git -C "$CLONE" fetch --quiet origin
AHEAD=$(git -C "$CLONE" rev-list --count "origin/$BRANCH..HEAD")
BEHIND=$(git -C "$CLONE" rev-list --count "HEAD..origin/$BRANCH")
if [ "$AHEAD" != 0 ]; then
  echo "filmes-dados has $AHEAD commits its remote lacks: the app pushes them on its own (Operações shows the queue). Run this step again when it is 0." >&2
  exit 1
fi
if [ "$BEHIND" != 0 ]; then git -C "$CLONE" merge --quiet --ff-only "origin/$BRANCH"; fi
echo "filmes-dados at $(git -C "$CLONE" rev-parse --short HEAD), in step with its remote: $(files) files (it was $BEHIND commits behind)."`

/** The import, which refuses a users.sqlite that already has documents,
 * and the count it must match. */
const IMPORT = String.raw`HEAD=$(git -C "$CLONE" rev-parse HEAD)
BEFORE=$(files)
echo "Before: filmes-dados at $(git -C "$CLONE" rev-parse --short HEAD), $BEFORE files."
OUT=$(${OPS} import "$CLONE" "$VOLUME/users.sqlite") || { echo "data:import refused: $OUT" >&2; exit 1; }
IMPORTED=$(echo "$OUT" | sed -n 's/.*"files":\([0-9]*\).*/\1/p')
[ "$IMPORTED" = "$BEFORE" ] || { echo "users.sqlite took $IMPORTED documents of $BEFORE files: run the rollback's export before anything else." >&2; exit 1; }
echo "$HEAD $(git -C "$CLONE" rev-parse "$HEAD^{tree}")" > "$VOLUME/${CUTOVER_HEAD}"
echo "After: users.sqlite has $IMPORTED documents, from $(git -C "$CLONE" rev-parse --short HEAD)."`

/** The nightly by hand, then the empty diff: the nightly replaces a HEAD
 * with history by one root commit even when nothing changed (#917), so the
 * clone must hold the imported tree, with nothing outside a commit. Trees
 * are compared, from `cutover-head`: the `gc` after the push may have
 * pruned the imported commit. */
const NIGHTLY = String.raw`[ -f "$VOLUME/${CUTOVER_HEAD}" ] || { echo "No import to compare with: run the import step first." >&2; exit 1; }
read -r IMPORTED TREE < "$VOLUME/${CUTOVER_HEAD}"
OUT=$(${OPS} nightly) || { echo "The nightly failed: $OUT" >&2; exit 1; }
echo "Nightly: $OUT"
[ -z "$(git -C "$CLONE" status --porcelain)" ] || { echo "The export left changes outside a commit in filmes-dados." >&2; exit 1; }
NOW=$(git -C "$CLONE" rev-parse "HEAD^{tree}")
[ "$NOW" = "$TREE" ] || { echo "The export is not the imported filmes-dados: the nightly committed the tree $(echo "$NOW" | cut -c1-7) at $(git -C "$CLONE" rev-parse --short HEAD), not the tree $(echo "$TREE" | cut -c1-7) imported from $(echo "$IMPORTED" | cut -c1-7). Roll back (maintenance, export, git)." >&2; exit 1; }
echo "Empty diff: the export is the tree imported from $(echo "$IMPORTED" | cut -c1-7), $(files) files."`

/** users.sqlite back into the clone, as one commit by the engine's author,
 * pushed with a lease on what the remote had (the nightly export replaces
 * the branch, so the remote may hold another root). */
const EXPORT = String.raw`BRANCH=$(git -C "$CLONE" symbolic-ref --short HEAD)
echo "Before: filmes-dados at $(git -C "$CLONE" rev-parse --short HEAD), $(files) files."
OUT=$(${OPS} export "$VOLUME/users.sqlite" "$CLONE") || { echo "data:export refused: $OUT" >&2; exit 1; }
echo "Export: $OUT"
git -C "$CLONE" add --all
if [ -n "$(git -C "$CLONE" status --porcelain)" ]; then
  GIT_AUTHOR_NAME=filmes GIT_AUTHOR_EMAIL= GIT_COMMITTER_NAME=filmes GIT_COMMITTER_EMAIL= \
    git -C "$CLONE" commit --quiet -m "store rollback: export of users.sqlite"
fi
git -C "$CLONE" push --quiet --force-with-lease origin "HEAD:$BRANCH"
echo "After: filmes-dados at $(git -C "$CLONE" rev-parse --short HEAD), $(files) files, pushed."`

/** The app on the store and maintenance asked for, by a swap of the live
 * image and database. */
function restart(
  vars: Readonly<Record<string, string>>,
  unset: readonly string[],
  paths: VpsPaths,
) {
  return String.raw`${setAppEnv(vars, unset)}
echo "app.env: ${[...Object.entries(vars).map(([n, v]) => `${n}=${v}`), ...unset.map((n) => `no ${n}`)].join(', ')}."
${swapApp({ image: 'live', database: 'live', withConfig: false }, paths)}`
}

/** One step of the cutover or of its rollback; see above. */
export function storePlan({
  step,
  paths = ON_VPS,
}: {
  step: StoreStep
  paths?: VpsPaths
}): Step[] {
  const scripts: Record<StoreStep, () => string> = {
    maintenance: () => restart({ FILMES_MAINTENANCE: '1' }, [], paths),
    pull: () => inLiveImage(PULL, paths),
    import: () => inLiveImage(IMPORT, paths),
    sqlite: () =>
      restart(
        { FILMES_DATA_STORE: 'sqlite', FILMES_MAINTENANCE: '1' },
        [],
        paths,
      ),
    nightly: () => inLiveImage(NIGHTLY, paths),
    open: () => restart({}, ['FILMES_MAINTENANCE'], paths),
    export: () => inLiveImage(EXPORT, paths),
    git: () =>
      restart({ FILMES_DATA_STORE: 'git' }, ['FILMES_MAINTENANCE'], paths),
  }
  if (!STORE_STEPS.includes(step))
    throw new Error(`"${step}" is not a step: ${STORE_STEPS.join(', ')}.`)
  return [{ name: `Store ${step}`, script: scripts[step]() }]
}

// --- the one-off of map #1151 (#1152) ----------------------------------------
//
// Today's data, once, each part run by `vps.ts --social <part>` after the
// spec's deploy:
//
//   profiles           every Pessoa with her own Conta has a public Perfil
//   follows            each of them follows every other, but for a Bloqueio
//   keepers <slug>     the Conta of that Pessoa stops keeping whom it does
//                      not share a Casa with and another Conta looks after
//
// Without `--apply` a part only counts what it would change. Each runs the
// bundled `ops/data-store.mjs social` in a throwaway container of the live
// image, over users.sqlite, and prints counts, never a name or a slug. An
// apply then swaps the live image for itself: the start-up reload brings
// the app's `follows` table in step with the documents.

/** The parts `--social` takes. */
const SOCIAL_PARTS = ['profiles', 'follows', 'keepers'] as const

export type SocialPart = (typeof SOCIAL_PARTS)[number]

/** A Pessoa's slug, which goes into a script as it is. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** One part of the one-off, counted or applied; see above. */
export function socialPlan({
  part,
  apply = false,
  account,
  paths = ON_VPS,
}: {
  part: SocialPart
  apply?: boolean
  /** The Conta whose keepers go, by the slug of its own Pessoa. */
  account?: string
  paths?: VpsPaths
}): Step[] {
  if (!SOCIAL_PARTS.includes(part))
    throw new Error(`"${part}" is not a part: ${SOCIAL_PARTS.join(', ')}.`)
  if (part === 'keepers' && (account === undefined || !SLUG.test(account)))
    throw new Error('The keepers part needs --account <slug> of a Pessoa.')
  if (part !== 'keepers' && account !== undefined)
    throw new Error(`The ${part} part takes no --account.`)
  const args = [part, ...(account === undefined ? [] : [account])]
  const script = String.raw`[ "${'$'}{FILMES_DATA_STORE:-git}" = sqlite ] || { echo "The app is not on users.sqlite: nothing was read or changed." >&2; exit 1; }
OUT=$(${OPS} social ${args.join(' ')}${apply ? ' --apply' : ''}) || { echo "The ${part} part was refused: $OUT" >&2; exit 1; }
echo "${apply ? 'Applied' : 'Dry run, nothing written'}: $OUT"`
  const steps = [
    {
      name: `Social ${part}${apply ? '' : ' (dry run)'}`,
      script: inLiveImage(script, paths),
    },
  ]
  return apply
    ? [
        ...steps,
        {
          name: 'Reload the app',
          script: swapApp(
            { image: 'live', database: 'live', withConfig: false },
            paths,
          ),
        },
      ]
    : steps
}
