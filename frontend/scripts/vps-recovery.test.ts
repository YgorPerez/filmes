// A deploy that brings its image, goes back or fails, against the fake VPS
// (`fake-vps.ts`): what is live stays as it was. The deploy that works is in
// `vps.test.ts`; split from it to keep each file under the test ceiling.
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { NEIGHBOUR_CONTAINERS } from './fake-vps.ts'
import { ADDONS } from './deploy-plan.ts'
import { aVps, NO_BASH, proxyTo, SHA_1, SHA_2 } from './vps-test-kit.ts'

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
      include: proxyTo(3091, SHA_1),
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
