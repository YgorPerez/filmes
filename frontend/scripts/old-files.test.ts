// What the VPS deletes of the site's old files (#5526), on the fake VPS
// (`fake-vps.ts`): the assets at the end of a deploy, and the updates of old
// runtime versions of the app at the end of an update's publication.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vite-plus/test'
import { serveAppUpdate } from '../src/platform/app-updates.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { appUpdatePlan } from './deploy-plan.ts'
import { aVps, NO_BASH, SHA_1, SHA_2, SHA_3 } from './vps-test-kit.ts'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** Writes a file whose last change was `age` ago. */
function aged(file: string, age: number, text = 'x') {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  const then = new Date(Date.now() - age)
  utimesSync(file, then, then)
}

function aSite() {
  const vps = aVps()
  const assets = join(vps.paths.public, 'assets')
  return {
    vps,
    assets,
    file: (sha: string) => join(assets, `index-${sha}.js`),
  }
}

describe.skipIf(NO_BASH)('the old assets of the site', () => {
  it('go once older than 14 days, and not before', () => {
    const { vps, assets } = aSite()
    aged(join(assets, 'before-aaaaaaaa.js'), 14 * DAY - HOUR)
    aged(join(assets, 'after-aaaaaaaa.js'), 14 * DAY + HOUR)

    vps.publish(SHA_1)

    expect(readdirSync(assets).sort()).toEqual([
      'before-aaaaaaaa.js',
      `index-${SHA_1}.js`,
    ])
    expect(vps.log.join('\n')).toContain('Old site assets: 1 deleted.')
  })

  it('stay while their version is live or the one a rollback returns to, and 14 days from then', () => {
    const { vps, file } = aSite()
    vps.publish(SHA_1)
    vps.publish(SHA_2, undefined, { finished: false })
    // Both builds are old: no deploy for 40 days.
    aged(file(SHA_1), 40 * DAY)
    aged(file(SHA_2), 40 * DAY)
    vps.publish(SHA_3)

    // SHA_2 is what a rollback returns to; SHA_1 is no longer.
    expect(existsSync(file(SHA_1))).toBe(false)
    expect(existsSync(file(SHA_2))).toBe(true)
    expect(existsSync(file(SHA_3))).toBe(true)

    // Its days count from when it left, not from its build.
    vps.publish('ddddddd')
    expect(existsSync(file(SHA_2))).toBe(true)
  })
})

describe.skipIf(NO_BASH)('the old assets of a site it cannot read', () => {
  it.each(['the image', 'the pointer'])(
    'all stay when %s of the version before cannot be read',
    (what) => {
      const { vps, assets } = aSite()
      vps.publish(SHA_1)
      vps.publish(SHA_2, undefined, { finished: false })
      aged(join(assets, 'old-aaaaaaaa.js'), 40 * DAY)
      writeFileSync(
        join(vps.paths.folder, 'previous'),
        what === 'the image' ? 'fffffff\n' : '',
      )

      vps.publish(SHA_2)

      expect(existsSync(join(assets, 'old-aaaaaaaa.js'))).toBe(true)
      expect(vps.log.join('\n')).toContain('Old site assets: nothing deleted')
    },
  )
})

/** An APK as the server has it: a zip that says its runtime version. */
function apk(file: string, runtime?: string) {
  mkdirSync(dirname(file), { recursive: true })
  execFileSync('python3', [
    '-c',
    `import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w") as z:
    z.writestr("classes.dex", "x")
    if len(sys.argv) > 2: z.writestr("assets/fingerprint", sys.argv[2])`,
    file,
    ...(runtime ? [runtime] : []),
  ])
}

/** A VPS with two releases, a log and the updates of `runtimes`, each with
 * the age of its last one. */
