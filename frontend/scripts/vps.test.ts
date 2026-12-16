// The deploy against a fake VPS (`fake-vps.ts`): the same plan that goes
// over SSH, run in a bash, with no real Docker or Nginx. The fake VPS already
// serves temestudo, as the real one does.
import { statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { NEIGHBOUR_CONTAINERS } from './fake-vps.ts'
import { ADDONS, type StoreStep } from './deploy-plan.ts'
import { dataRepoFrom, mediafusionFrom, targetFrom } from './vps.ts'
import {
  aDataRemote,
  aVps,
  commitElsewhere,
  git,
  KEY,
  NO_BASH,
  proxyTo,
  SHA_1,
  SHA_2,
  SHA_3,
} from './vps-test-kit.ts'

describe.skipIf(NO_BASH)('the deploy on the VPS', () => {
  it('the first deploy starts the app on the first port, with the volume, and installs the vhost', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    expect(vps.live()).toEqual({
      include: proxyTo(3091),
      app: {
        image: `filmes-app:sha-${SHA_1}`,
        port: '3091',
        volume: `${vps.paths.data}:/data`,
        running: true,
      },
    })
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_1}\n`)
    const { sitesEnabled, folder, data } = vps.paths
    expect(vps.read(join(sitesEnabled, 'filmes.conf'))).not.toBeNull()
    expect(vps.read(join(folder, 'live'))).toBe(`${SHA_1}\n`)
    expect(vps.read(join(folder, 'previous'))).toBeNull()
    expect(vps.calls()).toContain(`chown 1000:1000 ${data} ${data}/db`)
    expect(
      vps.read(join(vps.paths.public, 'assets', `index-${SHA_1}.js`)),
    ).toBe(`// asset ${SHA_1}\n`)
  })

  it("leaves temestudo's containers, images, vhost and the default site alone", () => {
    const vps = aVps()

    vps.publish(SHA_1)
    vps.publish(SHA_2)
    vps.publish(SHA_3)
    vps.rollback()

    expect(vps.neighbour()).toEqual(vps.neighbourBefore)
    for (const [name, image, port] of NEIGHBOUR_CONTAINERS) {
      expect(vps.container(name)).toEqual({
        image,
        port,
        volume: '',
        running: true,
      })
      expect(vps.images()).toContain(image)
    }
    expect(vps.containers().sort()).toEqual([
      'filmes-app',
      'filmes-comet',
      'filmes-prowlarr',
      'saude-app',
      'temestudo-app',
      'temestudo-stats',
    ])
  })
})

