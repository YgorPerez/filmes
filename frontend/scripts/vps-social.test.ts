// The one-off of map #1151 against the fake VPS (`fake-vps.ts`), apart from
// `vps.test.ts` to keep each file under its time.
import { describe, expect, it } from 'vite-plus/test'
import type { SocialPart } from './deploy-plan.ts'
import { socialArgs } from './vps.ts'
import { aDataRemote, aVps, KEY, NO_BASH, SHA_1 } from './vps-test-kit.ts'

describe.skipIf(NO_BASH)('the one-off of map #1151 (#1152)', () => {
  /** A VPS live on users.sqlite, after the cutover. */
  function onSqlite() {
    const vps = aVps()
    vps.publish(SHA_1, { remote: aDataRemote(), key: KEY })
    for (const step of [
      'maintenance',
      'pull',
      'import',
      'sqlite',
      'open',
    ] as const)
      vps.store(step)
    vps.calls()
    vps.log.length = 0
    return vps
  }
  const ops = (calls: string[]) =>
    calls.filter((c) => c.startsWith('node ')).map((c) => c.slice(5))

  it('a dry run counts in the live image and leaves the app as it is', () => {
    const vps = onSqlite()
    const before = vps.live()

    vps.social('profiles')
    vps.social('keepers', { account: 'bruno' })

    expect(ops(vps.calls())).toEqual([
      '/app/ops/data-store.mjs social profiles',
      '/app/ops/data-store.mjs social keepers bruno',
    ])
    expect(vps.throwaway().slice(-2)).toEqual(
      Array(2).fill(`filmes-app:sha-${SHA_1}`),
    )
    expect(vps.live()).toEqual(before)
    expect(vps.log.join('\n')).toContain(
      'Dry run, nothing written: {"applied":false,"profiles":3,"closed":1}',
    )
    expect(vps.log.join('\n')).not.toContain('bruno')
  })

  it('an apply writes, then swaps the live image for itself so the app reloads', () => {
    const vps = onSqlite()
    const before = vps.live()

    vps.social('follows', { apply: true })

    expect(ops(vps.calls())).toEqual([
      '/app/ops/data-store.mjs social follows --apply',
    ])
    expect(vps.log.join('\n')).toContain('Applied: {"applied":true')
    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_1}`)
    expect(vps.live().include).not.toBe(before.include)
  })

  it('a refusal stops before the reload', () => {
    const vps = onSqlite()
    const before = vps.live()
    vps.vps.run('touch "$STATE/social-refuses"\n')

    expect(() =>
      vps.social('keepers', { account: 'rosa', apply: true }),
    ).toThrow(
      'The keepers part was refused: {"error":{"code":"invalid_usage"}}',
    )
    expect(vps.live()).toEqual(before)
  })

  it('an app on the git store is left alone', () => {
    const vps = aVps()
    vps.publish(SHA_1, { remote: aDataRemote(), key: KEY })
    vps.calls()

    expect(() => vps.social('profiles', { apply: true })).toThrow(
      'The app is not on users.sqlite',
    )
    expect(ops(vps.calls())).toEqual([])
  })

  it('a part that is not one, or a slug that is not one, stops before the VPS', () => {
    const vps = aVps()

    expect(() => vps.social('everything' as SocialPart)).toThrow(
      '"everything" is not a part: profiles, follows, keepers.',
    )
    expect(() => vps.social('keepers')).toThrow('needs --account <slug>')
    expect(() => vps.social('keepers', { account: 'x; rm -rf /' })).toThrow(
      'needs --account <slug>',
    )
    expect(() => vps.social('follows', { account: 'bruno' })).toThrow(
      'The follows part takes no --account.',
    )
    expect(vps.calls()).toEqual([])
  })

  it('reads --apply and --account from the command line', () => {
    expect(socialArgs([])).toEqual({ apply: false })
    expect(socialArgs(['--account', 'bruno', '--apply'])).toEqual({
      apply: true,
      account: 'bruno',
    })
    expect(socialArgs(['--account'])).toBeNull()
    expect(socialArgs(['--force'])).toBeNull()
  })

  it('with no app live, a part stops', () => {
    const vps = aVps()

    expect(() => vps.social('profiles')).toThrow('No app is live on the VPS')
    expect(vps.throwaway()).toEqual([])
  })
})
