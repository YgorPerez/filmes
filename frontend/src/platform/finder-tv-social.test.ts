import { finderClient } from '@filmes/finder/client'
import { expect, test } from 'vite-plus/test'
import {
  type Engine,
  markEpisodes,
  personRate,
  personStats,
  listCreate,
  signIn,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tvCasa, pairedDevice, protectedPair, tvOwner } from '../../test/finder'
import type {
  HistoryView,
  ListView,
  ProfileView,
} from '@filmes/finder/social-views'

/** The Casa's TV with Bruno's Conta: a public Lista and a private one. */
async function pairedWithLists(fixture: Fixture) {
  const tv = await pairedDevice(fixture)
  const done = await tv.engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const as = { owner: 'bruno', account: done.output.account }
  const make = async (input: Parameters<typeof listCreate>[0]) => {
    const made = await tv.engine.run(listCreate(input), as)
    if (made.exitCode !== 0) throw new Error('no list')
    return made.output.id
  }
  const shown = await make({
    title: 'Faróis',
    items: [{ film: 'tt9000101', note: 'O melhor' }],
  })
  const hidden = await make({ title: 'Rascunho', visibility: 'private' })
  return { ...tv, shown, hidden }
}

test('TV: her Perfil and Listas as her followers see them, never what only she sees (#2155)', async () => {
  const { api, deviceToken, shown, hidden } =
    await pairedWithLists(useFixture())
  const reply = await api('perfil', deviceToken, { person: 'bruno' })
  expect(reply.status).toBe(200)
  const { profile, history } = (await reply.json()) as {
    profile: ProfileView
    history: HistoryView
  }
  expect(profile.profile).toMatchObject({ handle: 'bruno', name: 'Bruno' })
  expect(profile.lists.map((list) => list.title)).toEqual(['Faróis'])
  expect(Array.isArray(history.items)).toBe(true)

  const list = await api('lista', deviceToken, { person: 'bruno', id: shown })
  expect(list.status).toBe(200)
  expect((await list.json()) as ListView).toMatchObject({
    name: 'Bruno',
    list: { title: 'Faróis', items: [{ film: 'tt9000101', note: 'O melhor' }] },
  })
  // The public preview cannot open a private Lista by id.
  expect(
    (await api('lista', deviceToken, { person: 'bruno', id: hidden })).status,
  ).toBe(404)
  // A profile outside the Casa, or a malformed body, is refused.
  expect(
    (await api('perfil', deviceToken, { person: 'ninguem' })).status,
  ).toBeGreaterThanOrEqual(400)
  expect((await api('lista', deviceToken, { person: 'bruno' })).status).toBe(
    400,
  )
})

async function watchEpisode(engine: Engine) {
  expect(
    (
      await engine.run(
        markEpisodes({
          person: 'bruno',
          show: 'tt9050701',
          episodes: ['tt9050711'],
          date: '2025-01-05',
        }),
        { owner: 'bruno' },
      )
    ).exitCode,
  ).toBe(0)
}

test('TV: stats match the active profile for all time and an empty year (#2367)', async () => {
  const { api, deviceToken, engine } = await pairedWithLists(useFixture())
  await watchEpisode(engine)
  const pair = await api('estatisticas', deviceToken, {
    person: 'bruno',
    people: ['bruno', 'iara'],
  })
  expect(await pair.json()).toMatchObject({
    name: 'Bruno',
    others: [{ name: 'Iara' }],
    comparison: { shared: expect.any(Number) },
    group: { sessions: expect.any(Number) },
  })
  for (const year of [null, 2025, 1901]) {
    const web = await engine.run(
      personStats({
        person: 'bruno',
        period: year === null ? 'all' : { year },
      }),
    )
    if (web.exitCode !== 0) throw new Error('no stats')
    const reply = await api('estatisticas', deviceToken, {
      person: 'bruno',
      people: ['bruno'],
      year,
    })
    expect(reply.status).toBe(200)
    const { shows, episodes, minutes } = web.output.shows
    expect(await reply.json()).toMatchObject({
      year,
      name: 'Bruno',
      totals: web.output.totals,
      shows: { shows, episodes, minutes },
    })
  }
  for (const year of [2025, 1901]) {
    const web = await engine.run(
      personStats({ person: 'bruno', period: { year } }),
    )
    if (web.exitCode !== 0) throw new Error('no stats')
    const { shows, episodes, minutes } = web.output.shows
    const review = await api('estatisticas', deviceToken, {
      person: 'bruno',
      people: ['bruno'],
      year,
      review: true,
    })
    expect(await review.json()).toMatchObject({
      year,
      totals: {
        films: web.output.totals.films,
        minutes: web.output.totals.minutes,
      },
      shows: { shows, episodes, minutes },
      sharePath: '/u/bruno/retrospectiva/' + year + '?tipo=tudo',
    })
  }
})

