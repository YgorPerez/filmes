// The Finder APK's releases from this PC (#2933), one at a time: every session here takes the same lock.
//
//   pnpm finder:release status
//   pnpm finder:release lock <who>              # for a release made by hand; `unlock <who>` at its end
//   pnpm finder:release publish <sha> <who>     # that commit in teste and then in estavel; the lock must be <who>'s
//
// The lock is `LOCK.json` in the releases' folder, `~/.local/share/finder-releases/` (`FINDER_RELEASES_DIR`). It has a
// name and no process: a release lasts longer than one command, and one that died goes on under the same name. A
// version on `master` that `teste` does not have yet is a release someone is on, with or without the lock.
//
// The build and its checks are `packages/finder/distribution/release.sh`. The server is reached with the `VPS_*` of
// `.env.deploy` (`FILMES_DEPLOY_ENV`).

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import {
  run,
  Workspace,
  type Execute,
  type Repository,
} from './routine/workspace.ts'
import { keyFile } from './ssh-key.ts'
import { overSsh, targetFrom, type Vps } from './vps.ts'

const SITE = 'https://finder.temestudo.cloud'
const SERVER = '/opt/filmes/android'
const SCRIPT = 'packages/finder/distribution/release.sh'
const FILES = ['Finder.apk', 'index.html', 'versions.json', 'source.tar.gz']
/** Of its own folders, how many stay: each has about 1 GB. */
const KEPT = 2
const NOTES = 'Correção de uma falha relatada pelo app.'

export type Version = { code: number; name: string }
type Lock = { who: string; since: string; version: Version }
/** What marks a folder this script made, and may delete. */
type Mark = { code: number; commit: string }

export type Release = {
  /** Takes the lock and gives the next version; null when someone else is
   * on a release. The one who has it gets the same version again. */
  take: (who: string) => Promise<Version | null>
  free: (who: string) => void
  publish: (commit: string, who: string) => Promise<void>
}

export type ReleaseWorld = {
  folder: string
  workspace: Pick<Repository, 'checkout' | 'git' | 'fetch'>
  /** The version `teste` has, and the code of `estavel`, from the site. */
  published: () => Promise<{ teste: Version; estavel: number }>
  vps: () => Vps
  execute: Execute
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

/** The highest version a release's folder has. */
const codeIn = (folder: string) =>
  Math.max(
    0,
    ...readdirSync(join(folder, 'web')).map(Number).filter(Number.isInteger),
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
    `(cd ${folder} && test "$(find . -mindepth 1 | wc -l)" = ${FILES.length} && sha256sum --quiet -c - <<'SUMS'\n${sums}\nSUMS\n)\n`
  const there = vps.run(`${at}if test -e ${code}; then echo there; fi\n`).trim()
  if (there !== 'there') {
    const stage = `.${code}.next`
    vps.run(`${at}rm -rf ${stage}\nmkdir -m 0755 ${stage}\n`)
    for (const file of FILES)
      vps.send(join(web, String(code), file), `${SERVER}/${stage}/${file}`)
    vps.run(`${at}chmod 0644 ${stage}/*\n${right(stage)}mv -Tn ${stage} ${code}
test ! -e ${stage}\n`)
  }
  vps.run(at + right(String(code)) + pointed('teste', code, before))
}

/** Moves a channel from `before` to `code`; it may be there already. */
const pointed = (channel: string, code: number, before: number) =>
  `now=$(readlink ${channel})
if test "$now" != ${code}; then
  test "$now" = ${before}
  ln -sfn ${code} .${channel}.next
  mv -Tf .${channel}.next ${channel}
fi
test "$(readlink ${channel})" = ${code}\n`

/** This version's own folder: the one a run that died left ready, or a new
 * one. */
function folderFor(
  world: ReleaseWorld,
  { code, name }: Version,
  commit: string,
) {
  const own = folders(world).find((folder) => markOf(folder)?.code === code)
  const ready = own !== undefined && existsSync(join(own, 'teste.sha256'))
  if (own !== undefined && !ready) rmSync(own, { recursive: true })
  const folder = ready ? own : join(world.folder, `${name}-${code}`)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(
    join(folder, 'mark.json'),
    JSON.stringify({ code, commit } satisfies Mark),
  )
  writeFileSync(join(folder, 'notes.txt'), `${NOTES}\n`)
  return { folder, ready }
}

/** The last release here, which must be the one `teste` has. */
function lastBefore(world: ReleaseWorld, code: number, teste: number) {
  const last = finished(world).find((folder) => codeIn(folder) < code)
  if (last === undefined) throw new Error('there is no last release here')
  if (![codeIn(last), code].includes(teste))
    throw new Error(`teste is at ${teste}, and the last one here is not`)
  return last
}

/** Only its own: the ones made by hand are their makers'. */
function tidy(world: ReleaseWorld, folder: string) {
  const old = finished(world).filter((path) => markOf(path) !== null)
  for (const path of [
    join(folder, 'src'),
    join(folder, 'tmp'),
    ...old.slice(KEPT),
  ])
    rmSync(path, { recursive: true, force: true })
}

async function publish(world: ReleaseWorld, commit: string, who: string) {
  const held = holder(world)
  if (held?.who !== who) throw new Error('the release lock is not held')
  const { code, name } = held.version
  const { teste, estavel } = await world.published()
  const last = lastBefore(world, code, teste.code)
  const before = codeIn(last)
  const { folder, ready } = folderFor(world, held.version, commit)
  const stable = estavel === code ? before : estavel
  const step = (...args: string[]) =>
    world.execute('bash', [join(world.workspace.checkout, SCRIPT), ...args], {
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
    await step('check')
    await step('prepare', commit)
    await step('build')
    await step('test')
  }
  const vps = world.vps()
  putOnline(vps, join(folder, 'web'), code, before)
  await step('verify', 'teste')
  await step('promote')
  vps.run(`set -eu\ncd ${SERVER}\n${pointed('estavel', code, stable)}`)
  await step('verify', 'estavel')
  tidy(world, folder)
  free(world, who)
}

export const makeRelease = (world: ReleaseWorld): Release => ({
  take: (who) => take(world, who),
  free: (who) => free(world, who),
  publish: (commit, who) => publish(world, commit, who),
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

const worldHere = (workspace: ReleaseWorld['workspace']): ReleaseWorld => ({
  folder:
    process.env.FINDER_RELEASES_DIR ??
    join(homedir(), '.local', 'share', 'finder-releases'),
  workspace,
  published: publishedNow,
  vps: serverHere,
  execute: run,
  now: () => new Date(),
})

export const releaseHere = (workspace: ReleaseWorld['workspace']) =>
  makeRelease(worldHere(workspace))

if (import.meta.main) {
  const [command, first, second] = process.argv.slice(2)
  const checkout = resolve(import.meta.dirname, '..', '..')
  const world = worldHere(
    new Workspace(checkout, async () =>
      (await run('gh', ['auth', 'token', '--user', 'YgorPerez'])).stdout.trim(),
    ),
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
  else if (command === 'publish' && first && second)
    await publish(world, first, second)
  else {
    console.error(
      'pnpm finder:release status | lock <who> | unlock <who> | publish <sha> <who>',
    )
    process.exitCode = 2
  }
}
