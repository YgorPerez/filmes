// The Finder APK's releases from this PC (#2933), one at a time: every session here takes the same lock.
//
//   pnpm finder:release status
//   pnpm finder:release lock <who>              # for a release made by hand; `unlock <who>` at its end
//   pnpm finder:release publish <sha> <who>     # that commit in teste and then in estavel; the lock must be <who>'s
//   pnpm finder:release publish <sha> <who> teste   # in teste only: the lock becomes the owner's, who decides on estavel
//   pnpm finder:release empty-cache             # what the builds keep for the next one (`finder-build-cache.ts`)
//
// `FINDER_RELEASE_NOTES` says what is new in `versions.json`, one note a line; without it, that a failure was fixed.
//
// The lock is `LOCK.json` in the releases' folder, `~/.local/share/finder-releases/` (`FINDER_RELEASES_DIR`). It has a
// name and no process: a release lasts longer than one command, and one that died goes on under the same name. A
// version on `master` that `teste` does not have yet is a release someone is on, with or without the lock.
//
// A PR merged before its device measurement has the label `device-pending` (#5903). No release takes the lock while one
// is on `master`, and none publishes a commit that has one.
//
// A regression the daily device run confirmed is an open issue with the label `device-regression` (#5898). It holds
// both too, until the daily run measures a fix or the owner closes it or takes the label off.
//
// After `teste` only, the lock stays, as `owner`: no other release begins, the Falhas routine's included, which would
// take what waits to `estavel` too. `publish <sha> owner` finishes it there; `unlock owner` leaves it in `teste`.
//
// The steps are `packages/finder/distribution/release.sh`, of this checkout and never of the commit. The commit's own code
// runs only in the sandbox (`buildApk`), with no key and no network; the signing comes after, on its result. The server is reached with the `VPS_*` of
// `.env.deploy` (`FILMES_DEPLOY_ENV`).

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import {
  run,
  Workspace,
  type Execute,
  type Repository,
} from './routine/workspace.ts'
import { cacheFor, emptyCache, type BuildCache } from './finder-build-cache.ts'
import { discard, HOME, runInSandbox } from './routine/sandbox.ts'
import { OWNER as ACCOUNT, tokenOf } from './routine/github.ts'
import { keyFile } from './ssh-key.ts'
import { overSsh, targetFrom, type Vps } from './vps.ts'

const SITE = 'https://finder.temestudo.cloud'
const SERVER = '/opt/filmes/android'
const SCRIPT = resolve(
  import.meta.dirname,
  '../../packages/finder/distribution/release.sh',
)
const FILES = ['Finder.apk', 'index.html', 'versions.json', 'source.tar.gz']
/** Of its own folders, how many stay: each has about 1 GB. */
const KEPT = 2
/** On the server, how many of the newest stay, beside what the channels point to: each has about 600 MB, and a phone
 * may still ask for the version its last check found, at most an hour of use before. */
const KEPT_ONLINE = 3
/** How the lock names the Falhas routine's releases. */
export const ROUTINE = 'failure '
/** How the lock names a release that waits in `teste` for the owner. */
const OWNER = 'owner'
const NOTES = 'Correção de uma falha relatada pelo app.'

export type Version = { code: number; name: string }
type Lock = { who: string; since: string; version: Version }
/** A PR merged before a device measured it, and its merge. */
export type Pending = { number: number; commit: string }
/** What marks a folder this script made, and may delete. */
type Mark = { code: number; commit: string }

export type Release = {
  /** Takes the lock and gives the next version; null when someone else is
   * on a release. The one who has it gets the same version again. */
  take: (who: string) => Promise<Version | null>
  free: (who: string) => void
  publish: (commit: string, who: string, only?: 'teste') => Promise<void>
}

export type ReleaseWorld = {
  folder: string
  workspace: Pick<Repository, 'checkout' | 'git' | 'fetch' | 'isAncestor'>
  /** The merged PRs that still wait for a device; it throws when GitHub does not say. */
  pending: () => Promise<Pending[]>
  /** The open issues of a regression the daily device run confirmed; it throws when GitHub does not say. */
  regressions: () => Promise<number[]>
  /** The version `teste` has, and the code of `estavel`, from the site. */
  published: () => Promise<{ teste: Version; estavel: number }>
  vps: () => Vps
  execute: Execute
  /** Builds the commit in the folder's `src` into its `unsigned`. */
  build: typeof buildApk
  /** Whether the owner, or a session of the owner's, runs this: only then
   * may a build leave something for the next (`finder-build-cache.ts`). */
  owners: boolean
  now: () => Date
}

