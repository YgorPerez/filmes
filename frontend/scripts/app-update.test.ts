// The app's updates from CI to the site (#2757): `prepare` turns `expo
// export`'s folder into an update, `publish` sends it to the fake VPS
// (`fake-vps.ts`), and the site serves it from there.
import { createHash, generateKeyPairSync } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { serveAppUpdate } from '../src/platform/app-updates.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { sourceMaps } from '../server/source-maps.ts'
import { closeExportMap, publishApkMap } from './app-map.ts'
import { prepareUpdate, publishUpdate } from './app-update.ts'
import { publicKeyOf } from './map-box.ts'
import { aVps, NO_BASH, SHA_1 } from './vps-test-kit.ts'

const RUNTIME = 'f1e2d3c4b5a6'
const NOW = new Date('2026-12-22T10:00:00.000Z')

/** What `expo export --platform android` leaves: the bundle, named by its JS,
 * one asset and `metadata.json`. `bytecode` is what Hermes made of the JS,
 * which differs at each export. */
function anExport(bundle = 'bundle()', bytecode = bundle) {
  const dir = tempFolder('app-export')
  const md5 = createHash('md5').update(bundle).digest('hex')
  const js = `_expo/static/js/android/entry-${md5}.hbc`
  mkdirSync(join(dir, '_expo/static/js/android'), { recursive: true })
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, js), bytecode)
  writeFileSync(join(dir, 'assets/9f8e'), 'png')
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({
      version: 0,
      bundler: 'metro',
      fileMetadata: {
        android: { bundle: js, assets: [{ path: 'assets/9f8e', ext: 'png' }] },
      },
    }),
  )
  return dir
}

// A key made for this test only.
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

