import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import config, { updatesFor } from './app.config.ts'
import { readHandoff } from './handoff.ts'
import { LINK_HOST } from './app-links.ts'
import { linkRoute } from './routes.ts'

// What expo prebuild writes into MainActivity (#2754): the links the app
// opened before Expo generated it.
const opened = (link: string) => {
  const { protocol, host, pathname } = new URL(link)
  return (config.android?.intentFilters ?? []).some(
    (filter) =>
      filter.action === 'VIEW' &&
      ['DEFAULT', 'BROWSABLE'].every((c) => filter.category?.includes(c)) &&
      [filter.data ?? []]
        .flat()
        .some(
          (data) =>
            'finder:' === protocol &&
            data.scheme === 'finder' &&
            data.host === host &&
            pathname.startsWith(data.pathPrefix ?? ''),
        ),
  )
}

await test('the generated app opens the finder:// links it opened before', () => {
  assert.ok(opened('finder://play/tt9000102/2/7'))
  assert.ok(opened('finder://participar/abc'))
  assert.ok(opened('finder://como-foi/abc'))
  assert.ok(opened('finder://conectado'))
  assert.ok(!opened('finder://outro/abc'))
  assert.equal(readHandoff('finder://outro/abc'), null)
})

await test('a finder:// link to a site page opens the app on its route (#2755)', () => {
  for (const link of [
    'finder://filme/tt9000102',
    'finder://serie/tt9000301',
    'finder://nome/Q42',
    'finder://explorar',
    'finder://buscar',
    'finder://sessoes',
    'finder://sessoes/abc',
    'finder://voce',
    'finder://amigos',
    'finder://downloads',
  ]) {
    assert.ok(opened(link), link)
    assert.ok(linkRoute(link), link)
  }
})

await test('the APK takes its version from app-version.json, which the module reads too', () => {
  const version = JSON.parse(readFileSync('app-version.json', 'utf8')) as {
    code: number
    name: string
  }
  assert.equal(config.android?.versionCode, version.code)
  assert.equal(config.version, version.name)
  assert.match(
    readFileSync('modules/finder-device/android/build.gradle', 'utf8'),
    /app-version\.json/,
  )
})

await test('one APK for phone and TV, with the native code in the local module', () => {
  assert.deepEqual(config.plugins?.[0], [
    '@react-native-tvos/config-tv',
    { isTV: true },
  ])
  assert.equal(config.android?.package, 'cloud.temestudo.finder')
  const module = JSON.parse(
    readFileSync('modules/finder-device/expo-module.config.json', 'utf8'),
  ) as { android: { modules: string[] } }
  assert.deepEqual(module.android.modules, [
    'cloud.temestudo.finder.FinderDeviceModule',
  ])
})

await test('the app takes signed updates from the site, and none without the certificate', () => {
  assert.deepEqual(config.runtimeVersion, { policy: 'fingerprint' })
  assert.deepEqual(updatesFor(false), { enabled: false })
  assert.deepEqual(updatesFor(true), {
    enabled: true,
    url: 'https://finder.temestudo.cloud/app/atualizacao',
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
    codeSigningCertificate: './certs/updates.pem',
    codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
  })
  assert.equal(config.updates?.enabled, existsSync('certs/updates.pem'))
})

/** The runtime version of the app with `change` made to a copy of it, as the
 * APK's build and app-update.yml resolve it. */
async function runtimeWith(change: (app: string) => void) {
  const app = mkdtempSync(join(tmpdir(), 'finder-runtime-'))
  try {
    for (const path of [
      '.gitignore',
      'app-links.ts',
      'app-version.json',
      'app.config.ts',
      'certs',
      'fingerprint.config.cjs',
      'modules',
      'package.json',
      'plugins',
    ])
      cpSync(path, join(app, path), {
        recursive: true,
        // What Gradle leaves on a machine that built the module.
        filter: (from) => !/android\/(build|\.gradle)$/.test(from),
      })
    symlinkSync(join(process.cwd(), 'node_modules'), join(app, 'node_modules'))
    change(app)
    const { stdout } = await promisify(execFile)(
      join(process.cwd(), 'node_modules/.bin/expo-updates'),
      ['runtimeversion:resolve', '--platform', 'android'],
      { cwd: app, maxBuffer: 64 * 1024 * 1024 },
    )
    const { runtimeVersion } = JSON.parse(stdout) as { runtimeVersion: string }
    assert.match(runtimeVersion, /^[0-9a-f]{40}$/)
    return runtimeVersion
  } finally {
    rmSync(app, { recursive: true, force: true })
  }
}

await test('a new test keeps the runtime version, and native code changes it (#2867)', async () => {
  const kotlin = 'modules/finder-device/android/src'
  const [before, tested, native] = await Promise.all([
    runtimeWith(() => {}),
    runtimeWith((app) => {
      const path = join(app, 'package.json')
      const json = JSON.parse(readFileSync(path, 'utf8')) as {
        scripts: { test: string }
      }
      json.scripts.test += ' another.test.ts'
      writeFileSync(path, JSON.stringify(json, null, 2))
      writeFileSync(
        join(app, kotlin, 'test/java/AnotherTest.kt'),
        'class AnotherTest\n',
      )
      appendFileSync(join(app, kotlin, 'test/java/UpdateTest.kt'), '// more\n')
    }),
    runtimeWith((app) =>
      appendFileSync(
        join(app, kotlin, 'main/java/cloud/temestudo/finder/Updates.kt'),
        '// more\n',
      ),
    ),
  ])
  assert.equal(tested, before)
  assert.notEqual(native, before)
})

/** The verified https filters expo prebuild writes (#2756): a link to the
 * site that Android hands the app without asking, once the site's
 * assetlinks.json names the APK. */
const verified = (link: string) => {
  const { protocol, host, pathname } = new URL(link)
  return (config.android?.intentFilters ?? []).some(
    (filter) =>
      filter.autoVerify === true &&
      filter.action === 'VIEW' &&
      ['DEFAULT', 'BROWSABLE'].every((c) => filter.category?.includes(c)) &&
      [filter.data ?? []]
        .flat()
        .every((data) => data.scheme === 'https' && data.host === LINK_HOST) &&
      [filter.data ?? []]
        .flat()
        .some(
          (data) =>
            protocol === 'https:' &&
            host === data.host &&
            (data.path === pathname ||
              (data.pathPrefix !== undefined &&
                pathname.startsWith(data.pathPrefix))),
        ),
  )
}

await test("a link to the site's film, série, name, Sessão and Explorar opens the app (#2756)", () => {
  for (const path of [
    '/filme/tt9000102',
    '/serie/tt9000301',
    '/nome/Q42',
    '/explorar',
    '/buscar',
    '/sessoes',
    '/sessoes/abc',
    '/voce',
    '/amigos',
  ]) {
    const link = `https://finder.temestudo.cloud${path}`
    assert.ok(verified(link), link)
    assert.ok(linkRoute(link), link)
  }
})

await test("the site keeps the pages the app has no route for, and its old name's redirect", () => {
  for (const link of [
    'https://finder.temestudo.cloud/',
    'https://finder.temestudo.cloud/entrar',
    'https://finder.temestudo.cloud/downloads',
    'https://finder.temestudo.cloud/voce/contas',
    'https://finder.temestudo.cloud/explorar/x',
    'https://finder.temestudo.cloud/.well-known/assetlinks.json',
    'https://finder.temestudo.cloud/android/estavel/Finder.apk',
    'https://cinema.temestudo.cloud/filme/tt9000102',
  ])
    assert.ok(!verified(link), link)
})