const lockFile = ({ folder }: ReleaseWorld) => join(folder, 'LOCK.json')
const holder = (world: ReleaseWorld): Lock | null =>
  existsSync(lockFile(world))
    ? (JSON.parse(readFileSync(lockFile(world), 'utf8')) as Lock)
    : null

const bumped = ({ code, name }: Version): Version => ({
  code: code + 1,
  name: name.replace(/\d+$/, (last) => String(Number(last) + 1)),
})

/** The PRs in `commit` that no device measured yet. */
async function unmeasured(
  { pending, workspace }: ReleaseWorld,
  commit: string,
) {
  const all = await pending()
  const inside = await Promise.all(
    all.map((pr) => workspace.isAncestor(pr.commit, commit)),
  )
  return all.filter((_, i) => inside[i]).map(({ number }) => `#${number}`)
}

/** What holds a release of `commit`; null when nothing does. */
async function heldBack(world: ReleaseWorld, commit: string) {
  const waiting = await unmeasured(world, commit)
  if (waiting.length > 0)
    return `PRs that wait for a device (device-pending): ${waiting.join(', ')}`
  const regressions = await world.regressions()
  return regressions.length > 0
    ? `a regression on a device (device-regression): ${regressions.map((issue) => `#${issue}`).join(', ')}`
    : null
}

async function take(world: ReleaseWorld, who: string) {
  const held = holder(world)
  if (held !== null) return held.who === who ? held.version : null
  await world.workspace.fetch()
  const master = JSON.parse(
    await world.workspace.git(
      'show',
      'origin/master:packages/finder/app-version.json',
    ),
  ) as Version
  const { teste } = await world.published()
  if (master.code !== teste.code) return null
  const reason = await heldBack(world, 'origin/master')
  if (reason !== null) {
    console.error(`finder-release: no release: master has ${reason}`)
    return null
  }
  const version = bumped(teste)
  const lock: Lock = { who, since: world.now().toISOString(), version }
  mkdirSync(world.folder, { recursive: true })
  try {
    // `wx`: of two at once, one gets it.
    writeFileSync(lockFile(world), JSON.stringify(lock), { flag: 'wx' })
  } catch {
    return null
  }
  return version
}

function free(world: ReleaseWorld, who: string) {
  if (holder(world)?.who === who) rmSync(lockFile(world))
}

const markOf = (folder: string): Mark | null =>
  existsSync(join(folder, 'mark.json'))
    ? (JSON.parse(readFileSync(join(folder, 'mark.json'), 'utf8')) as Mark)
    : null

/** A release's version: its mark's, or the highest in `web/`; 0 when a cleaning left neither. */
const codeIn = (folder: string) =>
  markOf(folder)?.code ??
  Math.max(
    0,
    ...(existsSync(join(folder, 'web'))
      ? readdirSync(join(folder, 'web')).map(Number).filter(Number.isInteger)
      : []),
  )

const folders = ({ folder }: ReleaseWorld) =>
  readdirSync(folder)
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isDirectory())

/** The releases here that reached `teste`, the newest first. */
const finished = (world: ReleaseWorld) =>
  folders(world)
    .filter((folder) => existsSync(join(folder, 'teste.sha256')))
    .sort((a, b) => codeIn(b) - codeIn(a))