describe('an update prepared from the export', () => {
  it('lists the bundle and each asset by their hashes', () => {
    const dir = anExport()

    const update = prepareUpdate(dir, RUNTIME, NOW)

    expect(JSON.parse(readFileSync(join(dir, 'update.json'), 'utf8'))).toEqual(
      update,
    )
    expect(update).toMatchObject({
      createdAt: '2026-12-22T10:00:00.000Z',
      runtimeVersion: RUNTIME,
      launchAsset: {
        path: '_expo/static/js/android/entry-289bff695fdfb5d477bec5f7f4ceb88c.hbc',
        // sha256("bundle()") in base64url, md5("bundle()") in hex.
        hash: 'V4xSH8Jc7BJkZ1GQNspE8goyGyZ7nDxSdPqEJ5qcq4U',
        key: '289bff695fdfb5d477bec5f7f4ceb88c',
        contentType: 'application/javascript',
        fileExtension: '.bundle',
      },
      assets: [
        {
          path: 'assets/9f8e',
          contentType: 'image/png',
          fileExtension: '.png',
        },
      ],
    })
    expect(update.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
  })

  it('keeps its content while the JS is the same, under a new id each time', () => {
    const first = prepareUpdate(anExport(), RUNTIME, NOW)
    const again = prepareUpdate(
      anExport('bundle()', 'other bytecode'),
      RUNTIME,
      new Date(),
    )
    const changed = prepareUpdate(anExport('bundle(2)'), RUNTIME, NOW)

    expect(again.content).toBe(first.content)
    expect(again.id).not.toBe(first.id)
    expect(changed.content).not.toBe(first.content)
  })
})

const ask = (current = 'embedded') =>
  new Request('https://finder.example/app/atualizacao', {
    headers: {
      'expo-protocol-version': '1',
      'expo-platform': 'android',
      'expo-runtime-version': RUNTIME,
      'expo-current-update-id': current,
      'expo-embedded-update-id': 'embedded',
    },
  })

/** A VPS whose deploy installed the key from the secret. */
function aVpsWithKey() {
  const vps = aVps()
  vps.publish(SHA_1, undefined, { updates: privateKey })
  return vps
}

describe('an export that a compromised build left', () => {
  it('cannot have a file of the machine, or of the site’s folder, served as its own', () => {
    const outside = join(tempFolder('outside'), 'users.sqlite')
    writeFileSync(outside, 'private')
    const linked = anExport()
    symlinkSync(outside, join(linked, 'assets/more'))
    expect(() => prepareUpdate(linked, RUNTIME, NOW)).toThrow(/plain file/)

    const above = anExport()
    const metadata = join(above, 'metadata.json')
    writeFileSync(
      metadata,
      readFileSync(metadata, 'utf8').replace(
        'assets/9f8e',
        relative(above, outside),
      ),
    )
    expect(() => prepareUpdate(above, RUNTIME, NOW)).toThrow(/has no file/)
  })
})

describe.skipIf(NO_BASH)('the update key on the VPS', () => {
  it('the deploy installs the key for the container only and names it in app.env', () => {
    const vps = aVpsWithKey()
    const { data, folder } = vps.paths

    expect(vps.read(join(data, 'updates.key'))).toBe(privateKey)
    expect(statSync(join(data, 'updates.key')).mode & 0o777).toBe(0o600)
    expect(vps.read(join(folder, 'app.env'))).toContain(
      'FILMES_UPDATES=/data/updates\nFILMES_UPDATES_KEY=/data/updates.key\n',
    )
  })
})

describe.skipIf(NO_BASH)('an update sent to the VPS', () => {
  it('is what the site offers the app at once', async () => {
    const vps = aVpsWithKey()
    const dir = anExport()
    const { id } = prepareUpdate(dir, RUNTIME, NOW)

    publishUpdate({ dir, vps: vps.vps, paths: vps.paths, say: () => {} })

    const response = await serveAppUpdate(ask(), {
      folder: join(vps.paths.data, 'updates'),
      key: privateKey,
      origin: 'https://finder.example',
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain(`"id":"${id}"`)
  })

  it('is sent only when the JS changed, and keeps the one before for a rollback', () => {
    const vps = aVpsWithKey()
    const updates = join(vps.paths.data, 'updates', RUNTIME)
    const publish = (bundle: string) => {
      const dir = anExport(bundle)
      const { id } = prepareUpdate(dir, RUNTIME, NOW)
      const log: string[] = []
      publishUpdate({
        dir,
        vps: vps.vps,
        paths: vps.paths,
        say: (l) => log.push(l),
      })
      return { id, log }
    }

    const first = publish('bundle(1)')
    vps.calls()
    const same = publish('bundle(1)')
    expect(vps.calls().filter((c) => c.startsWith('send'))).toEqual([])
    expect(same.log.join('\n')).toContain('already live')
    publish('bundle(2)')
    const third = publish('bundle(3)')

    expect(vps.read(join(updates, 'current'))).toBe(`${third.id}\n`)
    expect(vps.read(join(updates, first.id, 'update.json'))).toBeNull()
  })

  it('reaches the phones on a bad update when the JS before it comes back', async () => {
    const vps = aVpsWithKey()
    /** The manifest an app running `current` receives. */
    const offered = async (current?: string) => {
      const response = await serveAppUpdate(ask(current), {
        folder: join(vps.paths.data, 'updates'),
        key: privateKey,
        origin: 'https://finder.example',
      })
      const json = /^\{.*\}$/m.exec(await response.text())?.[0] ?? '{}'
      return JSON.parse(json) as {
        id: string
        createdAt: string
        launchAsset: { hash: string }
      }
    }
    const publish = async (
      bundle: string,
      minute: number,
      current?: string,
    ) => {
      const dir = anExport(bundle)
      prepareUpdate(dir, RUNTIME, new Date(NOW.getTime() + minute * 60_000))
      publishUpdate({ dir, vps: vps.vps, paths: vps.paths, say: () => {} })
      return offered(current)
    }

    const good = await publish('good()', 0)
    const bad = await publish('bad()', 1, good.id)
    const reverted = await publish('good()', 2, bad.id)

    expect(reverted.launchAsset.hash).toBe(good.launchAsset.hash)
    // expo-updates takes it only when it is newer than the one running
    // (LoaderSelectionPolicyFilterAware), and an id it has keeps its old date.
    expect([good.id, bad.id]).not.toContain(reverted.id)
    expect(Date.parse(reverted.createdAt)).toBeGreaterThan(
      Date.parse(bad.createdAt),
    )
  })

  it('takes the sealed map of its JS, and an APK its own, where the server finds our line', () => {
    const vps = aVpsWithKey()
    const secret = 'a key of the test'
    /** Byte 1 of the bundle is the first line of `isCancelled`'s file. */
    const map = JSON.stringify({
      version: 3,
      sources: ['/packages/finder/error-facts.ts'],
      sourcesContent: ['what we wrote'],
      names: [],
      mappings: 'AAAA',
      x_hermes_function_offsets: {},
    })
    const dir = anExport()
    const js = readdirSync(join(dir, '_expo/static/js/android'))[0]!
    const open = join(dir, '_expo/static/js/android', `${js}.map`)
    writeFileSync(open, map)
    // The job that exports has only the public key.
    closeExportMap(dir, publicKeyOf(secret))
    expect(readFileSync(open, 'latin1')).not.toContain('error-facts')
    const { id } = prepareUpdate(dir, RUNTIME, NOW, secret)
    expect(existsSync(open)).toBe(false)
    const said = { vps: vps.vps, paths: vps.paths, say: () => {} }
    publishUpdate({ dir, ...said })
    const apk = join(tempFolder('apk-map'), 'index.android.bundle.map')
    writeFileSync(apk, map)
    publishApkMap({ map: apk, code: 1107, secret, ...said })

    const maps = join(vps.paths.data, 'updates/maps')
    expect(readdirSync(maps).toSorted()).toEqual(
      [`finder-${id}.js`, 'finder-1107.js'].toSorted(),
    )
    expect(readFileSync(join(maps, 'finder-1107.js'), 'latin1')).not.toMatch(
      /what we wrote|error-facts/,
    )
    const ours = { file: 'packages/finder/error-facts.ts', line: 1 }
    expect(
      sourceMaps(
        [maps],
        secret,
      )([`finder-${id}.js:1:1`, 'finder-1107.js:1:1', 'finder-9.js:1:1']),
    ).toEqual([ours, ours, { file: 'finder-9.js', line: 1, column: 1 }])
  })

  it('needs the folder the key brought', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const dir = anExport()
    prepareUpdate(dir, RUNTIME, NOW)

    expect(() =>
      publishUpdate({ dir, vps: vps.vps, paths: vps.paths, say: () => {} }),
    ).toThrow(/FILMES_UPDATES_KEY/)
  })
})
