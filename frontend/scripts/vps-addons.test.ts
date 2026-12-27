// The add-ons the deploy runs beside the app (Comet, Prowlarr, our
// MediaFusion), against the same fake VPS as `vps.test.ts`; split from it
// to keep each file under its test time ceiling.
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { ADDONS } from './deploy-plan.ts'
import { addonSettingsFrom, mediafusionFrom } from './vps.ts'
import { ADDON_FIXTURE, aVps, NO_BASH, SHA_1, SHA_2 } from './vps-test-kit.ts'

describe.skipIf(NO_BASH)('the addon settings on the VPS (#2613)', () => {
  it('without them, the app asks no public addon, and Comet, Prowlarr and our MediaFusion are off, said in the log', () => {
    const vps = aVps()

    vps.publish(SHA_1, undefined, { mediafusion: STORES, addons: {} })

    const env = vps.envFile('filmes-app') ?? ''
    for (const name of [
      'FILMES_TORRENTIO_URL',
      'FILMES_BRAZUCA_URL',
      'FILMES_MEDIAFUSION_PUBLIC_URL',
      'FILMES_COMET_URL',
      'FILMES_MEDIAFUSION_URL',
    ])
      expect(env).not.toContain(name)
    for (const name of [
      'filmes-comet',
      'filmes-prowlarr',
      'filmes-mediafusion',
    ])
      expect(vps.containers()).not.toContain(name)
    const log = vps.log.join('\n')
    expect(log).toContain('Warning: Comet and Prowlarr are off')
    expect(log).toContain('Warning: MediaFusion is off')
    expect(vps.live().app).toMatchObject({ running: true })
  })

  it('the next deploy without them keeps the ones the VPS has, and they stay out of every command line and the log', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const lines = () => (vps.envFile('filmes-app') ?? '').split('\n').sort()
    const before = lines()

    vps.publish(SHA_2, undefined, { addons: {} })

    expect(lines()).toEqual(before)
    expect(vps.containers()).toContain('filmes-comet')
    const said = [...vps.calls(), ...vps.log].join('\n')
    for (const value of ['torrentio.test', 'SCRAPE_FIXTURE', 'SEARCH_FIXTURE'])
      expect(said).not.toContain(value)
  })

  it('FILMES_ADDONS reaches app.env as it is, out of every command line and the log, and the next deploy keeps it (#3601)', () => {
    const vps = aVps()
    const list = '[{"name":"Mico-Leão","url":"https://mico.test/$k%7Cb/"}]'
    vps.publish(SHA_1, undefined, { addons: { FILMES_ADDONS: list } })

    vps.publish(SHA_2, undefined, { addons: {} })

    expect(vps.envFile('filmes-app')).toContain(`FILMES_ADDONS=${list}\n`)
    expect([...vps.calls(), ...vps.log].join('\n')).not.toContain('mico.test')
  })

  it("the Cast receiver's id reaches app.env, the next deploy keeps it, and without it the app has none (#4029)", () => {
    const vps = aVps()
    vps.publish(SHA_1, undefined, { addons: {} })
    expect(vps.envFile('filmes-app')).not.toContain('FILMES_CAST_RECEIVER')

    vps.publish(SHA_2, undefined, {
      addons: { FILMES_CAST_RECEIVER: '0A1B2C3D' },
    })
    vps.publish(SHA_1, undefined, { addons: {} })

    expect(vps.envFile('filmes-app')).toContain(
      'FILMES_CAST_RECEIVER=0A1B2C3D\n',
    )
  })

  it('a deploy that turns the addons off stops Comet and Prowlarr', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.vps.run(`rm ${vps.paths.folder}/addons/comet.settings\n`)

    vps.publish(SHA_2, undefined, { addons: {} })

    expect(vps.containers()).not.toContain('filmes-comet')
    expect(vps.containers()).not.toContain('filmes-prowlarr')
    expect(vps.envFile('filmes-app')).not.toContain('FILMES_COMET_URL')
  })
})