/** On the server: the new folder whole, and then the channel's link. */
function putOnline(vps: Vps, web: string, code: number, before: number) {
  const sums = readFileSync(join(web, '..', 'teste.sha256'), 'utf8').trim()
  const at = `set -eu\ncd ${SERVER}\n`
  const right = (folder: string) =>
    `(cd ${folder} && test "$(find . -mindepth 1 | wc -l)" = ${FILES.length} && sha256sum --quiet -c - >&2 <<'SUMS'\n${sums}\nSUMS\n)\n`
  // One that stopped before the channel moved may have left another build.
  const there = vps
    .run(
      `${at}if test -e ${code}; then if ${right(String(code))}then echo same; else echo other; fi; fi\n`,
    )
    .trim()
  if (there === 'other') vps.run(at + withdrawn(code))
  if (there !== 'same') {
    const stage = `.${code}.next`
    vps.run(`${at}rm -rf ${stage}\nmkdir -m 0755 ${stage}\n`)
    for (const file of FILES)
      vps.send(join(web, String(code), file), `${SERVER}/${stage}/${file}`)
    vps.run(`${at}chmod 0644 ${stage}/*\n${right(stage)}mv -Tn ${stage} ${code}
test ! -e ${stage}\n`)
  }
  vps.run(at + right(String(code)) + pointed('teste', code, before))
}

/** Takes a version off the server, unless a channel has it: what is published never changes. */
const withdrawn = (code: number) => `for channel in teste estavel; do
  if test "$(readlink $channel)" = ${code}; then
    echo "$channel already has another build of ${code}" >&2
    exit 1
  fi
done
rm -rf .${code}.old
mv -T ${code} .${code}.old
rm -rf .${code}.old
`

/** Moves a channel from `before` to `code`; it may be there already. */
const pointed = (channel: string, code: number, before: number) =>
  `now=$(readlink ${channel})
if test "$now" != ${code}; then
  test "$now" = ${before}
  ln -sfn ${code} .${channel}.next
  mv -Tf .${channel}.next ${channel}
fi
test "$(readlink ${channel})" = ${code}\n`

/** Whether a folder has a ready build of this commit. `prepare` wrote the commit beside the source it took: the mark
 * may name another, from before #5098. */
function isReady(folder: string, commit: string) {
  const source = join(folder, 'source', 'ANDROID-RELEASE.md')
  return (
    existsSync(join(folder, 'teste.sha256')) &&
    existsSync(source) &&
    readFileSync(source, 'utf8').includes(commit)
  )
}

/** This version's own folder: the one a run that died left ready with this commit, or a new one. The server says
 * whether `teste` has the version: a folder here may be gone, and the site may give an old answer. */
function folderFor(
  world: ReleaseWorld,
  { code, name }: Version,
  commit: string,
) {
  const own = folders(world).find((folder) => markOf(folder)?.code === code)
  const ready = own !== undefined && isReady(own, commit)
  if (
    !ready &&
    world.vps().run(`readlink ${SERVER}/teste\n`).trim() === String(code)
  )
    throw new Error(
      `teste already has ${code}, and the build here is not of ${commit}: a published version never changes. Publish the commit it was built from, or make a new version`,
    )
  if (own !== undefined && !ready) rmSync(own, { recursive: true })
  const folder = ready ? own : join(world.folder, `${name}-${code}`)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(
    join(folder, 'mark.json'),
    JSON.stringify({ code, commit } satisfies Mark),
  )
  const notes = process.env.FINDER_RELEASE_NOTES?.trim() || NOTES
  writeFileSync(join(folder, 'notes.txt'), `${notes}\n`)
  return { folder, ready }
}

/** The last release here, which must be the one `teste` has. */
function lastBefore(world: ReleaseWorld, code: number, teste: number) {
  const last = finished(world).find((folder) => codeIn(folder) < code)
  if (last === undefined) throw new Error('there is no last release here')
  if (![codeIn(last), code].includes(teste))
    throw new Error(
      `teste is at ${teste}, and ${basename(last)} is at ${codeIn(last)}`,
    )
  return last
}

/** What the next one takes from the last: a build is long to find out then.
 * `release.sh check` compares the sums. */
function handsOn(last: string, codes: number[]) {
  const file = codes
    .flatMap((code) => FILES.map((name) => `web/${code}/${name}`))
    .find((path) => !existsSync(join(last, path)))
  if (file !== undefined) throw new Error(`${last} has no ${file}`)
}

/** Deletes the old releases of the server, once `code` is in `teste`. It stops before the first one when a channel is
 * not a link to a release up to `code`. A folder leaves its address whole, so no APK stays without its source; what
 * an earlier run renamed and did not delete goes too. */
