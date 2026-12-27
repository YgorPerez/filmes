import { markEpisodes, signIn } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import {
  OFFLINE,
  RECORDED,
  releasesOfTheDay,
} from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

test('the calendar uses the connected owner and reads a Japanese season by date', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay(), RECORDED)
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: 'tt9408201',
      episodes: ['tt0006500102'],
    }),
    OFFLINE,
  )
  const { ok, error } = await connect(fixture, 'bruno', OFFLINE)
  expect(
    await ok('episode_calendar', { view: 'week', followed: true }),
  ).toMatchObject({
    from: '2026-11-16',
    to: '2026-11-22',
    items: [{ episode: 'tt0006500102', watched: true, time: null }],
  })
  expect(
    await ok('episode_calendar', { view: 'season', date: '2027-02-15' }),
  ).toMatchObject({
    from: '2027-01-01',
    to: '2027-03-31',
    items: [],
  })
  expect(
    (await error('episode_calendar', { view: 'week', timeZone: 'nowhere' }))
      .error.code,
  ).toBe('invalid_usage')
})

test('a calendar cannot name another account’s viewer', async () => {
  const fixture = useFixture()
  const ana = await fixture.ok(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  expect(ana.kind).toBe('account')
  if (ana.kind !== 'account') return
  const { error } = await connect(fixture, ana.login.person, OFFLINE, {
    account: ana.account,
  })
  expect(
    (await error('episode_calendar', { view: 'week', viewer: 'bruno' })).error
      .code,
  ).toBe('unknown_person')
})
