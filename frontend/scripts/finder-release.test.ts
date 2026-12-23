// A release from the lock to both channels (#2933): the real steps of `release.sh` and `channels.ts` over a small tree,
// with stand-ins for the Android tools, for the build and for the server. No signing key and no network.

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
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { makeRelease, type ReleaseWorld } from './finder-release.ts'
import { run } from './routine/workspace.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const FINDER = 'packages/finder'
const PIN = `${FINDER}/modules/finder-device/android/engine/pin.env`

/** An "APK" is a text: its first line is the version. */
const TOOLS = {
  apksigner:
    '#!/bin/bash\necho "Signer #1 certificate SHA-256 digest: abc123"\n',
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
echo "pnpm $*" >> "$CALLS"
[[ "$*" == *runtimeversion* ]] && echo '{"runtimeVersion":"${'a'.repeat(40)}"}'
exit 0
`,
  java: '#!/bin/bash\n',
  go: '#!/bin/bash\n',
  curl: `#!/bin/bash
url=\${!#}
while [ "$1" != -o ]; do shift; done
cp "$SERVER/\${url#https://finder.temestudo.cloud/android/}" "$2"
`,
}

const GRADLEW = `#!/bin/bash
[ -n "$FINDER_RELEASE_STORE_PASSWORD" ] || exit 1
echo "gradlew $*" >> "$CALLS"
[ ! -e "$BROKEN" ] || exit 1
mkdir -p app/build/outputs/apk/release
node -p 'const v = require("../app-version.json"); v.code + " " + v.name' > app/build/outputs/apk/release/Finder-release.apk
`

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
  write(at('keys/release.env'), 'FINDER_RELEASE_STORE_PASSWORD=a-password\n')
  write(at('keys/finder-release.jks'), 'a key')

  // The commit to release.
  for (const path of [
    'distribution/channels.ts',
    'distribution/release.sh',
    'certs/updates.pem',
    'LICENSE',
    'NOTICE',
  ]) {
    mkdirSync(dirname(join(tree, FINDER, path)), { recursive: true })
    copyFileSync(join(REPO, FINDER, path), join(tree, FINDER, path))
  }
  write(join(tree, PIN), 'PIN=1\n')
  write(join(tree, FINDER, 'package.json'), '{"type":"module"}')
  write(join(tree, FINDER, 'android/gradlew'), GRADLEW, 0o755)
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
  const trouble = { afterTeste: false }
  const world: ReleaseWorld = {
    folder: at('releases'),
    workspace: {
      checkout: tree,
      git: async (...args) => git(...args),
      fetch: async () => '',
    },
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
        if (trouble.afterTeste && script.includes('.estavel.next'))
          throw new Error('the connection fell')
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
          BROKEN: at('broken'),
        },
      }),
    now: () => new Date('2026-11-20T12:00:00Z'),
  }
  return {
    at,
    calls: () => readFileSync(calls, 'utf8'),
    codeAt,
    last,
    release: makeRelease(world),
    trouble,
    version,
    world,
  }
}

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

test('a release goes to teste and then to estavel; one that fell in between goes on without a new build', async () => {
  const p = await pc()
  await p.release.take('failure 3')
  const commit = p.version(1107, '1.2.0-beta.28')

  writeFileSync(p.at('broken'), '')
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow(
    'Command failed',
  )
  expect(p.codeAt('teste')).toBe(1106)
  execFileSync('rm', [p.at('broken')])

  p.trouble.afterTeste = true
  await expect(p.release.publish(commit, 'failure 3')).rejects.toThrow('fell')
  expect([p.codeAt('teste'), p.codeAt('estavel')]).toEqual([1107, 1106])
  const built = p.calls()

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