const withoutOld = (code: number) => `set -euo pipefail
cd ${SERVER}
test "$(readlink teste)" = ${code}
estavel=$(readlink estavel)
[[ $estavel =~ ^[1-9][0-9]*$ ]]
test "$estavel" -le ${code}
for kept in ${code} "$estavel"; do
  test ! -L "$kept"
  test -f "$kept/Finder.apk"
  test -f "$kept/source.tar.gz"
done
old=$(find . -mindepth 1 -maxdepth 1 -type d -printf '%f\\n' | sort -rn |
  awk -v stable="$estavel" '/^[1-9][0-9]*$/ && $1 <= ${code} && ++n > ${KEPT_ONLINE} && $1 != stable')
for release in $old; do mv -T "$release" ".$release.old"; done
find . -mindepth 1 -maxdepth 1 -type d -regex '\\./\\.[1-9][0-9]*\\.old' -exec rm -rf {} +
`

/** The release is live by now: a cleaning that fails is only said. */
function tidyServer(world: ReleaseWorld, code: number) {
  try {
    world.vps().run(withoutOld(code))
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    console.error(
      `finder-release: ${code} is live, but the cleaning of old releases on the server failed: ${why}`,
    )
  }
}

/** Here, only its own: the ones made by hand are their makers'. */
function tidy(world: ReleaseWorld, folder: string) {
  tidyServer(world, codeIn(folder))
  const old = finished(world).filter((path) => markOf(path) !== null)
  for (const path of [
    join(folder, 'src'),
    join(folder, 'tmp'),
    join(folder, 'unsigned'),
    ...old.slice(KEPT),
  ])
    rmSync(path, { recursive: true, force: true })
}

/** Gradle's settings for the cache: its folder, and the torrent engine in it,
 * which Gradle does not keep unless told. Its task names all it reads but
 * the compilers, named here. In the module's own `build.gradle` this would
 * change the runtime version, and the installed APKs would get no updates. */
const CACHE = `beforeSettings { settings ->
  settings.buildCache { local { directory = new File('/cache/gradle') } }
}
allprojects {
  tasks.matching { it.name == 'torrentEngine' }.configureEach {
    inputs.property('go', new File('/opt/go/VERSION').with { it.exists() ? it.text : '' })
    inputs.property('ndk', new File(System.getenv('ANDROID_HOME'), 'ndk').list().sort().join(' '))
    outputs.cacheIf { true }
  }
}
`

/** The C++ of React Native and of the modules, which Gradle does not keep:
 * ccache does, when this PC has it. A header it did not see change and a
 * `__TIME__` do not make a file new (the precompiled headers need the two). */
const CCACHE = [
  'export CCACHE_DIR=/cache/ccache CCACHE_MAXSIZE=2G',
  'CMAKE_C_COMPILER_LAUNCHER=ccache CMAKE_CXX_COMPILER_LAUNCHER=ccache',
  'CCACHE_PCH_EXTSUM=true CCACHE_SLOPPINESS=pch_defines,time_macros',
].join(' ')

/** The build as the sandbox runs it. Gradle asks for a key: it gets one made
 * there, which `release.sh sign` replaces. No pnpm: it may be installed under
 * a home, which the sandbox does not have. */
const BUILD = `set -eu
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 FINDER_RELEASE_STORE_FILE=$HOME/throwaway.p12
export FINDER_RELEASE_STORE_PASSWORD=throwaway FINDER_RELEASE_KEY_PASSWORD=throwaway FINDER_RELEASE_KEY_ALIAS=throwaway
keytool -genkeypair -alias throwaway -keyalg RSA -dname CN=throwaway -storetype PKCS12 \\
  -keystore "$FINDER_RELEASE_STORE_FILE" -storepass throwaway
node --run prebuild
cat > "$HOME/cache.gradle" <<'GRADLE'
${CACHE}GRADLE
if command -v ccache > /dev/null; then ${CCACHE}; fi
(cd android && ./gradlew --offline --no-daemon --build-cache --init-script "$HOME/cache.gradle" --max-workers=6 assembleRelease)
cp android/app/build/outputs/apk/release/Finder-release.apk /out/Finder.apk
node_modules/.bin/expo-updates runtimeversion:resolve --platform android |
  node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).runtimeVersion)' > /out/runtime
`

