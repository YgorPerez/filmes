import { expect, test } from 'vite-plus/test'
import {
  pairTv,
  revokeTv,
  householdTvs,
  tvProfiles,
  tvShelves,
  tvSession,
  tvTonight,
  tvWatched,
  personView,
  removeHouseholdMember,
  deleteHousehold,
  createHousehold,
  sessionTonight,
  recommendSession,
} from '../../src/index.ts'
import { useFixture, FIXTURE_TODAY } from '../fixture.ts'

const casa = 'casa-do-bruno'
const bruno = { owner: 'bruno' }

test('only a Dono member can pair, list or revoke, and a new Casa with the same slug inherits no TV', async () => {
  const f = useFixture()
  for (const owner of ['vera', 'iara']) {
    expect((await f.run(pairTv(casa), {}, { owner })).exitCode).not.toBe(0)
  }
  const { deviceToken, id } = await f.ok(pairTv(casa), {}, bruno)
  expect(f.docs.read('households/' + casa + '.md')).not.toContain(
    deviceToken.split('.')[1],
  )
  expect(await f.ok(householdTvs(casa), {}, bruno)).toEqual([
    { id, pairedOn: FIXTURE_TODAY },
  ])
  expect(
    (await f.run(householdTvs(casa), {}, { owner: 'vera' })).exitCode,
  ).not.toBe(0)
  expect(
    (await f.run(revokeTv(casa, id), {}, { owner: 'vera' })).exitCode,
  ).not.toBe(0)
  expect((await f.run(tvProfiles(deviceToken + 'x'))).exitCode).not.toBe(0)
  const second = await f.ok(pairTv(casa), {}, bruno)
  await f.ok(revokeTv(casa, id), {}, bruno)
  expect((await f.run(tvProfiles(deviceToken))).exitCode).not.toBe(0)
  expect(await f.ok(tvProfiles(second.deviceToken))).toHaveProperty('profiles')
  await f.ok(deleteHousehold({ household: casa }), {}, bruno)
  await f.ok(createHousehold({ name: 'Casa do Bruno', members: [] }), {}, bruno)
  expect((await f.run(tvProfiles(second.deviceToken))).exitCode).not.toBe(0)
})

test('profiles and shelves use current members only and reveal no personal evidence', async () => {
  const f = useFixture()
  const { deviceToken: token } = await f.ok(pairTv(casa), {}, bruno)
  const { profiles } = await f.ok(tvProfiles(token))
  expect(profiles.map((p) => p.person)).toEqual(['bruno', 'iara', 'teo'])
  expect(profiles[1]).toMatchObject({
    name: 'Iara',
    avatar: { initial: 'I', color: expect.any(Number) },
  })
  const result = await f.ok(tvShelves(token, 'iara'))
  expect(result.shelves[0]?.films[0]).toHaveProperty('id')
  expect(result.shelves[0]?.films[0]).not.toHaveProperty('evidence')
  await f.ok(
    removeHouseholdMember({ household: casa, person: 'iara' }),
    {},
    bruno,
  )
  expect((await f.run(tvShelves(token, 'iara'))).exitCode).not.toBe(0)
  expect((await f.run(tvSession(token, ['bruno', 'iara']))).exitCode).not.toBe(
    0,
  )
})

test('even two guests can watch together, and only this TV can confirm its own list', async () => {
  const f = useFixture()
  const { deviceToken: token } = await f.ok(pairTv(casa), {}, bruno)
  const { deviceToken: other } = await f.ok(pairTv(casa), {}, bruno)
  const attendees = ['iara', 'teo']
  const { session, films } = await f.ok(tvSession(token, attendees))
  const film = films[0]!.id
  expect(films[0]).not.toHaveProperty('evidence')
  const web = await f.ok(
    recommendSession({ attendees, household: casa }),
    {},
    bruno,
  )
  expect(
    (await f.run(tvTonight(token, web.session.id, web.films[0]!.id))).exitCode,
  ).not.toBe(0)
  expect((await f.run(tvTonight(other, session, film))).exitCode).not.toBe(0)
  expect(
    (await f.run(tvTonight(token, session, 'tt9999999'))).exitCode,
  ).not.toBe(0)
  await f.ok(tvTonight(token, session, film))
  expect(await f.ok(sessionTonight(session))).toMatchObject({ film })
})

test('one dated viewing per selected member, ratings can arrive later and retries keep them', async () => {
  const f = useFixture()
  const { deviceToken: token } = await f.ok(pairTv(casa), {}, bruno)
  const film = 'tt9000301'
  const watched = async (person: string) =>
    (await f.ok(personView(person))).seen.filter(
      (s) => s.source === 'Finder TV',
    )
  const both = [{ person: 'iara' }, { person: 'bruno' }]
  for (const invalid of [{ person: 'vera' }, { person: 'bruno', rating: 11 }]) {
    expect(
      (await f.run(tvWatched(token, film, [{ person: 'iara' }, invalid])))
        .exitCode,
    ).not.toBe(0)
    expect(await watched('iara')).toHaveLength(0)
  }
  await f.ok(tvWatched(token, film, both))
  await f.ok(tvWatched(token, film, [{ person: 'bruno', rating: 9 }]))
  await f.ok(tvWatched(token, film, both))
  expect(await watched('bruno')).toMatchObject([
    { film, watched: FIXTURE_TODAY, rating: 4.5 },
  ])
  expect(await watched('iara')).toMatchObject([
    { film, watched: FIXTURE_TODAY, rating: null },
  ])
  expect(await watched('teo')).toHaveLength(0)
})