test('TV: the paired Casa and the active Pessoa keep the requested year (#2368)', async () => {
  const { api, deviceToken } = await pairedWithLists(useFixture())
  const read = (extra: object) =>
    api('estatisticas', deviceToken, {
      person: 'bruno',
      people: ['bruno'],
      year: 1901,
      review: true,
      ...extra,
    })
  expect(await (await read({})).json()).toMatchObject({
    year: 1901,
    totals: { films: 0 },
    sharePath: '/u/bruno/retrospectiva/1901?tipo=tudo',
  })
  expect(await (await read({ household: tvCasa })).json()).toMatchObject({
    year: 1901,
    sessions: 0,
    sharePath: '/casas/casa-do-bruno/retrospectiva/1901',
  })
  expect((await read({ household: 'outra' })).status).toBe(403)
  const withoutAccount = await read({ person: 'iara', people: ['iara'] })
  expect(withoutAccount.status).toBe(200)
  expect(await withoutAccount.json()).not.toHaveProperty('sharePath')
})

test('only personal history groups episodes and accepts corrections from local sources', async () => {
  const { api, deviceToken, engine } = await pairedWithLists(useFixture())
  const person = 'bruno'
  const show = 'tt9050701'
  for (const [episode, rating, source] of [
    ['tt9050711', 6, 'Finder TV'],
    ['tt9050712', 8, 'Trakt'],
    ['tt9050713', 9, 'Finder TV'],
  ] as const) {
    expect(
      (
        await engine.run(
          markEpisodes({
            person,
            show,
            episodes: [episode],
            rating,
            source,
            date: '2025-01-05',
          }),
          { owner: person },
        )
      ).exitCode,
    ).toBe(0)
  }
  const open = () =>
    finderClient(async (action, body) =>
      (await api(action, deviceToken, body ?? {})).json(),
    )
  const read = (personal: boolean) => open().socialProfile(person, personal)
  expect(await read(false)).not.toHaveProperty('history.series')
  expect(await read(true)).toMatchObject({
    history: {
      series: [
        {
          show,
          rating: 8,
          derived: true,
          seasons: [
            {
              season: 1,
              episodes: [
                { episode: 'tt9050711', date: '2025-01-05', editable: true },
                { episode: 'tt9050712', editable: false },
              ],
            },
            { season: 2, episodes: [{ title: 'Inverno' }] },
          ],
        },
      ],
    },
  })
  const remove = (episode: string) =>
    api('desmarcar-episodio', deviceToken, { person, episode })
  expect((await remove('tt9050712')).status).toBe(403)
  await open().removeEpisode(person, 'tt9050711')
  expect(await read(true)).toMatchObject({
    history: {
      series: [
        {
          rating: null,
          seasons: [
            { episodes: [{ episode: 'tt9050712', editable: false }] },
            { season: 2 },
          ],
        },
      ],
    },
  })

  expect(
    (
      await engine.run(
        personRate({ person, ratings: [{ film: show, rating: 7 }] }),
        { owner: person },
      )
    ).exitCode,
  ).toBe(0)
  expect(await read(true)).toMatchObject({
    history: { series: [{ show, rating: 7, derived: false }] },
  })
})

test('TV: a locked profile opens neither its Perfil nor its Listas without the PIN (#2155)', async () => {
  const { api, partial } = await protectedPair(useFixture())
  const denied = await api('estatisticas', partial, {
    person: 'bruno',
    people: ['bruno', 'iara'],
    year: null,
  })
  expect(
    (
      await api('estatisticas', partial, {
        person: 'bruno',
        people: ['iara'],
        year: 2025,
        review: true,
      })
    ).status,
  ).toBe(403)
  expect(denied.status).toBe(403)
  expect(await denied.text()).toBe('')
  expect(
    (await api('perfil', partial, { person: 'iara', personal: true })).status,
  ).toBe(403)
  expect((await api('perfil', partial, { person: 'iara' })).status).toBe(403)
  expect(
    (await api('lista', partial, { person: 'iara', id: '0123456789' })).status,
  ).toBe(403)
})

test('Você opens private lists for the unlocked viewer only, separately from the public preview', async () => {
  const { api, deviceToken, hidden } = await pairedWithLists(useFixture())
  const body = { person: 'bruno', personal: true }
  const page = await api('perfil', deviceToken, body)
  expect(await page.json()).toMatchObject({
    profile: {
      lists: expect.arrayContaining([
        expect.objectContaining({ title: 'Rascunho' }),
      ]),
    },
  })
  expect(
    (await api('lista', deviceToken, { ...body, id: hidden })).status,
  ).toBe(200)
  expect(
    (await api('perfil', deviceToken, { ...body, person: 'ninguém' })).status,
  ).toBe(400)
})