describe('the addon settings from the environment', () => {
  it('each one set goes to the VPS; an empty one is left out', () => {
    const env = Object.fromEntries(
      Object.entries(ADDON_FIXTURE).map(([name, value]) => [
        name,
        value.replaceAll('\n', '\r\n'),
      ]),
    )

    expect(addonSettingsFrom(env)).toEqual({
      settings: ADDON_FIXTURE,
      warnings: [],
    })
    expect(addonSettingsFrom({ FILMES_TORRENTIO_URL: '' })).toEqual({
      settings: {},
      warnings: [],
    })
  })

  it('FILMES_ADDONS goes in one line, however the secret was written (#3601)', () => {
    expect(
      addonSettingsFrom({
        FILMES_ADDONS:
          '[\r\n  { "name": "one", "url": "https://one.test/" }\r\n]\n',
      }),
    ).toEqual({
      settings: { FILMES_ADDONS: '[{"name":"one","url":"https://one.test/"}]' },
      warnings: [],
    })
  })

  it.each([
    '[{"name":"one","url":"https://secret.example/"',
    '{"name":"one","url":"https://secret.example/"}',
    `[{"name":"one","url":"https://secret.example/'; echo"}]`,
    '[{"name":"one","url":"https://secret.example/\\n"}]',
  ])('a wrong FILMES_ADDONS is a warning without its value: %#', (list) => {
    expect(addonSettingsFrom({ FILMES_ADDONS: list })).toEqual({
      settings: {},
      warnings: [
        "FILMES_ADDONS is not a JSON array without ' or \\: the VPS keeps its own.",
      ],
    })
  })

  it('one of the wrong shape is a warning that names the variable and not its value', () => {
    const { settings, warnings } = addonSettingsFrom({
      FILMES_TORRENTIO_URL: 'https://secret.example/no-slash',
      FILMES_BRAZUCA_URL: "https://secret.example/'x/",
      FILMES_PROWLARR_INDEXERS: 'secret; rm -rf /',
      FILMES_COMET_SETTINGS: 'secret value',
      FILMES_CAST_RECEIVER: 'secret',
    })

    expect(settings).toEqual({})
    expect(warnings).toEqual([
      'FILMES_TORRENTIO_URL is not an http(s) address ending in /: the VPS keeps its own.',
      'FILMES_BRAZUCA_URL is not an http(s) address ending in /: the VPS keeps its own.',
      "FILMES_CAST_RECEIVER is not a Cast receiver's id: the VPS keeps its own.",
      'FILMES_PROWLARR_INDEXERS is not indexer names separated by spaces: the VPS keeps its own.',
      'FILMES_COMET_SETTINGS is not NAME=value lines: the VPS keeps its own.',
    ])
    expect(warnings.join('\n')).not.toContain('secret')
  })
})

describe.skipIf(NO_BASH)('Comet and Prowlarr on the VPS (#1933)', () => {
  it('run with memory and CPU caps, on networks of their own, with no port but Prowlarr on loopback', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const calls = vps.calls()
    const run = (name: string) =>
      calls.find((call) => call.startsWith(`docker run -d --name ${name} `))
    expect(run('filmes-comet')).toContain(
      '--memory 512m --memory-swap 768m --cpus 0.5',
    )
    expect(run('filmes-prowlarr')).toContain(
      '--memory 384m --memory-swap 512m --cpus 0.5',
    )
    for (const name of ['filmes-comet', 'filmes-prowlarr'])
      expect(run(name)).toContain('--cpu-shares 256')
    expect(run('filmes-comet')).not.toContain(' -p ')
    expect(run('filmes-prowlarr')).toContain('-p 127.0.0.1:3094:9696')
    expect(vps.networks('filmes-app')).toEqual(['filmes-addons'])
    expect(vps.networks('filmes-comet')).toEqual([
      'filmes-addons',
      'filmes-indexers',
    ])
    expect(vps.networks('filmes-prowlarr')).toEqual(['filmes-indexers'])
    expect(vps.envFile('filmes-app')).toContain(
      'FILMES_COMET_URL=http://filmes-comet:8000/\n',
    )
  })

  it('Prowlarr gets its indexers before Comet first starts, and the key stays out of every command line and the log', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const calls = vps.calls()
    const seed = calls.findIndex((call) =>
      call.startsWith('python - indexer-one indexer-two'),
    )
    const comet = calls.findIndex((call) =>
      call.startsWith('docker run -d --name filmes-comet '),
    )
    expect(seed).toBeGreaterThan(-1)
    expect(comet).toBeGreaterThan(seed)
    const addons = join(vps.paths.folder, 'addons')
    const key = vps.read(join(addons, 'prowlarr.key')) ?? ''
    expect(key).toMatch(/^[0-9a-f]{32}$/)
    for (const file of ['prowlarr.key', 'prowlarr.env', 'comet.env'])
      expect(statSync(join(addons, file)).mode & 0o077).toBe(0)
    expect(vps.envFile('filmes-comet')).toContain(`PROWLARR_API_KEY=${key}\n`)
    expect(vps.envFile('filmes-prowlarr')).toContain(
      `PROWLARR__AUTH__APIKEY=${key}\n`,
    )
    expect(calls.join('\n')).not.toContain(key)
    expect(vps.log.join('\n')).not.toContain(key)
  })
})

