// The deploy against a fake VPS (`fake-vps.ts`): the same plan that goes
// over SSH, run in a bash, with no real Docker or Nginx. The fake VPS already
// serves temestudo, as the real one does.
import { statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { NEIGHBOUR_CONTAINERS } from './fake-vps.ts'
import { ADDONS } from './deploy-plan.ts'
import { dataRepoFrom, targetFrom } from './vps.ts'
import {
  aDataRemote,
  aVps,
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
      'Total: N s.',
      'Retire took N s.',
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
    // The old one's errors stay (#3406), without its request lines.
    const kept = vps.read(join(vps.paths.folder, 'logs', 'app.log'))
    expect(kept).toContain(`== sha-${SHA_1}, replaced\n`)
    expect(kept).toContain('engine: storage: no answer')
    expect(kept).not.toContain('/sessoes/nova')
    const calls = vps.calls()
    const reload = calls.indexOf('systemctl reload nginx')
    const stop = calls.indexOf('docker stop --timeout 30 filmes-app-old')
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

  it('the new app warms up with a quarter of the CPU weight, and has all of it when Nginx passes to it (#3168)', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.calls()

    vps.publish(SHA_2)

    const calls = vps.calls()
    expect(
      calls.find((call) => call.startsWith('docker run -d --name filmes-app-')),
    ).toContain('--cpu-shares 256')
    const whole = calls.indexOf(
      'docker update --cpu-shares 1024 filmes-app-next',
    )
    expect(whole).toBeGreaterThan(-1)
    expect(whole).toBeLessThan(calls.indexOf('systemctl reload nginx'))
  })

  it('says how long the new app took to answer and what its engine timed, and none of its other lines', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const said = vps.log.join('\n')
    expect(said).toMatch(
      /The new app answered after \d+ s; \d+ s went before it started\.\nengine: warmed 5 homes in 61000ms\n/,
    )
    expect(said).not.toMatch(/the log of|in words/)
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
    expect(vps.read(join(vps.paths.folder, 'logs', 'app.log'))).toContain(
      `== sha-${SHA_2}, refused\n`,
    )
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

  it('gives the app the key of its source maps, keeps it, and refuses one that is none without showing it', () => {
    const vps = aVps()
    const sourceMaps = 'k'.repeat(40)
    vps.publish(SHA_1, undefined, { sourceMaps })
    vps.publish(SHA_2)
    expect(vps.envFile('filmes-app')).toContain(
      `FILMES_SOURCE_MAPS_KEY=${sourceMaps}\n`,
    )
    expect(vps.log.join('\n')).not.toContain(sourceMaps)
    const wrong = "x'; echo"
    expect(() => vps.publish(SHA_3, undefined, { sourceMaps: wrong })).toThrow(
      /^(?!.*echo).*FILMES_SOURCE_MAPS_KEY/,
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
      `APP_ORIGIN=https://finder.temestudo.cloud\nFILMES_USERS_DB=/data/users.sqlite\nFILMES_FAILURE_REPORTS=on\nFILMES_TORRENTIO_URL=https://torrentio.test/options=a%7Cb/\nFILMES_BRAZUCA_URL=https://brazuca.test/\nFILMES_MEDIAFUSION_PUBLIC_URL=https://mediafusion.test/public/\nFILMES_COMET_URL=http://filmes-comet:8000/\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\n`,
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
      `OTHER=1\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\nAPP_ORIGIN=https://finder.temestudo.cloud\nFILMES_USERS_DB=/data/users.sqlite\nFILMES_FAILURE_REPORTS=on\nFILMES_TORRENTIO_URL=https://torrentio.test/options=a%7Cb/\nFILMES_BRAZUCA_URL=https://brazuca.test/\nFILMES_MEDIAFUSION_PUBLIC_URL=https://mediafusion.test/public/\nFILMES_COMET_URL=http://filmes-comet:8000/\n`,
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
