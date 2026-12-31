// A release from the lock to both channels (#2933): the real steps of `release.sh` and `channels.ts` over a small tree,
// with stand-ins for the Android tools and for the server. The commit's build runs in the real sandbox where there is one.
// No signing key and no network.

import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import type { BuildCache } from './finder-build-cache.ts'
import {
  buildApk,
  makeRelease,
  type Pending,
  type ReleaseWorld,
} from './finder-release.ts'
import { run } from './routine/workspace.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const FINDER = 'packages/finder'
const PIN = `${FINDER}/modules/finder-device/android/engine/pin.env`

/** An "APK" is a text: its first line is the version. */
const TOOLS = {
  apksigner: `#!/bin/bash
[ "$1" = sign ] || { echo "Signer #1 certificate SHA-256 digest: abc123"; exit; }
[ -n "$FINDER_RELEASE_STORE_PASSWORD" ] || exit 1
while [ "$1" != --out ]; do shift; done
cp "$3" "$2"
`,
  zipalign: '#!/bin/bash\n',
  aapt: `#!/bin/bash
if [ "$2" = xmltree ]; then echo 'https://finder.temestudo.cloud/app/atualizacao BEGIN CERTIFICATE'; exit; fi
read -r code name < "$3"
echo "package: name='cloud.temestudo.finder' versionCode='$code' versionName='$name' x"
echo "native-code: 'arm64-v8a' 'armeabi-v7a'"
echo leanback-launchable-activity
`,
  unzip: `#!/bin/bash
[ "$1" = -tq ] && exit
case $3 in
  assets/fingerprint) printf ${'a'.repeat(40)} ;;
  assets/*) cat "$TREE/${FINDER}/\${3#assets/}" ;;
esac
`,
  pnpm: `#!/bin/bash
echo "in \${PWD##*/}: pnpm $*" >> "$CALLS"
`,
  java: '#!/bin/bash\n',
  go: '#!/bin/bash\n',
  curl: `#!/bin/bash
url=\${!#}
while [ "$1" != -o ]; do shift; done
cp "$SERVER/\${url#https://finder.temestudo.cloud/android/}" "$2"
`,
}

const write = (file: string, text: string, mode = 0o600) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  chmodSync(file, mode)
}