function aServer(runtimes: Record<string, number>) {
  const vps = aVps()
  const { android, siteLogs, data } = vps.paths
  const updates = join(data, 'updates')
  for (const [runtime, age] of Object.entries(runtimes)) {
    aged(join(updates, runtime, 'an-id', 'update.json'), age, '{}')
    aged(join(updates, runtime, 'current'), age, 'an-id\n')
  }
  aged(join(updates, 'maps', 'finder-1107.js'), 40 * DAY)
  apk(join(android, '1106', 'Finder.apk'), 'stable')
  apk(join(android, '1107', 'Finder.apk'), 'newest')
  // From before the updates, still there to download.
  apk(join(android, 'cc445b94', 'Finder-beta10.apk'))
  symlinkSync('1106', join(android, 'estavel'))
  symlinkSync('1107', join(android, 'teste'))
  aged(join(siteLogs, 'access.log'), 0, '')
  return {
    vps,
    updates,
    android,
    siteLogs,
    /** Publishes an update of `now`: what is said, and what stays. */
    publish() {
      const dir = tempFolder('an-update')
      writeFileSync(join(dir, 'update.json'), '{}')
      const tar = join(tempFolder('a-tar'), 'update.tar')
      execFileSync('tar', ['-cf', tar, '-C', dir, '.'])
      let said = ''
      for (const step of appUpdatePlan({
        runtime: 'now',
        id: 'new-id',
        tar,
        paths: vps.paths,
      })) {
        said += vps.vps.run(step.script)
        if (step.send) vps.vps.send(step.send.file, step.send.to)
      }
      return { said, left: readdirSync(updates).sort() }
    },
  }
}
const REST = ['.incoming', '.lock', 'maps', 'now']
const line = (path: string) =>
  `192.0.2.7 [29/Dec/2026:10:00:00 +0000] "GET ${path} HTTP/2.0" 200 9 0.010 "finder.example"\n`

describe.skipIf(NO_BASH)('the updates of old runtime versions', () => {
  it('go once 14 days old, and the app hears there is no update', async () => {
    const server = aServer({
      before: 14 * DAY - HOUR,
      after: 14 * DAY + HOUR,
    })
    // What a cleaning that died left.
    aged(join(server.updates, '.older.old', 'an-id', 'update.json'), 0)

    const { said, left } = server.publish()

    expect(left).toEqual([...REST, 'before'].sort())
    expect(said).toContain('Old app updates: 1 runtime versions deleted.')
    expect(readdirSync(join(server.updates, 'maps'))).toEqual([
      'finder-1107.js',
    ])
    const response = await serveAppUpdate(
      new Request('https://finder.example/app/atualizacao', {
        headers: {
          'expo-protocol-version': '1',
          'expo-platform': 'android',
          'expo-runtime-version': 'after',
          'expo-current-update-id': 'an-id',
        },
      }),
      { folder: server.updates, key: 'k', origin: 'https://finder.example' },
    )
    expect(response.status).toBe(204)
  })
})

describe.skipIf(NO_BASH)('the updates of an old runtime version in use', () => {
  it('stay while an APK here has it, a rollback waits or someone downloaded from it', () => {
    const old = 40 * DAY
    const server = aServer({
      stable: old,
      newest: old,
      back: old,
      asked: old,
      yesterday: old,
      longago: old,
      unused: old,
    })
    writeFileSync(join(server.updates, 'back', 'rollback'), '')
    const log = join(server.siteLogs, 'access.log')
    const file = (runtime: string) =>
      line(`/app/atualizacao/arquivos/${runtime}/an-id/assets/9f8e`)
    writeFileSync(log, line('/filme/unused') + file('asked'))
    writeFileSync(`${log}.2.gz`, gzipSync(file('yesterday')))
    writeFileSync(`${log}.20.gz`, gzipSync(file('longago')))
    const then = new Date(Date.now() - 20 * DAY)
    utimesSync(`${log}.20.gz`, then, then)

    const { said, left } = server.publish()

    expect(left).toEqual(
      [...REST, 'stable', 'newest', 'back', 'asked', 'yesterday'].sort(),
    )
    // The log of the workflow is public.
    expect(said).not.toContain('192.0.2.7')
  })
})

describe.skipIf(NO_BASH)('the updates on a server it cannot read', () => {
  it.each<[string, (server: ReturnType<typeof aServer>) => void]>([
    ['a channel is missing', (s) => rmSync(join(s.android, 'estavel'))],
    [
      'a channel points to no release',
      (s) => rmSync(join(s.android, '1106'), { recursive: true }),
    ],
    [
      'an APK is cut',
      (s) => writeFileSync(join(s.android, '1106', 'Finder.apk'), 'half'),
    ],
    [
      'a release does not say its runtime version',
      (s) => apk(join(s.android, '1106', 'Finder.apk')),
    ],
    [
      'the access log is missing',
      (s) => rmSync(join(s.siteLogs, 'access.log')),
    ],
    [
      'an old log is broken',
      (s) => writeFileSync(join(s.siteLogs, 'access.log.2.gz'), 'not gzip'),
    ],
  ])('all stay when %s, and the update still goes live', (_, breaks) => {
    const server = aServer({ unused: 40 * DAY })
    breaks(server)

    const { said, left } = server.publish()

    expect(left).toEqual([...REST, 'unused'].sort())
    expect(said).toContain('Old app updates: nothing deleted')
    expect(readFileSync(join(server.updates, 'now', 'current'), 'utf8')).toBe(
      'new-id\n',
    )
  })
})
