import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import config, { updatesFor } from './app.config.ts'
import { readHandoff } from './handoff.ts'
import { LINK_HOST } from './app-links.ts'
import { linkPlace } from './routes.ts'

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
    assert.ok(linkPlace(link), link)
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
    assert.ok(linkPlace(link), link)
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