async function pc() {
  const root = tempFolder('release')
  const at = (...names: string[]) => join(root, ...names)
  const calls = at('calls')
  const server = at('server')
  const tree = at('repo')
  for (const [name, text] of Object.entries(TOOLS)) {
    write(at('bin', name), text, 0o755)
    write(at('sdk/build-tools/36.0.0', name), text, 0o755)
  }
  write(at('sdk/platforms/android-36/android.jar'), '')
  write(
    at('keys/release.env'),
    'FINDER_RELEASE_STORE_PASSWORD=a-password\nFINDER_RELEASE_KEY_ALIAS=finder\n',
  )
  write(at('keys/finder-release.jks'), 'a key')

  // The commit to release.
  for (const path of [
    'certs/updates.pem',
    'lab/lab.keystore',
    'LICENSE',
    'NOTICE',
  ]) {
    mkdirSync(dirname(join(tree, FINDER, path)), { recursive: true })
    copyFileSync(join(REPO, FINDER, path), join(tree, FINDER, path))
  }
  write(join(tree, PIN), 'PIN=1\n')
  write(join(tree, FINDER, 'package.json'), '{"type":"module"}')
  // What the commit has of these never runs beside the keys.
  for (const path of ['channels.ts', 'release.sh'])
    write(join(tree, FINDER, 'distribution', path), 'exit 1 // not this one')
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: tree, encoding: 'utf8' }).trim()
  git('init', '-q')
  const version = (code: number, name: string) => {
    write(
      join(tree, FINDER, 'app-version.json'),
      JSON.stringify({ code, name }),
    )
    git('add', '-A')
    git(
      '-c',
      'user.name=a',
      '-c',
      'user.email=a@example.org',
      'commit',
      '--allow-empty',
      '-qm',
      name,
    )
    git('update-ref', 'refs/remotes/origin/master', 'HEAD')
    return git('rev-parse', 'HEAD')
  }
  version(1106, '1.2.0-beta.27')

  // The last release, made by hand, and the server as it left it.
  const last = at('releases', 'beta27.x')
  const web = join(last, 'web', '1106')
  write(join(web, 'Finder.apk'), '1106 1.2.0-beta.27\n')
  write(join(web, 'source.tar.gz'), 'the source')
  write(join(web, 'index.html'), 'the page')
  write(
    join(web, 'versions.json'),
    JSON.stringify([{ code: 1106, name: '1.2.0-beta.27' }]),
  )
  const sums = (folder: string, ...files: string[]) =>
    execFileSync('sha256sum', files, { cwd: folder, encoding: 'utf8' })
  write(
    join(last, 'teste.sha256'),
    sums(web, 'Finder.apk', 'index.html', 'versions.json', 'source.tar.gz'),
  )
  write(join(last, 'source/dependencies/ffmpeg.tar.gz'), 'ffmpeg')
  write(
    join(last, 'source/dependencies/SHA256SUMS'),
    sums(join(last, 'source/dependencies'), 'ffmpeg.tar.gz'),
  )
  write(
    join(last, 'source/ANDROID-RELEASE.md'),
    `Compilado do commit ${'b'.repeat(40)}.\n`,
  )
  write(join(last, 'source', PIN), 'PIN=1\n')
  cpSync(web, join(server, '1106'), { recursive: true })
  for (const channel of ['teste', 'estavel'])
    symlinkSync('1106', join(server, channel))

  const codeAt = (channel: string) =>
    Number(readlinkSync(join(server, channel)))
  const trouble = {
    beforeTeste: false,
    afterTeste: false,
    build: false,
    /** Runs just before the server's old releases are deleted. */
    cleaning: () => {},
  }
  /** What each build found in the cache, and whether it could write. */
  const caches: { found: string[]; writes: boolean }[] = []
  const pending: Pending[] = []
  const regressions: number[] = []
  const world: ReleaseWorld = {
    folder: at('releases'),
    workspace: {
      checkout: tree,
      git: async (...args) => git(...args),
      fetch: async () => '',
      isAncestor: async (commit, of) =>
        spawnSync('git', ['merge-base', '--is-ancestor', commit, of], {
          cwd: tree,
        }).status === 0,
    },
    pending: async () => pending,
    regressions: async () => regressions,
    published: async () => ({
      teste: (
        JSON.parse(
          readFileSync(join(server, 'teste/versions.json'), 'utf8'),
        ) as { code: number; name: string }[]
      )[0]!,
      estavel: codeAt('estavel'),
    }),
    vps: () => ({
      run: (script) => {
        if (trouble.beforeTeste && script.includes('.teste.next'))
          throw new Error('the connection fell')
        if (trouble.afterTeste && script.includes('.estavel.next'))
          throw new Error('the connection fell')
        if (script.includes('.old')) trouble.cleaning()
        const ended = spawnSync('bash', ['-s'], {
          input: script.replaceAll('/opt/filmes/android', server),
          encoding: 'utf8',
        })
        if (ended.status !== 0) throw new Error(ended.stderr)
        return ended.stdout
      },
      send: (file, to) =>
        copyFileSync(file, to.replace('/opt/filmes/android', server)),
      upload: () => undefined,
      receive: () => undefined,
    }),
    execute: (command, args, options) =>
      run(command, args, {
        ...options,
        env: {
          ...options?.env,
          PATH: `${at('bin')}:${process.env.PATH}`,
          ANDROID_HOME: at('sdk'),
          JAVA_HOME: at('java'),
          FINDER_KEYS: at('keys'),
          CALLS: calls,
          SERVER: server,
          TREE: tree,
        },
      }),
    build: async (folder, { files, writes }) => {
      caches.push({ found: readdirSync(files), writes })
      if (writes) write(join(files, `${codeAt('teste') + 1}`), 'an output')
      if (trouble.build) throw new Error('the build failed')
      write(calls, `${readFileSync(calls, 'utf8')}build\n`)
      const { code, name } = JSON.parse(
        readFileSync(join(folder, 'src', FINDER, 'app-version.json'), 'utf8'),
      ) as { code: number; name: string }
      write(join(folder, 'unsigned/Finder.apk'), `${code} ${name}\n`)
      write(join(folder, 'unsigned/runtime'), 'a'.repeat(40))
    },
    owners: true,
    now: () => new Date('2026-11-20T12:00:00Z'),
  }
  return {
    at,
    caches,
    calls: () => readFileSync(calls, 'utf8'),
    codeAt,
    last,
    pending,
    regressions,
    release: makeRelease(world),
    trouble,
    version,
    world,
  }
}

