import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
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
import { castPath } from './cast-address.ts'
import { readHandoff } from './handoff.ts'
import {
  APP_PACKAGE,
  HOUSEHOLD_LINK_PATH,
  LINK_HOST,
  SIGN_IN_RETURN,
  TV_CALL_PATH,
} from './app-links.ts'
import { readInvitation } from './invitation.ts'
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
  assert.ok(opened('finder://controle?codigo=ABCDEFGH'))
  assert.ok(!opened('finder://outro/abc'))
  assert.equal(readHandoff('finder://outro/abc'), null)
})

await test('a finder:// link to a site page opens the app on its route (#2755)', () => {
  for (const link of [
    'finder://filme/tt9000102',
    'finder://serie/tt9000301',
    'finder://nome/Q42',
    'finder://estudio/Q1',
    'finder://pais/Q17',
    'finder://idioma/Q5287',
    'finder://explorar',
    'finder://buscar',
    'finder://sessoes',
    'finder://sessoes/abc',
    'finder://voce',
    'finder://amigos',
    'finder://downloads',
    'finder://para-ver',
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

await test('the lab app takes no update, with the certificate too (#5892)', () => {
  process.env.EXPO_PUBLIC_FINDER_LAB = '1'
  try {
    assert.deepEqual(updatesFor(true), { enabled: false })
  } finally {
    delete process.env.EXPO_PUBLIC_FINDER_LAB
  }
})

const run = promisify(execFile)
const MODULE = 'modules/finder-device/android'

/** Runs `work` in `packages/finder` of a clean checkout of what is here: the
 * files git knows, in a repository of its own, with the packages installed. */
async function inCheckout<T>(work: (app: string) => Promise<T>) {
  const root = mkdtempSync(join(tmpdir(), 'finder-runtime-'))
  try {
    const repository = join(process.cwd(), '../..')
    const { stdout } = await run(
      'git',
      [
        'ls-files',
        '-z',
        '-co',
        '--exclude-standard',
        '--',
        'packages/finder',
        'frontend/public/brand',
        'frontend/public/flags',
        'frontend/scripts/finder-assets.ts',
        'frontend/src/fonts',
        'frontend/src/ui/ds/icons.tsx',
      ],
      { cwd: repository },
    )
    for (const path of stdout.split('\0').filter(Boolean))
      if (existsSync(join(repository, path)))
        cpSync(join(repository, path), join(root, path))
    await run('git', ['init', '-q'], { cwd: root })
    const app = join(root, 'packages/finder')
    symlinkSync(join(process.cwd(), 'node_modules'), join(app, 'node_modules'))
    return await work(app)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** The runtime version `app-update.yml` exports an update for. */
async function exported(app: string) {
  const { stdout } = await run(
    'node_modules/.bin/expo-updates',
    ['runtimeversion:resolve', '--platform', 'android'],
    { cwd: app, maxBuffer: 64 * 1024 * 1024 },
  )
  return JSON.parse(stdout) as {
    runtimeVersion: string
    fingerprintSources: { filePath?: string }[]
  }
}

/** The runtime version Gradle writes into the APK, by the script
 * expo-updates' Gradle plugin runs. */
async function built(app: string) {
  const assets = join(app, '.expo/apk')
  mkdirSync(assets, { recursive: true })
  await run(
    process.execPath,
    [
      'node_modules/expo-updates/utils/build/createUpdatesResources.js',
      'android',
      app,
      assets,
      'only-fingerprint',
    ],
    { cwd: app, maxBuffer: 64 * 1024 * 1024 },
  )
  return readFileSync(join(assets, 'fingerprint'), 'utf8')
}

const changed = (change: (app: string) => void) =>
  inCheckout(async (app) => {
    change(app)
    return (await exported(app)).runtimeVersion
  })

const append = (path: string, text: string) => (app: string) =>
  appendFileSync(join(app, path), text)

const replace = (path: string, from: string, to: string) => (app: string) => {
  const text = readFileSync(join(app, path), 'utf8')
  assert.ok(text.includes(from), `${path} has ${from}`)
  writeFileSync(join(app, path), text.replace(from, to))
}

const ICONS = '../../frontend/src/ui/ds/icons.tsx'

await test('the APK and the update of one commit have one runtime version, before and after a prebuild (#2867)', async () => {
  const [clean, { manifest, ...prebuilt }] = await Promise.all([
    inCheckout(exported),
    inCheckout(async (app) => {
      await run(
        'node_modules/.bin/expo',
        ['prebuild', '--clean', '--platform', 'android', '--no-install'],
        { cwd: app, env: { ...process.env, EXPO_NO_GIT_STATUS: '1', CI: '1' } },
      )
      assert.ok(existsSync(join(app, 'android/app/build.gradle')))
      return {
        manifest: readFileSync(
          join(app, 'android/app/src/main/AndroidManifest.xml'),
          'utf8',
        ),
        apk: await built(app),
        update: (await exported(app)).runtimeVersion,
      }
    }),
  ])
  assert.match(clean.runtimeVersion, /^[0-9a-f]{40}$/)
  // The font, the display's size and the theme re-lay the page out; a new
  // activity would throw away what she had open (#2885).
  const kept = /android:configChanges="([^"]*)"/.exec(manifest)?.[1].split('|')
  for (const change of ['fontScale', 'density', 'uiMode', 'orientation'])
    assert.ok(kept?.includes(change), change)
  assert.deepEqual(prebuilt, {
    apk: clean.runtimeVersion,
    update: clean.runtimeVersion,
  })
  const hashed = clean.fingerprintSources.map((source) => source.filePath)
  for (const path of [
    MODULE,
    'plugins',
    'certs',
    'download-options.json',
    'language-flags.json',
    'seals.json',
    'player-timing.json',
    'search-reasons.json',
    'player-drawable.ts',
    '../../frontend/src/fonts/archivo-latin-500.ttf',
    '../../frontend/scripts/finder-assets.ts',
    '../../frontend/public/brand/finder.svg',
    '../../frontend/public/flags',
  ])
    assert.ok(hashed.includes(path), path)
})

await test('only what the APK compiles or carries moves the runtime version (#2867)', async () => {
  const [before, same, ...moved] = await Promise.all([
    changed(() => {}),
    changed((app) => {
      replace('package.json', '"test": "', '"test": "true && ')(app)
      append(`${MODULE}/src/test/java/UpdateTest.kt`, '// more\n')(app)
      append(
        `${MODULE}/src/test/java/AnotherTest.kt`,
        'class AnotherTest\n',
      )(app)
      append('another.test.ts', '\n')(app)
      append('.gitignore', '/more/\n')(app)
      // An icon only the site draws.
      replace(ICONS, 'M12 5.5v13M5.5 12h13', 'M12 5v14M5 12h14')(app)
    }),
    changed(
      append(
        `${MODULE}/src/main/java/cloud/temestudo/finder/Updates.kt`,
        '// more\n',
      ),
    ),
    changed(append('plugins/finder-app.gradle', '// more\n')),
    changed((app) => {
      mkdirSync(join(app, MODULE, 'engine/more'), { recursive: true })
      append(`${MODULE}/engine/more/another.patch`, '+more\n')(app)
    }),
    // Hoje's icon, which the APK carries as a PNG.
    changed(replace(ICONS, 'M14.5 6.5v2', 'M14.5 6v2')),
    // The star of a Nota, a single path (#2939).
    changed(replace(ICONS, 'M12 4.5l2.3 4.7', 'M12 4l2.3 5.2')),
  ])
  assert.equal(same, before)
  assert.equal(new Set([before, ...moved]).size, 1 + moved.length)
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

await test("a link to the site's film, série, name, studio, country, language, Sessão and Explorar opens the app (#2756)", () => {
  for (const path of [
    '/filme/tt9000102',
    '/serie/tt9000301',
    '/nome/Q42',
    '/estudio/Q1',
    '/pais/Q17',
    '/idioma/Q5287',
    '/explorar',
    '/buscar',
    '/sessoes',
    '/sessoes/abc',
    '/voce',
    '/amigos',
    '/para-ver',
  ]) {
    const link = `https://finder.temestudo.cloud${path}`
    assert.ok(verified(link), link)
    assert.ok(linkPlace(link), link)
  }
})

await test('the browser hands the app her sign-in over a verified link, on that exact address (#3198)', () => {
  assert.ok(verified(`https://finder.temestudo.cloud${SIGN_IN_RETURN}`))
  assert.ok(!verified(`https://finder.temestudo.cloud${SIGN_IN_RETURN}/outro`))
})

await test('the QRs the app opens are verified links, and the ones the site confirms are not (#3038)', () => {
  const site = 'https://finder.temestudo.cloud'
  const session = '/participar?sessao=noite&chave=' + 'a'.repeat(43)
  assert.ok(verified(site + session))
  assert.equal(readInvitation(site + session, site), session)
  assert.ok(verified(site + '/controle?codigo=JKLMNPQR'))
  assert.deepEqual(linkPlace(site + '/controle?codigo=JKLMNPQR'), {
    page: 'control',
    code: 'JKLMNPQR',
  })
  for (const path of [
    '/tv?codigo=ABCDEFGH',
    '/casas/casa-moreira?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF#tvs',
    // The guest's steps on the site stay in the browser she is in.
    '/participar/votar?sessao=noite&chave=' + 'a'.repeat(43),
  ])
    assert.ok(!verified(site + path), path)
})

await test("the page that casts is not the app's, or Android could hand Chrome's page back to it (#4030)", () => {
  const link = `https://finder.temestudo.cloud${castPath({ film: 'tt9000101', position: 0 })}`
  assert.ok(!verified(link))
  assert.equal(linkPlace(link), null)
})

await test('the Link da Casa opens the app by its verified link and by the button of its page (#3206)', () => {
  const site = 'https://finder.temestudo.cloud'
  assert.ok(verified(`${site}${HOUSEHOLD_LINK_PATH}#${'a'.repeat(43)}`))
  assert.ok(!verified(`${site}${HOUSEHOLD_LINK_PATH}/outra`))
  assert.ok(opened(`finder:/${HOUSEHOLD_LINK_PATH}?chave=${'a'.repeat(43)}`))
})

await test("the site keeps the pages the app has no route for, and its old name's redirect", () => {
  for (const link of [
    'https://finder.temestudo.cloud/',
    'https://finder.temestudo.cloud/entrar',
    'https://finder.temestudo.cloud/oauth/authorize',
    'https://finder.temestudo.cloud/oauth/device',
    'https://finder.temestudo.cloud/downloads',
    'https://finder.temestudo.cloud/voce/contas',
    'https://finder.temestudo.cloud/explorar/x',
    'https://finder.temestudo.cloud/.well-known/assetlinks.json',
    'https://finder.temestudo.cloud/android/estavel/Finder.apk',
    'https://cinema.temestudo.cloud/filme/tt9000102',
  ])
    assert.ok(!verified(link), link)
})

await test('Expo registers the package that runs with the app (#2709)', async () => {
  const { stdout } = await run(
    'node_modules/.bin/expo-modules-autolinking',
    ['resolve', '-p', 'android', '--json'],
    { cwd: process.cwd(), maxBuffer: 2 ** 24 },
  )
  assert.match(
    stdout,
    /"packages":\["cloud\.temestudo\.finder\.FinderPackage"\]/,
  )
})

await test('a TV without a camera installs the app: no camera feature is required (#3038)', () => {
  const manifest = readFileSync(
    new URL(
      'modules/finder-device/android/src/main/AndroidManifest.xml',
      import.meta.url,
    ),
    'utf8',
  )
  assert.match(manifest, /uses-permission [^>]*"android\.permission\.CAMERA"/)
  // The permission alone implies the first and the last as required.
  for (const feature of ['camera', 'camera.any', 'camera.autofocus'])
    assert.ok(
      manifest.includes(
        `<uses-feature android:name="android.hardware.${feature}" android:required="false" />`,
      ),
      feature,
    )
})

// Android 17 closes the local network to an app that targets it, and one that
// targets less must not ask (#3145): the remote of the whole TV asks on her
// tap on Controlar a TV toda, once the target gets there.
// https://developer.android.com/privacy-and-security/local-network-permission
await test('the app asks for the local network only from the target SDK that closes it', () => {
  const versions = readFileSync(
    new URL(
      'node_modules/react-native/gradle/libs.versions.toml',
      import.meta.url,
    ),
    'utf8',
  )
  const target = Number(/^targetSdk = "(\d+)"/m.exec(versions)?.[1])
  const manifest = readFileSync(
    new URL(
      'modules/finder-device/android/src/main/AndroidManifest.xml',
      import.meta.url,
    ),
    'utf8',
  )
  assert.ok(target > 0)
  assert.equal(manifest.includes('ACCESS_LOCAL_NETWORK'), target >= 37)
})

// The link that opens Finder on a TV (#4924) goes to an activity of its own,
// in the module's manifest, and never to MainActivity.
await test('the link of Ver na TV is verified, and only its own activity takes it', () => {
  const src = 'modules/finder-device/android/src/main/'
  const read = (file: string) =>
    readFileSync(new URL(src + file, import.meta.url), 'utf8')
  const activity = /<activity [^>]*TvCallActivity[\s\S]*?<\/activity>/.exec(
    read('AndroidManifest.xml'),
  )?.[0]
  assert.ok(activity)
  assert.match(activity, /<intent-filter android:autoVerify="true">/)
  assert.ok(
    activity.includes(
      `android:scheme="https" android:host="${LINK_HOST}" android:path="${TV_CALL_PATH}"`,
    ),
  )
  const kotlin = read('java/cloud/temestudo/finder/TvCallActivity.kt')
  assert.ok(kotlin.includes(`CALL_PATH = "${TV_CALL_PATH}"`))
  assert.ok(kotlin.includes(`"https://${LINK_HOST}$CALL_PATH#$code"`))
  assert.ok(kotlin.includes(`OFFICIAL = "${APP_PACKAGE}"`))
  assert.ok(!JSON.stringify(config).includes(TV_CALL_PATH))
  // The app and the Motor do filmes follow these examples too.
  const { links } = JSON.parse(
    readFileSync(new URL('open-tv-golden.json', import.meta.url), 'utf8'),
  ) as { links: { app: string; code: string; link: string }[] }
  assert.deepEqual(
    links.filter(({ app }) => app === APP_PACKAGE).map(({ link }) => link),
    [`https://${LINK_HOST}${TV_CALL_PATH}#abcdefghijklmnopqrstuv`],
  )
})