describe.skipIf(NO_BASH)('the app on the 1 vCPU, 3.9 GB VPS', () => {
  it('runs with a memory limit and a V8 heap under it', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const run = vps
      .calls()
      .find((call) => call.startsWith('docker run -d --name filmes-app-next'))
    expect(run).toContain('--memory 1536m --memory-swap 2560m')
    expect(vps.variables('filmes-app')).toContain(
      'NODE_OPTIONS=--max-old-space-size=1024',
    )
  })

  it('a VPS still on the include of before swaps to the other port, through its upstream', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    writeFileSync(vps.paths.include, 'proxy_pass http://127.0.0.1:3091;\n')

    vps.publish(SHA_2)

    expect(vps.live()).toMatchObject({
      include: proxyTo(3092),
      app: { image: `filmes-app:sha-${SHA_2}`, port: '3092', running: true },
    })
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
      call.startsWith('python - yts thepiratebay Knaben limetorrents'),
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
    expect(env).toContain('IS_SCRAP_FROM_TORRENTIO=false\n')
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

describe.skipIf(NO_BASH)('the next deploys on the VPS', () => {
  it('the log says how long each step took, and the total', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const times = vps.log.filter((l) => /took|Total/.test(l))
    expect(times.map((l) => l.replace(/[\d.]+ s/, 'N s'))).toEqual([
      'Upload took N s.',
      'Pull took N s.',
      'Volume took N s.',
      'Swap took N s.',
      'MediaFusion took N s.',
      'Addons took N s.',
      'Total: N s.',
    ])
  })

  it('the next deploy starts on the other port, reloads Nginx and stops the old one', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.calls()

    vps.publish(SHA_2)

    expect(vps.live()).toMatchObject({
      include: proxyTo(3092),
      app: { image: `filmes-app:sha-${SHA_2}`, port: '3092', running: true },
    })
    expect(vps.read(join(vps.paths.folder, 'previous'))).toBe(`${SHA_1}\n`)
    const calls = vps.calls()
    const reload = calls.indexOf('systemctl reload nginx')
    const stop = calls.indexOf('docker stop --timeout 30 filmes-app')
    expect(reload).toBeGreaterThan(-1)
    // The old one only stops after Nginx already passes to the new one.
    expect(stop).toBeGreaterThan(reload)
    // Both deploys' hashed assets stay on disk for in-flight clients and rollbacks.
    expect(
      vps.read(join(vps.paths.public, 'assets', `index-${SHA_1}.js`)),
    ).toBe(`// asset ${SHA_1}\n`)
    expect(
      vps.read(join(vps.paths.public, 'assets', `index-${SHA_2}.js`)),
    ).toBe(`// asset ${SHA_2}\n`)
  })

  it('the third deploy goes back to the first port and deletes the images before the previous one', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.publish(SHA_2)

    vps.publish(SHA_3)

    expect(vps.live().include).toBe(proxyTo(3091))
    expect(vps.images()).toEqual([
      ...NEIGHBOUR_CONTAINERS.map(([, image]) => image),
      ADDONS.comet.image,
      ADDONS.prowlarr.image,
      `filmes-app:sha-${SHA_2}`,
      `filmes-app:sha-${SHA_3}`,
    ])
  })
})

describe.skipIf(NO_BASH)('the image from the registry', () => {
  it('is pulled from the registry and kept under the local name only, with no container left behind', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    expect(vps.calls()).toContain(
      `docker pull -q ghcr.io/ygorperez/filmes-app:sha-${SHA_1}`,
    )
    expect(vps.images()).toEqual([
      ...NEIGHBOUR_CONTAINERS.map(([, image]) => image),
      `filmes-app:sha-${SHA_1}`,
      ADDONS.comet.image,
      ADDONS.prowlarr.image,
    ])
    expect(vps.containers().sort()).toEqual([
      'filmes-app',
      'filmes-comet',
      'filmes-prowlarr',
      'saude-app',
      'temestudo-app',
      'temestudo-stats',
    ])
  })

  it('an image the VPS cannot pull, like a private package, leaves what is live alone', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()

    expect(() => vps.publish(SHA_2, undefined, { pushed: false })).toThrow(
      'If the package is private, make it public: https://github.com/users/YgorPerez/packages/container/filmes-app/settings',
    )
    expect(vps.live()).toEqual(before)
    expect(
      vps.read(join(vps.paths.public, 'assets', `index-${SHA_2}.js`)),
    ).toBeNull()
  })

  it('a VPS that is not x86_64 stops before the pull', () => {
    const vps = aVps()
    vps.arch('aarch64')

    expect(() => vps.publish(SHA_1)).toThrow(
      'The image is built for linux/amd64, and the VPS is aarch64',
    )
    expect(vps.calls().some((call) => call.startsWith('docker pull'))).toBe(
      false,
    )
    expect(vps.live().app).toBeNull()
  })
})