test("the lab app's public key is in no release, and any other key stops it (#5892)", async () => {
  const p = await pc()
  await p.release.take('failure 3')
  await p.release.publish(p.version(1107, '1.2.0-beta.28'), 'failure 3')
  const source = execFileSync('tar', [
    'tzf',
    p.at('server/1107/source.tar.gz'),
  ]).toString()
  expect(source).toContain(`${FINDER}/certs/updates.pem`)
  expect(source).not.toContain('keystore')

  p.release.free('failure 3')
  await p.release.take('failure 3')
  write(p.at('repo', FINDER, 'lab/other.keystore'), 'a key')
  const commit = p.version(1108, '1.2.0-beta.29')
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow(
    'release.sh prepare: failed',
  )
  expect(p.codeAt('teste')).toBe(1107)
})

test('one release at a time, and none while master has a version teste does not', async () => {
  const p = await pc()
  const next = { code: 1107, name: '1.2.0-beta.28' }
  expect(await p.release.take('failure 3')).toEqual(next)
  // Where every session of this PC looks.
  expect(
    JSON.parse(readFileSync(p.at('releases', 'LOCK.json'), 'utf8')),
  ).toMatchObject({ who: 'failure 3', version: next })
  expect(await p.release.take('another session')).toBeNull()
  p.release.free('another session')
  // Another process of the same one goes on.
  expect(await makeRelease(p.world).take('failure 3')).toEqual(next)
  await expect(p.release.publish('c'.repeat(40), 'someone')).rejects.toThrow(
    'not held',
  )
  p.release.free('failure 3')
  p.version(1107, '1.2.0-beta.28')
  expect(await p.release.take('failure 3')).toBeNull()
})

test('a merged PR that waits for a device holds the release until its label goes', async () => {
  const p = await pc()
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => said.mockRestore())
  const merged = p.version(1106, '1.2.0-beta.27')
  // One merged into a branch that is not on `master` holds nothing.
  p.pending.push({ number: 7, commit: 'd'.repeat(40) })
  expect(await p.release.take('failure 3')).not.toBeNull()
  p.release.free('failure 3')

  p.pending.push({ number: 8, commit: merged })
  expect(await p.release.take('failure 3')).toBeNull()
  expect(said.mock.lastCall?.[0]).toMatch(/device-pending\): #8$/)
  p.pending.length = 0
  expect(await p.release.take('failure 3')).not.toBeNull()

  // One that came in after the lock.
  const commit = p.version(1107, '1.2.0-beta.28')
  p.pending.push({ number: 9, commit })
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow('#9')
  expect(p.codeAt('teste')).toBe(1106)
})

test('a regression the daily run confirmed holds the release until its issue closes or loses the label (#5898)', async () => {
  const p = await pc()
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => said.mockRestore())
  p.regressions.push(12)
  expect(await p.release.take('failure 3')).toBeNull()
  expect(said.mock.lastCall?.[0]).toMatch(/device-regression\): #12$/)
  expect(existsSync(p.at('releases', 'LOCK.json'))).toBe(false)
  p.regressions.length = 0
  expect(await p.release.take('failure 3')).not.toBeNull()

  // One the daily run confirmed after the lock.
  const commit = p.version(1107, '1.2.0-beta.28')
  p.regressions.push(13)
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow(
    'device-regression): #13',
  )
  expect(p.codeAt('teste')).toBe(1106)
})

