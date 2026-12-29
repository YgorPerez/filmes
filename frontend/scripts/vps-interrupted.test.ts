// A deploy that dies halfway through the swap (its runner or connection gone),
// at each call that changes something: the visitors keep an app, and the next
// deploy or rollback starts from what is really live.
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { aVps, NO_BASH, proxyTo, SHA_1, SHA_2, SHA_3 } from './vps-test-kit.ts'

const DIES_AT = [
  'nginx -t',
  'systemctl reload nginx',
  'docker rename filmes-app filmes-app-old',
  'docker rename filmes-app-next filmes-app',
  'docker stop --timeout 30 filmes-app-old',
]

/** The addons play no part here. */
const BARE = { addons: {} }

/** A VPS with the first deploy live and the second dead at a call. */
function interrupted(call: string) {
  const vps = aVps()
  vps.publish(SHA_1, undefined, BARE)
  vps.diesAt(call)
  expect(() => vps.publish(SHA_2, undefined, BARE)).toThrow(
    'the script exited with null',
  )
  return vps
}

/** What is live, and whether the app the visitors were on ever went away. */
const state = (vps: ReturnType<typeof aVps>) => ({
  apps: vps.containers().filter((name) => name.startsWith('filmes-app')),
  image: vps.live().app?.image,
  running: vps.live().app?.running,
  servesFrom: vps.serving(),
  include: vps.live().include,
  live: vps.read(join(vps.paths.folder, 'live')),
  switching: vps.read(join(vps.paths.folder, 'switching')),
  downtime: vps.downtime(),
})

/** One app alone, on the port Nginx passes to, which never went away. */
const only = (sha: string, port: number) => ({
  apps: ['filmes-app'],
  image: `filmes-app:sha-${sha}`,
  running: true,
  servesFrom: String(port),
  include: proxyTo(port, sha),
  live: `${sha}\n`,
  switching: null,
  downtime: null,
})

describe.skipIf(NO_BASH)('a deploy that died in the middle of the swap', () => {
  it.each(DIES_AT)('at `%s`: the next deploy goes live', (call) => {
    const vps = interrupted(call)

    vps.publish(SHA_3, undefined, BARE)

    expect(state(vps)).toEqual(only(SHA_3, 3091))
    expect(vps.read(join(vps.paths.folder, 'previous'))).toBe(`${SHA_2}\n`)
  })

  // The new app has Nginx, without and with its name.
  it.each([DIES_AT[1], DIES_AT[4]])(
    'at `%s`: the rollback goes to the one before',
    (call) => {
      const vps = interrupted(call)

      vps.rollback()

      expect(state(vps)).toEqual(only(SHA_1, 3091))
    },
  )
})

describe.skipIf(NO_BASH)('an interrupted swap that cannot be finished', () => {
  it('is undone when Nginx refuses its configuration', () => {
    const vps = interrupted('nginx -t')
    vps.breakWith('nginx-refuses')

    expect(() => vps.rollback()).toThrow('give the SHA')

    expect(state(vps)).toEqual(only(SHA_1, 3091))
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_1}\n`)
  })

  it('is undone when its app no longer answers', () => {
    const vps = interrupted('docker rename filmes-app-next filmes-app')
    vps.breakWith('app-does-not-answer')

    expect(() => vps.rollback()).toThrow('give the SHA')

    expect(state(vps)).toEqual(only(SHA_1, 3091))
  })
})

describe.skipIf(NO_BASH)('the old app while the live site is checked', () => {
  it('still runs, beside the new one that already has the name', () => {
    const vps = aVps()
    vps.publish(SHA_1, undefined, BARE)

    vps.publish(SHA_2, undefined, { ...BARE, finished: false })

    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_2}`)
    expect(vps.container('filmes-app-old')).toMatchObject({
      image: `filmes-app:sha-${SHA_1}`,
      running: true,
    })
  })

  it('goes with the next deploy when nothing retired it', () => {
    const vps = aVps()
    vps.publish(SHA_1, undefined, BARE)
    vps.publish(SHA_2, undefined, { ...BARE, finished: false })

    vps.publish(SHA_3, undefined, BARE)

    expect(state(vps)).toEqual(only(SHA_3, 3091))
  })
})

describe.skipIf(NO_BASH)('the digest of the image', () => {
  it('is what the VPS pulls, never the tag', () => {
    const vps = aVps()
    const digest = `sha256:${'d'.repeat(64)}`
    vps.push(SHA_1, vps.frontend(SHA_1), digest)

    vps.publish(SHA_1, undefined, { ...BARE, pushed: false, digest })

    expect(vps.calls().filter((c) => c.startsWith('docker pull'))[0]).toBe(
      `docker pull -q ghcr.io/ygorperez/filmes-app@${digest}`,
    )
    expect(vps.images()).toContain(`filmes-app:sha-${SHA_1}`)
    expect(vps.images().join()).not.toContain('ghcr.io/ygorperez')
  })

  it('that is none stops before the VPS', () => {
    const vps = aVps()
    expect(() =>
      vps.publish(SHA_1, undefined, { digest: 'latest; rm' }),
    ).toThrow('is not an image digest')
    expect(vps.calls()).toEqual([])
  })
})