describe.skipIf(NO_BASH)('rolling back on the VPS', () => {
  it('rolling back without a SHA swaps to the previous deploy, without touching the vhost', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.publish(SHA_2)

    vps.rollback()

    expect(vps.live()).toMatchObject({
      include: proxyTo(3091),
      app: { image: `filmes-app:sha-${SHA_1}`, port: '3091', running: true },
    })
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_2}\n`)
    expect(vps.read(join(vps.paths.folder, 'previous'))).toBe(`${SHA_2}\n`)
    expect(vps.log).toContain(`Rolling back to sha-${SHA_1}.`)
  })

  it('rolling back to a SHA the VPS did not keep leaves what is live alone', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()

    expect(() => vps.rollback('deadbee')).toThrow(
      'The VPS does not have the image filmes-app:sha-deadbee.',
    )
    expect(vps.live()).toEqual(before)
  })

  it('rolling back with no previous deploy asks for the SHA', () => {
    const vps = aVps()
    vps.publish(SHA_1)

    expect(() => vps.rollback()).toThrow('give the SHA')
  })

  it('a SHA that could break out of the script stops the deploy before the VPS', () => {
    const vps = aVps()

    expect(() => vps.publish('abc; rm -rf /')).toThrow('is not a SHA')
    expect(vps.calls()).toEqual([])
  })
})

describe.skipIf(NO_BASH)('a deploy on the VPS that fails', () => {
  it('a new container that does not answer goes, and the old one stays live', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()
    vps.calls()
    vps.breakWith('app-does-not-answer')

    expect(() => vps.publish(SHA_2)).toThrow(
      /The new app did not answer on \/ at port 3092.*the log of filmes-app-next/s,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.containers()).not.toContain('filmes-app-next')
    expect(vps.calls()).not.toContain('systemctl reload nginx')
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_1}\n`)
  })

  it('an nginx -t that refuses undoes the new configuration, and the old one stays live', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()
    vps.calls()
    vps.breakWith('nginx-refuses')

    expect(() => vps.publish(SHA_2)).toThrow(
      /unknown directive.*nginx -t refused the new configuration/s,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.containers()).not.toContain('filmes-app-next')
    expect(vps.calls()).not.toContain('systemctl reload nginx')
    for (const [name, target] of vps.paths.config)
      expect(vps.read(target)).toBe(`${name} ${SHA_1}\n`)
  })

  it('an nginx -t that refuses the first deploy leaves no filmes vhost at all', () => {
    const vps = aVps()
    vps.breakWith('nginx-refuses')

    expect(() => vps.publish(SHA_1)).toThrow(/nginx -t refused/)
    expect(vps.live()).toEqual({ include: null, app: null })
    for (const [, target] of vps.paths.config)
      expect(vps.read(target)).toBeNull()
    expect(vps.read(join(vps.paths.sitesEnabled, 'filmes.conf'))).toBeNull()
    expect(vps.neighbour()).toEqual(vps.neighbourBefore)
  })
})

describe.skipIf(NO_BASH)('the app address on the VPS (#1807)', () => {
  it('each deploy pins APP_ORIGIN to the Finder, replacing the old one', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.vps.run(
      "sed -i 's|^APP_ORIGIN=.*|APP_ORIGIN=https://cinema.temestudo.cloud|' app.env\necho GOOGLE_CLIENT_ID=x >> app.env\n",
    )

    vps.publish(SHA_2)

    const appEnv = vps.read(join(vps.paths.folder, 'app.env')) ?? ''
    expect(appEnv.match(/^APP_ORIGIN=.*$/gm)).toEqual([
      'APP_ORIGIN=https://finder.temestudo.cloud',
    ])
    expect(appEnv).toContain('GOOGLE_CLIENT_ID=x\n')
    expect(vps.envFile('filmes-app')).toContain(
      'APP_ORIGIN=https://finder.temestudo.cloud\n',
    )
  })
})