test('no release begins when GitHub does not say whether a regression is open', async () => {
  const p = await pc()
  p.world.regressions = () => Promise.reject(new Error('GitHub did not answer'))
  await expect(p.release.take('failure 3')).rejects.toThrow('did not answer')
  expect(existsSync(p.at('releases', 'LOCK.json'))).toBe(false)
})

test('no release begins when GitHub does not say what waits for a device', async () => {
  const p = await pc()
  p.world.pending = () => Promise.reject(new Error('GitHub did not answer'))
  await expect(p.release.take('failure 3')).rejects.toThrow('did not answer')
  expect(existsSync(p.at('releases', 'LOCK.json'))).toBe(false)
})

test('a release goes to teste and then to estavel; one that fell in between goes on without a new build', async () => {
  const p = await pc()
  await p.release.take('failure 3')
  const commit = p.version(1107, '1.2.0-beta.28')

  p.trouble.build = true
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow(
    'the build failed',
  )
  expect(p.codeAt('teste')).toBe(1106)
  p.trouble.build = false

  p.trouble.afterTeste = true
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow('fell')
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1106])
  const built = p.calls()
  // The commit's code ran in the build, and in nothing beside the keys. The
  // install runs inside `src`: Corepack takes the pnpm of its folder.
  expect(built.trim().split('\n')).toEqual([
    'in src: pnpm install --frozen-lockfile',
    'in src: pnpm install --frozen-lockfile',
    'build',
  ])

  p.trouble.afterTeste = false
  await p.release.publish(commit, 'failure 3')
  expect(p.calls()).toBe(built)
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1107])
  expect(readdirSync(p.at('server/1107')).sort()).toEqual([
    'Finder.apk',
    'index.html',
    'source.tar.gz',
    'versions.json',
  ])
  expect(
    JSON.parse(readFileSync(p.at('server/teste/versions.json'), 'utf8')),
  ).toMatchObject([{ code: 1107 }, { code: 1106 }])
  expect(existsSync(p.at('releases', 'LOCK.json'))).toBe(false)
  expect(existsSync(p.last)).toBe(true)
  // The next one starts from this one.
  await p.release.take('failure 4')
  await p.release.publish(p.version(1108, '1.2.0-beta.29'), 'failure 4')
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1108, 1108])
})

/** A release whose build is ready and never got to `teste`, and the fix
 * merged after it under the same version. */
async function stoppedBeforeTeste() {
  const p = await pc()
  await p.release.take('a session')
  const old = p.version(1107, '1.2.0-beta.28')
  p.trouble.beforeTeste = true
  await expect(p.release.publish(old, 'a session')).rejects.toThrow('fell')
  p.trouble.beforeTeste = false
  expect(p.codeAt('teste')).toBe(1106)
  return { ...p, old, fixed: p.version(1107, '1.2.0-beta.28') }
}

const builds = (p: { calls: () => string }) =>
  p
    .calls()
    .split('\n')
    .filter((line) => line === 'build').length

const commitOnline = (p: { at: (...names: string[]) => string }) =>
  execFileSync(
    'tar',
    ['xzOf', p.at('server/1107/source.tar.gz'), './ANDROID-RELEASE.md'],
    { encoding: 'utf8' },
  )

test('a ready build that never got to teste goes out only for its own commit', async () => {
  const p = await stoppedBeforeTeste()
  await p.release.publish(p.old, 'a session')
  expect(builds(p)).toBe(1)
  expect(commitOnline(p)).toContain(p.old)
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1107])
})

test('another commit is built again while teste does not have the version, also over what the last run left on the server', async () => {
  const p = await stoppedBeforeTeste()
  expect(commitOnline(p)).toContain(p.old)
  await p.release.publish(p.fixed, 'a session')
  expect(builds(p)).toBe(2)
  expect(commitOnline(p)).toContain(p.fixed)
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1107])
  expect(readdirSync(p.at('server')).sort()).toEqual([
    '1106',
    '1107',
    'estavel',
    'teste',
  ])
})

