// The Chegou [arrival] Aviso (#657, map #461): once a day, the films on the
// current Watchlists of a Casa's members are checked against the Brazilian
// offers; a film that was not on the Casa's services at its last check
// and now is gives each member one Aviso, once per film and Casa, ever.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  deleteHousehold,
  dueNotifications,
  importImdb,
  renameHousehold,
  sendDueNotifications,
  setHouseholdServices,
  subscribePush,
  type Notification,
  type NotificationSend,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { recordingsCopy } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const CASA = 'casa-do-bruno'
const SAL = 'tt9000105'

/** Sal e Ferrugem's Brazilian offers, as TMDB would answer. */
const offers = (recordings: string, br: Record<string, unknown> | null) =>
  writeFileSync(
    join(recordings, 'tmdb', 'provedores-9105-BR.json'),
    JSON.stringify({ id: 9105, results: br === null ? {} : { BR: br } }),
  )

const NETFLIX = {
  link: 'https://www.themoviedb.org/movie/9105/watch?locale=BR',
  flatrate: [
    {
      logo_path: '/nEtFlIx.jpg',
      provider_id: 8,
      provider_name: 'Netflix',
      display_priority: 1,
    },
  ],
}
const RENT_ONLY = {
  link: 'https://www.themoviedb.org/movie/9105/watch?locale=BR',
  rent: [
    {
      logo_path: '/aPpLe.jpg',
      provider_id: 2,
      provider_name: 'Apple TV',
      display_priority: 4,
    },
  ],
}

const onWatchlist = (fixture: Fixture, person: string, film: string) =>
  fixture.ok(
    importImdb({
      person,
      original: 'WATCHLIST.csv',
      content: new TextEncoder().encode(
        `Position,Const,Created,Title\n1,${film},2026-10-01,Filme\n`,
      ),
      author: AUTHOR,
    }),
  )

/** Casa do Bruno (Bruno, Iara, Teo) with Netflix; Iara wants Sal e
 * Ferrugem, which is only for rent. */
const setUp = async (fixture: Fixture) => {
  const recordings = recordingsCopy(fixture)
  const tmdb = (date: string) => ({
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: recordings,
    FILMES_HOJE: date,
  })
  offers(recordings, RENT_ONLY)
  await fixture.ok(
    setHouseholdServices({ household: CASA, services: [8] }),
    tmdb('2026-11-20'),
    { owner: 'bruno' },
  )
  await onWatchlist(fixture, 'iara', SAL)
  const arrivals = async (date: string) =>
    fixture.ok(dueNotifications('arrival'), tmdb(date))
  return { recordings, tmdb, arrivals }
}