describe.skipIf(NO_BASH)('filmes-dados on the VPS', () => {
  it('writes the key for the container only, clones once and sets app.env', () => {
    const vps = aVps()
    const remote = aDataRemote()
    const { data, folder } = vps.paths

    vps.publish(SHA_1, { remote, key: KEY })

    expect(vps.read(join(data, 'filmes-dados.key'))).toBe(KEY)
    expect(statSync(join(data, 'filmes-dados.key')).mode & 0o777).toBe(0o600)
    expect(vps.read(join(data, 'filmes-dados', '.git', 'HEAD'))).not.toBeNull()
    expect(vps.read(join(folder, 'app.env'))).toBe(
      `APP_ORIGIN=https://finder.temestudo.cloud\nFILMES_USERS_DB=/data/users.sqlite\nFILMES_COMET_URL=http://filmes-comet:8000/\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\n`,
    )
    expect(vps.calls()).toContain(`chown -R 1000:1000 ${data}/filmes-dados`)
    expect(statSync(join(data, 'backups')).isDirectory()).toBe(true)
  })

  it('keeps the clone and the other lines of app.env on the next deploy', () => {
    const vps = aVps()
    const remote = aDataRemote()
    const { data, folder } = vps.paths
    vps.publish(SHA_1, { remote, key: KEY })
    vps.vps.run(
      `echo pending > ${data}/filmes-dados/unpushed.md\necho OTHER=1 >> app.env\n`,
    )

    vps.publish(SHA_2, { remote, key: KEY })
    vps.publish(SHA_3)

    expect(vps.read(join(data, 'filmes-dados', 'unpushed.md'))).toBe(
      'pending\n',
    )
    expect(vps.read(join(folder, 'app.env'))).toBe(
      `OTHER=1\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\nAPP_ORIGIN=https://finder.temestudo.cloud\nFILMES_USERS_DB=/data/users.sqlite\nFILMES_COMET_URL=http://filmes-comet:8000/\n`,
    )
  })

  it('refuses a remote or a key that would break the script, without showing it', () => {
    const vps = aVps()

    expect(() =>
      vps.publish(SHA_1, { remote: "x'; rm -rf /", key: KEY }),
    ).toThrow('FILMES_DATA_REMOTE is not a git URL.')
    expect(() =>
      vps.publish(SHA_1, {
        remote: 'git@github.com:o/r.git',
        key: 'x\nFILMES_DATA_KEY\n',
      }),
    ).toThrow('FILMES_DATA_DEPLOY_KEY is not a private key.')
  })
})