test('another commit is refused once teste has the version, whatever this PC and the site say', async () => {
  const p = await pc()
  await p.release.take('a session')
  const old = p.version(1107, '1.2.0-beta.28')
  p.trouble.afterTeste = true
  await expect(p.release.publish(old, 'a session')).rejects.toThrow('fell')
  p.trouble.afterTeste = false
  const fixed = p.version(1107, '1.2.0-beta.28')
  const refused = (world: ReleaseWorld) =>
    expect(makeRelease(world).publish(fixed, 'a session')).rejects.toThrow(
      `teste already has 1107, and the build here is not of ${fixed}`,
    )
  await refused(p.world)
  // An old answer of the site.
  await refused({
    ...p.world,
    published: async () => ({
      teste: { code: 1106, name: '1.2.0-beta.27' },
      estavel: 1106,
    }),
  })
  expect(builds(p)).toBe(1)
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1106])

  // The refusals left the build, and its own commit still ends the release.
  const folder = p.at('releases', '1.2.0-beta.28-1107')
  cpSync(folder, p.at('kept'), { recursive: true, verbatimSymlinks: true })
  rmSync(folder, { recursive: true })
  await refused(p.world)
  cpSync(p.at('kept'), folder, { recursive: true, verbatimSymlinks: true })
  await p.release.publish(old, 'a session')
  expect(builds(p)).toBe(1)
  expect(commitOnline(p)).toContain(old)
  expect(p.codeAt('estavel')).toBe(1107)
})

test('one for teste only leaves estavel alone and holds the lock until the owner decides', async () => {
  const p = await pc()
  await p.release.take('failure 3')
  const commit = p.version(1107, '1.2.0-beta.28')
  await p.release.publish(commit, 'failure 3', 'teste')
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1106])
  // The routine can publish neither this one again nor another.
  expect(await p.release.take('failure 3')).toBeNull()
  expect(await p.release.take('failure 4')).toBeNull()
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow(
    'not held',
  )
  expect(p.codeAt('estavel')).toBe(1106)

  const built = p.calls()
  await p.release.publish(commit, 'owner')
  expect(p.calls()).toBe(built)
  expect(p.codeAt('estavel')).toBe(1107)
  expect(existsSync(p.at('releases', 'LOCK.json'))).toBe(false)
})

test('one left in teste lets the next one begin from it', async () => {
  const p = await pc()
  await p.release.take('a session')
  const commit = p.version(1107, '1.2.0-beta.28')
  await p.release.publish(commit, 'a session', 'teste')
  p.release.free('owner')
  await p.release.take('a session')
  const next = p.version(1108, '1.2.0-beta.29')
  await p.release.publish(next, 'a session', 'teste')
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1108, 1106])
})

/** Releases the next version as `who` and says what its build found. */
async function releaseNext(
  p: Awaited<ReturnType<typeof pc>>,
  { who = 'a session', owners = true } = {},
) {
  const release = makeRelease({ ...p.world, owners })
  const { code, name } = (await release.take(who))!
  await release.publish(p.version(code, name), who)
  return p.caches.at(-1)!
}

test('only a release the owner started leaves something in the build cache; the routine reads it', async () => {
  const p = await pc()
  expect(await releaseNext(p)).toEqual({ found: [], writes: true })
  const read = { found: ['1107'], writes: false }
  const routine = { who: 'failure 3', owners: false }
  expect(await releaseNext(p, routine)).toEqual(read)
  // One the routine began is the routine's, also when the owner ends it.
  expect(await releaseNext(p, { who: 'failure 4' })).toEqual(read)
  expect(await releaseNext(p)).toEqual({ found: ['1107'], writes: true })
})

/** A server with old releases, and with names that are not releases. */
function manyOnline(p: Awaited<ReturnType<typeof pc>>) {
  const online = (...names: string[]) => p.at('server', ...names)
  for (const name of [
    '1099',
    '1100',
    '1101',
    '1102',
    '1103',
    '1104',
    '1105',
    '2000',
    'cc445b94',
    '.promote1097.x',
  ])
    for (const file of ['Finder.apk', 'source.tar.gz'])
      write(online(name, file), name)
  symlinkSync('1106', online('1098'))
  return {
    online,
    names: () => readdirSync(online()).sort(),
    point: (channel: string, to: string) => {
      rmSync(online(channel), { force: true })
      symlinkSync(to, online(channel))
    },
  }
}