describe.skipIf(NO_BASH)('Comet and Prowlarr across deploys (#1933)', () => {
  it('the next deploy leaves them running, with the same key', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const key = vps.read(join(vps.paths.folder, 'addons', 'prowlarr.key'))
    vps.calls()

    vps.publish(SHA_2)

    const calls = vps.calls()
    expect(
      calls.filter(
        (call) =>
          /filmes-(comet|prowlarr)/.test(call) && /docker (run|rm)/.test(call),
      ),
    ).toEqual([])
    expect(vps.read(join(vps.paths.folder, 'addons', 'prowlarr.key'))).toBe(key)
  })

  it('a registry that does not answer leaves the new app live, and says the addons did not change', () => {
    const vps = aVps()
    vps.breakWith('addon-registries-down')

    expect(() => vps.publish(SHA_1)).toThrow(
      `Could not pull ${ADDONS.comet.image}; the app is live without the change to its addons.`,
    )
    expect(vps.live().app).toMatchObject({
      image: `filmes-app:sha-${SHA_1}`,
      running: true,
    })
    expect(vps.containers()).not.toContain('filmes-comet')
  })
})

/** A made-up URL with a user and a password, on a host that cannot exist
 * (`.invalid`). Built from parts, so no credential URL sits in the source
 * for a secret scanner to flag. */
const madeUp = (scheme: string, user: string, host: string) =>
  `${scheme}://${[user, 'not-a-secret'].join(':')}@${host}.invalid`
const STORES = {
  postgres: `${madeUp('postgresql', 'postgres', 'pooler')}:5432/postgres`,
  redis: `${madeUp('rediss', 'default', 'cat')}:6379`,
}

describe.skipIf(NO_BASH)('our MediaFusion on the VPS (#1934)', () => {
  it('without its databases, the deploy says it is off and the app asks the public one', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    expect(vps.log.join('\n')).toContain('Warning: MediaFusion is off')
    expect(vps.containers()).not.toContain('filmes-mediafusion')
    expect(vps.envFile('filmes-app')).not.toContain('FILMES_MEDIAFUSION_URL')
    expect(vps.live().app).toMatchObject({ running: true })
  })

  it("runs capped, only on the app's network, with its URLs and key in files only root reads and nowhere else", () => {
    const vps = aVps()

    vps.publish(SHA_1, undefined, { mediafusion: STORES })

    const calls = vps.calls()
    const run = calls.find((call) =>
      call.startsWith('docker run -d --name filmes-mediafusion '),
    )
    expect(run).toContain('--memory 256m --memory-swap 384m --cpus 0.5')
    expect(run).toContain('--cpu-shares 256')
    expect(run).toContain('--read-only')
    expect(run).not.toContain(' -p ')
    expect(vps.networks('filmes-mediafusion')).toEqual(['filmes-addons'])
    expect(vps.envFile('filmes-app')).toContain(
      'FILMES_MEDIAFUSION_URL=http://filmes-mediafusion:8000/\n',
    )
    const addons = join(vps.paths.folder, 'addons')
    const key = vps.read(join(addons, 'mediafusion.key')) ?? ''
    expect(key).toMatch(/^[0-9a-f]{32}$/)
    for (const file of [
      'mediafusion.key',
      'mediafusion.stores',
      'mediafusion.env',
    ])
      expect(statSync(join(addons, file)).mode & 0o077).toBe(0)
    const env = vps.envFile('filmes-mediafusion') ?? ''
    expect(env).toContain(`POSTGRES_URI=${STORES.postgres}\n`)
    expect(env).toContain(`REDIS_URL=${STORES.redis}\n`)
    expect(env).toContain(`SECRET_KEY=${key}\n`)
    expect(env).toContain('SEARCH_FIXTURE=false\nOTHER_FIXTURE=true\n')
    for (const secret of [key, STORES.postgres, STORES.redis, 'not-a-'])
      for (const text of [calls.join('\n'), vps.log.join('\n')])
        expect(text).not.toContain(secret)
    expect(vps.log).toContain(
      'MediaFusion started.\nMediaFusion answers the app at http://filmes-mediafusion:8000/.',
    )
  })

  it('the next deploy without the URLs keeps it running, with the same databases and key', () => {
    const vps = aVps()
    vps.publish(SHA_1, undefined, { mediafusion: STORES })
    const addons = join(vps.paths.folder, 'addons')
    const key = vps.read(join(addons, 'mediafusion.key'))
    vps.calls()

    vps.publish(SHA_2)

    expect(
      vps
        .calls()
        .filter((call) => /docker (run|rm) .*filmes-mediafusion/.test(call)),
    ).toEqual([])
    expect(vps.read(join(addons, 'mediafusion.key'))).toBe(key)
    expect(vps.envFile('filmes-app')).toContain(
      'FILMES_MEDIAFUSION_URL=http://filmes-mediafusion:8000/\n',
    )
  })

  it('new URLs replace the container, and the key stays', () => {
    const vps = aVps()
    vps.publish(SHA_1, undefined, { mediafusion: STORES })
    const key = vps.read(join(vps.paths.folder, 'addons', 'mediafusion.key'))
    const redis = `${madeUp('rediss', 'default', 'dog')}:6379`

    vps.publish(SHA_2, undefined, { mediafusion: { ...STORES, redis } })

    const env = vps.envFile('filmes-mediafusion') ?? ''
    expect(env).toContain(`REDIS_URL=${redis}\n`)
    expect(env).toContain(`SECRET_KEY=${key}\n`)
  })

  it('a MediaFusion that does not answer, or an image that does not come, leaves the deploy green and warns', () => {
    const vps = aVps()
    vps.breakWith('mediafusion-does-not-answer')

    vps.publish(SHA_1, undefined, { mediafusion: STORES })

    expect(vps.live().app).toMatchObject({
      image: `filmes-app:sha-${SHA_1}`,
      running: true,
    })
    expect(vps.containers()).toContain('filmes-comet')
    expect(vps.log.join('\n')).toContain(
      'Warning: MediaFusion did not start or does not answer',
    )
  })
})