/** Builds `src` of a release's folder into `unsigned/`, where the commit's
 * code finds no key, no login and no network: what it needs of others is
 * what this PC already downloaded, and what `cache` kept of other builds. */
export async function buildApk(folder: string, cache: BuildCache) {
  const layer = join(folder, 'box')
  const out = join(folder, 'unsigned')
  for (const old of [layer, out]) discard(old)
  for (const made of [layer, out]) mkdirSync(made)
  const go = join(homedir(), '.local', 'go1.27.5')
  const modules = join(homedir(), 'go', 'pkg', 'mod')
  const { code, output, errors } = await runInSandbox(
    // One path for every release: what the cache keeps is found by it.
    { checkout: join(folder, 'src'), layer, at: '/release' },
    {
      cwd: 'packages/finder',
      command: ['bash', '-c', BUILD],
      env: {
        PATH: '/opt/node:/opt/go/bin:/usr/bin',
        // `pnpm run` would see that the packages were installed at another
        // path, remove them and wait for a network that is not there.
        pnpm_config_verify_deps_before_run: 'false',
        GOPROXY: 'off',
        GOFLAGS: '-buildvcs=false',
        GOTOOLCHAIN: 'local',
        // `source.sh` checks the engine's sum itself.
        GONOSUMDB: '*',
      },
      readable: existsSync(go) ? [[go, '/opt/go']] : [],
      layered: [
        ...(existsSync(modules)
          ? [[modules, `${HOME}/go/pkg/mod`] as const]
          : []),
        ...(cache.writes ? [] : [[cache.files, '/cache'] as const]),
      ],
      writable: [
        [out, '/out'],
        ...(cache.writes ? [[cache.files, '/cache'] as const] : []),
      ],
      timeoutMs: 85 * 60_000,
    },
  ).finally(() => discard(layer))
  if (code !== 0)
    throw new Error(`the build: ${`${output}\n${errors}`.slice(-4000)}`)
  // A link there would have the next step read a file of this machine.
  for (const name of ['Finder.apk', 'runtime'])
    if (!lstatSync(join(out, name)).isFile())
      throw new Error(`the build left no plain ${name}`)
}

async function publish(
  world: ReleaseWorld,
  commit: string,
  who: string,
  only?: 'teste',
) {
  const held = holder(world)
  if (held?.who !== who) throw new Error('the release lock is not held')
  const reason = await heldBack(world, commit)
  if (reason !== null) throw new Error(`${commit} has ${reason}`)
  const { code, name } = held.version
  const { teste, estavel } = await world.published()
  const last = lastBefore(world, code, teste.code)
  const before = codeIn(last)
  const { folder, ready } = folderFor(world, held.version, commit)
  const stable = estavel === code ? before : estavel
  const step = (...args: string[]) =>
    world.execute('bash', [SCRIPT, ...args], {
      env: {
        ...process.env,
        RELEASE_DIR: folder,
        PREVIOUS_DIR: last,
        RELEASE_REPO: world.workspace.checkout,
        RELEASE_CODE: String(code),
        RELEASE_NAME: name,
        RELEASE_SITE: SITE,
        TESTE: String(before),
        ESTAVEL: String(stable),
      },
      timeoutMs: 90 * 60_000,
    })
  if (!ready) {
    handsOn(last, [before, stable])
    await step('check')
    await step('prepare', commit)
    // One the routine began stays the routine's, whoever ends it.
    const writes = world.owners && !who.startsWith(ROUTINE)
    await world.build(folder, await cacheFor(world, commit, writes))
    await step('sign')
    await step('test')
  }
  const vps = world.vps()
  putOnline(vps, join(folder, 'web'), code, before)
  await step('verify', 'teste')
  if (only === 'teste') {
    writeFileSync(lockFile(world), JSON.stringify({ ...held, who: OWNER }))
    return tidy(world, folder)
  }
  await step('promote')
  vps.run(`set -eu\ncd ${SERVER}\n${pointed('estavel', code, stable)}`)
  await step('verify', 'estavel')
  tidy(world, folder)
  free(world, who)
}

export const makeRelease = (world: ReleaseWorld): Release => ({
  take: (who) => take(world, who),
  free: (who) => free(world, who),
  publish: (commit, who, only) => publish(world, commit, who, only),
})