test('a release deletes the old ones of the server, and its page offers no download of them', async () => {
  const p = await pc()
  const { online, names, point } = manyOnline(p)
  // What a cleaning that died left.
  write(online('.1090.old', 'source.tar.gz'), 'old')
  p.trouble.cleaning = () => point('estavel', '1100')
  await releaseNext(p)
  expect(names()).toEqual([
    '.promote1097.x',
    '1098',
    '1100',
    '1105',
    '1106',
    '1107',
    '2000',
    'cc445b94',
    'estavel',
    'teste',
  ])
  for (const code of ['1100', '1105'])
    expect(readdirSync(online(code)).sort()).toEqual([
      'Finder.apk',
      'source.tar.gz',
    ])
  const page = readFileSync(online('teste/index.html'), 'utf8')
  expect(page).toContain('1.2.0-beta.27 · 1106')
  expect(
    [...page.matchAll(/href="([^"]+)"/g)].map(([, link]) => link).sort(),
  ).toEqual([
    '/android/1107/Finder.apk',
    '/android/1107/source.tar.gz',
    '/android/estavel/Finder.apk',
    '/android/estavel/source.tar.gz',
  ])
})

test('with a channel out of place nothing on the server is deleted, and the release still ends well', async () => {
  const p = await pc()
  const { online, names, point } = manyOnline(p)
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  onTestFinished(() => said.mockRestore())
  const troubles = [
    () => rmSync(online('estavel')),
    () => point('estavel', 'cc445b94'),
    () => point('estavel', '2000'),
    () => point('teste', '1106'),
    () => {
      throw new Error('the connection fell')
    },
  ]
  for (const [i, trouble] of troubles.entries()) {
    const before = names()
    const code = String(1107 + i)
    said.mockClear()
    p.trouble.cleaning = trouble
    await releaseNext(p)
    expect(said).toHaveBeenCalledWith(
      expect.stringContaining(`${code} is live`),
    )
    expect(existsSync(p.at('releases', 'LOCK.json'))).toBe(false)
    point('teste', code)
    point('estavel', code)
    expect(names()).toEqual([...before, code].sort())
  }
})

test('older releases cleaned of their web folder do not stop the next one', async () => {
  const p = await pc()
  // What a cleaning by hand leaves: the APK, the sums and, in this script's own, the mark.
  const cleaned = (name: string, code?: number) => {
    write(p.at('releases', name, 'teste.sha256'), 'the sums')
    if (code !== undefined)
      write(
        p.at('releases', name, 'mark.json'),
        JSON.stringify({ code, commit: 'c' }),
      )
  }
  cleaned('beta17.x')
  cleaned('beta25', 1104)
  cleaned('beta26', 1105)
  await releaseNext(p)
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1107])
  // Two of its own stay, the newest; the ones made by hand are not its to remove.
  expect(readdirSync(p.at('releases')).sort()).toEqual([
    '1.2.0-beta.28-1107',
    'beta17.x',
    'beta26',
    'beta27.x',
    'build-cache',
  ])
})

test('a last release that lost a version it hands on stops the next one before the build, and is named', async () => {
  const p = await pc()
  await p.release.take('failure 3')
  p.trouble.afterTeste = true
  const commit = p.version(1107, '1.2.0-beta.28')
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow('fell')
  p.release.free('failure 3')
  const built = p.calls()
  const web = p.at('releases/1.2.0-beta.28-1107/web')

  // `teste` is ahead: the one in `estavel` goes on too.
  await p.release.take('failure 4')
  const next = p.version(1108, '1.2.0-beta.29')
  const stopped = (text: string) =>
    expect(p.release.publish(next, 'failure 4')).rejects.toThrow(text)
  rmSync(join(web, '1106'), { recursive: true })
  await stopped('1.2.0-beta.28-1107 has no web/1106/Finder.apk')
  rmSync(web, { recursive: true })
  await stopped('1.2.0-beta.28-1107 has no web/1107/Finder.apk')
  expect(p.calls()).toBe(built)
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1106])
})