describe.skipIf(NO_BASH)('the cutover to users.sqlite (#483)', () => {
  /** A VPS live on the git store, with its clone of filmes-dados. */
  function onGit() {
    const vps = aVps()
    const remote = aDataRemote()
    vps.publish(SHA_1, { remote, key: KEY })
    vps.calls()
    vps.log.length = 0
    const clone = join(vps.paths.data, 'filmes-dados')
    const appEnv = () => vps.read(join(vps.paths.folder, 'app.env')) ?? ''
    return { ...vps, remote, clone, appEnv }
  }

  it('runs maintenance, pull, import, sqlite, nightly and open, and prints counts, not content', () => {
    const vps = onGit()
    const head = git(vps.clone, 'rev-parse', 'HEAD').trim()

    vps.store('maintenance')
    expect(vps.envFile('filmes-app')).toContain('FILMES_MAINTENANCE=1\n')
    expect(vps.live().include).toBe(proxyTo(3092))

    vps.store('pull')
    vps.store('import')
    const tree = git(vps.clone, 'rev-parse', 'HEAD^{tree}').trim()
    expect(vps.read(join(vps.paths.data, 'cutover-head'))).toBe(
      `${head} ${tree}\n`,
    )

    vps.store('sqlite')
    expect(vps.envFile('filmes-app')).toContain('FILMES_DATA_STORE=sqlite\n')
    expect(vps.envFile('filmes-app')).toContain('FILMES_MAINTENANCE=1\n')

    vps.store('nightly')
    vps.store('open')

    expect(vps.appEnv()).toContain('FILMES_DATA_STORE=sqlite\n')
    expect(vps.appEnv()).toContain('FILMES_USERS_DB=/data/users.sqlite\n')
    expect(vps.appEnv()).not.toContain('FILMES_MAINTENANCE')
    expect(vps.envFile('filmes-app')).not.toContain('FILMES_MAINTENANCE')
    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_1}`)
    expect(
      vps.throwaway().filter((image) => image !== ADDONS.comet.image),
    ).toEqual(Array(3).fill(`filmes-app:sha-${SHA_1}`))
    const short = head.slice(0, 7)
    expect(vps.log.filter((l) => /files|documents|diff/.test(l))).toEqual([
      `filmes-dados at ${short}, in step with its remote: 2 files (it was 0 commits behind).`,
      `Before: filmes-dados at ${short}, 2 files.\nAfter: users.sqlite has 2 documents, from ${short}.`,
      expect.stringMatching(
        new RegExp(
          `^Nightly: \\{"commit":"[0-9a-f]{40}"\\}\\nEmpty diff: the export is the tree imported from ${short}, 2 files\\.$`,
        ),
      ),
    ])
    // The nightly made a new root over the imported commit (#917).
    expect(git(vps.clone, 'rev-parse', 'HEAD').trim()).not.toBe(head)
    expect(git(vps.clone, 'rev-parse', 'HEAD^{tree}').trim()).toBe(tree)
    expect(
      vps
        .calls()
        .filter((c) => c.startsWith('node '))
        .map((c) => c.split(' ').slice(1, 3).join(' ')),
    ).toEqual([
      '/app/ops/data-store.mjs import',
      '/app/ops/data-store.mjs nightly',
    ])
  })

  it('the pull fast-forwards a clone behind its remote', () => {
    const vps = onGit()
    commitElsewhere(vps.remote)

    vps.store('pull')

    expect(vps.log.join('\n')).toContain('3 files (it was 1 commits behind)')
    expect(git(vps.clone, 'status', '--porcelain')).toBe('')
  })

  it('the pull waits for commits the remote lacks, and refuses changes outside a commit', () => {
    const vps = onGit()
    writeFileSync(join(vps.clone, 'people', 'dora.md'), 'dora\n')

    expect(() => vps.store('pull')).toThrow(
      'filmes-dados has changes outside a commit; nothing was imported.',
    )

    git(vps.clone, 'add', '--all')
    git(vps.clone, 'commit', '--quiet', '-m', 'dora')
    expect(() => vps.store('pull')).toThrow(
      'filmes-dados has 1 commits its remote lacks',
    )
  })

  it('an import that takes fewer documents than files stops, with no head kept for the nightly', () => {
    const vps = onGit()
    vps.breakWith('import-short')

    expect(() => vps.store('import')).toThrow(
      "users.sqlite took 1 documents of 2 files: run the rollback's export before anything else.",
    )
    expect(vps.read(join(vps.paths.data, 'cutover-head'))).toBeNull()
    expect(() => vps.store('nightly')).toThrow(
      'No import to compare with: run the import step first.',
    )
  })

  it('a second import is refused by the engine, and the step stops', () => {
    const vps = onGit()
    vps.store('import')

    expect(() => vps.store('import')).toThrow(
      'data:import refused: {"error":{"code":"invalid_usage","message":"users.sqlite já tem documentos"}}',
    )
  })

  it('a nightly export that differs from the import stops and says to roll back', () => {
    const vps = onGit()
    vps.store('import')
    vps.breakWith('nightly-differs')
    const imported = git(vps.clone, 'rev-parse', 'HEAD').trim().slice(0, 7)
    const tree = git(vps.clone, 'rev-parse', 'HEAD^{tree}').trim().slice(0, 7)

    expect(() => vps.store('nightly')).toThrow(
      new RegExp(
        `the nightly committed the tree [0-9a-f]{7} at [0-9a-f]{7,}, not the tree ${tree} imported from ${imported}\\. Roll back \\(maintenance, export, git\\)\\.`,
      ),
    )
  })

  it('the rollback exports users.sqlite into the clone as one commit, pushes it and goes back to git', () => {
    const vps = onGit()
    for (const step of ['maintenance', 'pull', 'import', 'sqlite'] as const)
      vps.store(step)
    vps.vps.run(`echo written-after-the-cutover > "$STATE/exported"\n`)

    vps.store('maintenance')
    vps.store('export')
    vps.store('git')

    expect(git(vps.clone, 'log', '-1', '--format=%an <%ae> %s')).toBe(
      'filmes <> store rollback: export of users.sqlite\n',
    )
    expect(git(vps.remote, 'rev-parse', 'master')).toBe(
      git(vps.clone, 'rev-parse', 'HEAD'),
    )
    expect(vps.appEnv()).toContain('FILMES_DATA_STORE=git\n')
    expect(vps.appEnv()).not.toContain('FILMES_MAINTENANCE')
    expect(vps.envFile('filmes-app')).toContain('FILMES_DATA_STORE=git\n')
    expect(vps.log.join('\n')).toContain('3 files, pushed.')
  })

  it('a step that is not one stops before the VPS', () => {
    const vps = onGit()

    expect(() => vps.store('everything' as StoreStep)).toThrow(
      '"everything" is not a step: maintenance, pull, import, sqlite, nightly, open, export, git.',
    )
    expect(vps.calls()).toEqual([])
  })

  it('with no app live, a step stops and app.env says nothing new', () => {
    const vps = aVps()

    expect(() => vps.store('pull')).toThrow('No app is live on the VPS')
    expect(vps.throwaway()).toEqual([])
  })
})

describe('filmes-dados from the environment', () => {
  it('both or neither, and the message names the variable only', () => {
    expect(dataRepoFrom({})).toBeUndefined()
    expect(
      dataRepoFrom({ FILMES_DATA_REMOTE: '', FILMES_DATA_DEPLOY_KEY: '' }),
    ).toBeUndefined()
    expect(dataRepoFrom({ FILMES_DATA_DEPLOY_KEY: KEY })).toBe(
      'FILMES_DATA_REMOTE is missing (FILMES_DATA_DEPLOY_KEY is set).',
    )
    expect(dataRepoFrom({ FILMES_DATA_REMOTE: 'r' })).toBe(
      'FILMES_DATA_DEPLOY_KEY is missing (FILMES_DATA_REMOTE is set).',
    )
    expect(
      dataRepoFrom({
        FILMES_DATA_REMOTE: 'git@github.com:o/r.git',
        FILMES_DATA_DEPLOY_KEY: KEY.replaceAll('\n', '\r\n'),
      }),
    ).toEqual({ remote: 'git@github.com:o/r.git', key: KEY })
  })
})

describe('the VPS from the environment', () => {
  it('defaults to root on port 22', () => {
    expect(targetFrom({ VPS_HOST: '203.0.113.7' })).toEqual({
      host: '203.0.113.7',
      user: 'root',
      port: '22',
      key: undefined,
    })
  })

  it('an empty user or port, as an unset GitHub secret arrives, also defaults', () => {
    expect(
      targetFrom({ VPS_HOST: '203.0.113.7', VPS_USER: '', VPS_PORT: '' }),
    ).toEqual({ host: '203.0.113.7', user: 'root', port: '22', key: undefined })
  })

  it('names the variable that is wrong, never its value', () => {
    expect(targetFrom({})).toBe('VPS_HOST is missing.')
    expect(targetFrom({ VPS_HOST: 'a b' })).toBe('VPS_HOST is not a host name.')
    expect(targetFrom({ VPS_HOST: 'h', VPS_USER: 'r;t' })).toBe(
      'VPS_USER is not a user name.',
    )
    expect(targetFrom({ VPS_HOST: 'h', VPS_PORT: '2x' })).toBe(
      'VPS_PORT is not a port.',
    )
  })
})