function serverHere(): Vps {
  const file =
    process.env.FILMES_DEPLOY_ENV ?? '/var/www/html/filmes/.env.deploy'
  const env = parseEnv(readFileSync(file, 'utf8'))
  const target = targetFrom({
    ...env,
    VPS_SSH_KEY: env.VPS_SSH_KEY_PATH ?? env.VPS_SSH_KEY,
  })
  if (typeof target === 'string') throw new Error(target)
  const key = target.key?.replace(/^~\//, `${homedir()}/`)
  return overSsh({ ...target, key: keyFile(key) }, { say: () => undefined })
}

async function publishedNow() {
  const [teste, estavel] = await Promise.all(
    ['teste', 'estavel'].map(async (channel) => {
      const answer = await fetch(`${SITE}/android/${channel}/versions.json`, {
        cache: 'no-store',
      })
      if (!answer.ok) throw new Error(`${channel} answered ${answer.status}`)
      return ((await answer.json()) as Version[])[0]!
    }),
  )
  return { teste: teste!, estavel: estavel!.code }
}

/** The PRs or issues of this repository with a label. */
async function labelled<A>(
  what: 'pr' | 'issue',
  state: string,
  label: string,
  fields: string,
): Promise<A[]> {
  const { stdout } = await run(
    'gh',
    [
      what,
      'list',
      '-R',
      `${ACCOUNT}/filmes`,
      '--state',
      state,
      '--label',
      label,
      '--limit',
      '1000',
      '--json',
      fields,
    ],
    { env: { ...process.env, GH_TOKEN: await tokenOf(run), NO_COLOR: '1' } },
  )
  return JSON.parse(stdout) as A[]
}

async function pendingNow(): Promise<Pending[]> {
  const prs = await labelled<{ number: number; mergeCommit: { oid: string } }>(
    'pr',
    'merged',
    'device-pending',
    'number,mergeCommit',
  )
  return prs.map(({ number, mergeCommit }) => ({
    number,
    commit: mergeCommit.oid,
  }))
}

async function regressionsNow() {
  // `scripts/device-suite/daily-issue.ts` opens them with this label.
  const issues = await labelled<{ number: number }>(
    'issue',
    'open',
    'device-regression',
    'number',
  )
  return issues.map(({ number }) => number)
}

const worldHere = (
  workspace: ReleaseWorld['workspace'],
  owners: boolean,
): ReleaseWorld => ({
  folder:
    process.env.FINDER_RELEASES_DIR ??
    join(homedir(), '.local', 'share', 'finder-releases'),
  workspace,
  published: publishedNow,
  pending: pendingNow,
  regressions: regressionsNow,
  vps: serverHere,
  execute: run,
  build: buildApk,
  owners,
  now: () => new Date(),
})

/** For the Falhas routine. */
export const releaseHere = (workspace: ReleaseWorld['workspace']) =>
  makeRelease(worldHere(workspace, false))

if (import.meta.main) {
  const [command, first, second, only] = process.argv.slice(2)
  const checkout = resolve(import.meta.dirname, '..', '..')
  const world = worldHere(
    new Workspace(checkout, async () =>
      (await run('gh', ['auth', 'token', '--user', 'YgorPerez'])).stdout.trim(),
    ),
    true,
  )
  if (command === 'status')
    console.log(
      JSON.stringify({ lock: holder(world), ...(await world.published()) }),
    )
  else if (command === 'lock' && first) {
    const version = await take(world, first)
    console.log(JSON.stringify(version ?? { busy: holder(world) }))
    process.exitCode = version === null ? 1 : 0
  } else if (command === 'unlock' && first) free(world, first)
  else if (
    command === 'publish' &&
    first &&
    second &&
    // A mistyped channel must not become both.
    (only === undefined || only === 'teste')
  )
    await publish(world, first, second, only)
  else if (command === 'empty-cache') {
    // A build that is on reads it.
    if (holder(world) !== null) throw new Error('a release is on')
    emptyCache(world.folder)
  } else {
    console.error(
      'pnpm finder:release status | lock <who> | unlock <who> | publish <sha> <who> [teste] | empty-cache',
    )
    process.exitCode = 2
  }
}