test('a last release that lost its version stops the next one, and is named', async () => {
  const p = await pc()
  rmSync(join(p.last, 'web'), { recursive: true })
  await expect(releaseNext(p)).rejects.toThrow(
    'teste is at 1106, and beta27.x is at 0',
  )
})

const boxed =
  spawnSync('/usr/bin/bwrap', ['--unshare-all', '--ro-bind', '/', '/', 'true'])
    .status === 0

test.runIf(boxed)(
  'the code of the commit builds with no key, no login and no network, and cannot leave a link in place of the APK',
  async () => {
    const folder = tempFolder('build')
    const secret = join(tempFolder('keys'), 'release.env')
    write(secret, 'a-password')
    vi.stubEnv('FINDER_RELEASE_KEY_ALIAS', 'the-real-alias')
    onTestFinished(() => void vi.unstubAllEnvs())
    const finder = join(folder, 'src', FINDER)
    const cache: BuildCache = { files: tempFolder('cache'), writes: true }
    // It says what it could read in the place of the APK.
    const gradlew = (last: string) =>
      write(
        join(finder, 'android/gradlew'),
        `#!/bin/bash
apk=app/build/outputs/apk/release; mkdir -p $apk
{ cat ${secret} || echo no key; ls /home; echo "$FINDER_RELEASE_KEY_ALIAS"
  timeout 5 bash -c '> /dev/tcp/1.1.1.1/443' && echo network; } > $apk/Finder-release.apk 2> /dev/null
${last}
exit 0
`,
        0o755,
      )
    write(
      join(finder, 'package.json'),
      JSON.stringify({ scripts: { prebuild: 'true' } }),
    )
    const updates = (last: string) =>
      write(
        join(finder, 'node_modules/.bin/expo-updates'),
        `#!/bin/bash\n${last}\necho '{"runtimeVersion":"abc"}'\n`,
        0o755,
      )
    gradlew('')
    updates('')
    await buildApk(folder, cache)
    const left = (name: string) =>
      readFileSync(join(folder, 'unsigned', name), 'utf8')
    expect(left('Finder.apk').trim().split('\n')).toEqual([
      'no key',
      'agent',
      'throwaway',
    ])
    expect(left('runtime')).toBe('abc')

    // The last of the commit's code to run puts a link where the APK was.
    updates(`ln -sf ${secret} /out/Finder.apk`)
    await expect(buildApk(folder, cache)).rejects.toThrow(/no plain/)
    expect(readFileSync(secret, 'utf8')).toBe('a-password')
  },
)

test.runIf(boxed)(
  'what a build that may not write leaves in the cache is gone with its sandbox, and it reads what others left',
  async () => {
    const folder = tempFolder('build')
    const files = tempFolder('cache')
    write(join(files, 'kept'), 'from the owner')
    const finder = join(folder, 'src', FINDER)
    write(
      join(finder, 'package.json'),
      JSON.stringify({ scripts: { prebuild: 'true' } }),
    )
    write(
      join(finder, 'node_modules/.bin/expo-updates'),
      `#!/bin/bash\necho '{"runtimeVersion":"abc"}'\n`,
      0o755,
    )
    // The commit's own code may do worse than Gradle's settings say.
    write(
      join(finder, 'android/gradlew'),
      `#!/bin/bash
set -e
apk=app/build/outputs/apk/release; mkdir -p $apk
cat /cache/kept > $apk/Finder-release.apk
echo poison > /cache/kept; echo poison > /cache/new
# ccache's folder is a part of the same one, where this PC has ccache.
mkdir -p "\${CCACHE_DIR-/cache/ccache}"; echo poison > "\${CCACHE_DIR-/cache/ccache}/new"
`,
      0o755,
    )
    await buildApk(folder, { files, writes: false })
    expect(readFileSync(join(folder, 'unsigned/Finder.apk'), 'utf8')).toBe(
      'from the owner',
    )
    expect(readdirSync(files)).toEqual(['kept'])
    expect(readFileSync(join(files, 'kept'), 'utf8')).toBe('from the owner')

    await buildApk(folder, { files, writes: true })
    expect(readdirSync(files).sort()).toEqual(['ccache', 'kept', 'new'])
  },
)