describe("MediaFusion's databases from the environment", () => {
  it('both URLs are the databases; neither leaves the VPS as it is', () => {
    expect(
      mediafusionFrom({
        FILMES_MEDIAFUSION_POSTGRES_URL: STORES.postgres,
        FILMES_MEDIAFUSION_REDIS_URL: STORES.redis,
      }),
    ).toEqual({ stores: STORES })
    expect(mediafusionFrom({})).toEqual({})
    expect(
      mediafusionFrom({
        FILMES_MEDIAFUSION_POSTGRES_URL: '',
        FILMES_MEDIAFUSION_REDIS_URL: '',
      }),
    ).toEqual({})
  })

  it('one without the other, or one of the wrong kind, is a warning that names the variable and not its value', () => {
    const results = [
      mediafusionFrom({ FILMES_MEDIAFUSION_POSTGRES_URL: STORES.postgres }),
      mediafusionFrom({ FILMES_MEDIAFUSION_REDIS_URL: STORES.redis }),
      mediafusionFrom({
        FILMES_MEDIAFUSION_POSTGRES_URL: STORES.redis,
        FILMES_MEDIAFUSION_REDIS_URL: STORES.redis,
      }),
      mediafusionFrom({
        FILMES_MEDIAFUSION_POSTGRES_URL: STORES.postgres,
        FILMES_MEDIAFUSION_REDIS_URL: `${STORES.redis}\nX=1`,
      }),
    ]

    expect(results.map((r) => r.warning)).toEqual([
      "FILMES_MEDIAFUSION_REDIS_URL is missing: MediaFusion's databases on the VPS stay as they are.",
      "FILMES_MEDIAFUSION_POSTGRES_URL is missing: MediaFusion's databases on the VPS stay as they are.",
      "FILMES_MEDIAFUSION_POSTGRES_URL is not a postgresql:// URL: MediaFusion's databases on the VPS stay as they are.",
      "FILMES_MEDIAFUSION_REDIS_URL is not a redis:// or rediss:// URL: MediaFusion's databases on the VPS stay as they are.",
    ])
    for (const r of results) {
      expect(r.stores).toBeUndefined()
      expect(r.warning).not.toContain('not-a-')
    }
  })
})