describe('the Chegou Aviso', () => {
  test('the first check records; the film on a service later gives one Aviso per member; then none', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)

    expect(await arrivals('2026-11-20')).toEqual([])

    // Past the 7 days of the offers' cache, Netflix has it.
    offers(recordings, NETFLIX)
    const due = await arrivals('2026-11-28')
    expect(due.map((n) => n.person).toSorted()).toEqual([
      'bruno',
      'iara',
      'teo',
    ])
    const iara = due.find((n) => n.person === 'iara')
    expect(iara).toEqual({
      kind: 'arrival',
      session: null,
      film: SAL,
      person: 'iara',
      title: 'Sal e Ferrugem chegou na Netflix',
      body: 'Está na sua lista',
      target: 'film',
      tag: `arrival:${CASA}:${SAL}`,
    })
    expect(due.find((n) => n.person === 'bruno')?.body).toBe(
      'Está na lista de Iara',
    )

    expect(await arrivals('2026-12-06')).toEqual([])
  })

  test('the body says whose list it is on, as each member reads it', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    await onWatchlist(fixture, 'teo', SAL)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)

    const due = await arrivals('2026-11-28')

    expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
      bruno: 'Está na lista de Iara e Teo',
      iara: 'Está na sua lista e na de Teo',
      teo: 'Está na sua lista e na de Iara',
    })
  })

  test('a Casa reads its service by all its TMDB ids (#1696)', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938); the Casa stored that id.
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [1796] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )

    expect(await arrivals('2026-11-20')).toEqual([])
    offers(recordings, NETFLIX)
    const due = await arrivals('2026-11-28')

    expect(due.map((n) => n.title)).toContain(
      'Sal e Ferrugem chegou na Netflix',
    )
  })

  test('a film already on the service under its other TMDB id has not arrived (#1696)', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    const netflixAs = (id: number) => ({
      ...NETFLIX,
      flatrate: NETFLIX.flatrate.map((o) => ({ ...o, provider_id: id })),
    })

    offers(recordings, netflixAs(1796))
    expect(await arrivals('2026-11-20')).toEqual([])
    offers(recordings, netflixAs(8))

    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('a film on the service at its first check gives no Aviso', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    offers(recordings, NETFLIX)

    expect(await arrivals('2026-11-20')).toEqual([])
    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('a service the Casa takes on does not tell of the films already on it', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )
    offers(recordings, NETFLIX)
    await arrivals('2026-11-20')
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307, 8] }),
      tmdb('2026-11-28'),
      { owner: 'bruno' },
    )

    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('once per film and Casa, ever: leaving the service and coming back gives none', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    expect(await arrivals('2026-11-28')).toHaveLength(3)

    offers(recordings, RENT_ONLY)
    expect(await arrivals('2026-12-06')).toEqual([])
    offers(recordings, NETFLIX)
    expect(await arrivals('2026-12-14')).toEqual([])
  })

  test('a Casa with no services checks nothing', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [8] }),
      tmdb('2026-11-28'),
      { owner: 'bruno' },
    )

    // Never checked while the Casa had no services: this is the first.
    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('without the TMDB key nothing is checked', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    expect(
      await fixture.ok(dueNotifications('arrival'), {
        FILMES_TMDB_CHAVE: undefined,
        FILMES_HOJE: '2026-11-20',
      }),
    ).toEqual([])
    offers(recordings, NETFLIX)

    // So the check of the 28th is still the first.
    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('at most `[watch_providers] reach` films a Casa a day, the oldest check first', async () => {
    const fixture = useFixture()
    const { arrivals } = await setUp(fixture)
    const weights = join(fixture.config, 'weights.toml')
    writeFileSync(
      weights,
      readFileSync(weights, 'utf8').replace(
        /(\[watch_providers\][^[]*?reach = )\d+/,
        '$11',
      ),
    )
    await onWatchlist(fixture, 'teo', 'tt9000104')
    const checks = () =>
      JSON.parse(fixture.docs.read(`household-offers/${CASA}.json`)) as Record<
        string,
        { checked: string }
      >

    await arrivals('2026-11-20')
    expect(checks()).toEqual({
      tt9000104: { checked: '2026-11-20', services: [8, 167, 300] },
    })
    await arrivals('2026-11-21')
    expect(checks()[SAL]).toEqual({ checked: '2026-11-21', services: [] })
    await arrivals('2026-11-22')
    expect(checks()['tt9000104']?.checked).toBe('2026-11-22')
    expect(checks()[SAL]?.checked).toBe('2026-11-21')
  })

  test('a Casa keeps what it was told through its edits; deleting it deletes the checks', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    await arrivals('2026-11-28')
    const casa = `households/${CASA}.md`
    const checks = `household-offers/${CASA}.json`

    await fixture.ok(
      renameHousehold({ household: CASA, name: 'Casa do Bruno e da Iara' }),
      {},
      { owner: 'bruno' },
    )
    expect(fixture.docs.read(casa)).toContain(
      'arrivals: {tt9000105: 2026-11-28}\n',
    )
    expect(fixture.docs.exists(checks)).toBe(true)

    await fixture.ok(
      deleteHousehold({ household: CASA }),
      {},
      {
        owner: 'bruno',
      },
    )
    expect(fixture.docs.exists(checks)).toBe(false)
  })

  test('the daily run pushes it to the browsers that take the kind, and marks no Session', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    await fixture.ok(
      subscribePush('iara', {
        endpoint: 'https://push/iara',
        keys: { p256dh: 'k', auth: 'a' },
        device: 'Chrome no Android',
      }),
    )
    const got: Notification[] = []
    const send: NotificationSend = (notification) => {
      got.push(notification)
      return Promise.resolve('sent')
    }

    const run = await fixture.ok(sendDueNotifications(send), tmdb('2026-11-28'))

    expect(run?.sent).toBe(1)
    expect(got.map((n) => [n.kind, n.person, n.title])).toEqual([
      ['arrival', 'iara', 'Sal e Ferrugem chegou na Netflix'],
    ])
  })
})
