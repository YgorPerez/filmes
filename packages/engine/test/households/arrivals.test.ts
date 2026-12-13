// The Chegou page's read (#1176, map #1173): what the daily check (#657)
// recorded as arrived on the Serviços of the Dono's Casas, by day, and the
// Lista da Casa in that check.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  addToHouseholdList,
  dueNotifications,
  householdArrivals,
  importImdb,
  removeFromHouseholdList,
  setHouseholdServices,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { recordingsCopy } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const CASA = 'casa-do-bruno'
const SAL = 'tt9000105'
const BRUNO = { owner: 'bruno' }

const provider = (id: number, name: string) => ({
  logo_path: `/${id}.jpg`,
  provider_id: id,
  provider_name: name,
  display_priority: id,
})

/** Casa do Bruno (Bruno, Iara, Teo) with Netflix, and Sal e Ferrugem
 * only for rent on the 20th and on Netflix from the 28th. */
const setUp = async (fixture: Fixture) => {
  const recordings = recordingsCopy(fixture)
  const tmdb = (date: string) => ({
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: recordings,
    FILMES_HOJE: date,
  })
  const offers = (kind: 'rent' | 'flatrate') =>
    writeFileSync(
      join(recordings, 'tmdb', 'provedores-9105-BR.json'),
      JSON.stringify({
        id: 9105,
        results: { BR: { [kind]: [provider(8, 'Netflix')] } },
      }),
    )
  offers('rent')
  await fixture.ok(
    setHouseholdServices({ household: CASA, services: [8] }),
    tmdb('2026-11-20'),
    BRUNO,
  )
  /** The first check on the 20th, the arrival on the 28th. */
  const arrive = async () => {
    await fixture.ok(dueNotifications('arrival'), tmdb('2026-11-20'))
    offers('flatrate')
    return fixture.ok(dueNotifications('arrival'), tmdb('2026-11-28'))
  }
  const page = (owner: string, input = {}) =>
    fixture.ok(householdArrivals(input), tmdb('2026-11-29'), { owner })
  return { tmdb, arrive, page }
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

describe('the Chegou page', () => {
  test('a film that arrived shows with its day, the service and whose list it is on', async () => {
    const fixture = useFixture()
    const { arrive, page } = await setUp(fixture)
    await onWatchlist(fixture, 'iara', SAL)
    await onWatchlist(fixture, 'bruno', SAL)
    await arrive()

    const bruno = await page('bruno')

    expect(bruno).toMatchObject({ next: null, households: 1, withServices: 1 })
    expect(bruno.items).toEqual([
      {
        household: CASA,
        householdName: 'Casa do Bruno',
        film: SAL,
        title: 'Sal e Ferrugem',
        year: expect.any(Number),
        day: '2026-11-28',
        service: { id: 8, name: 'Netflix', logo: expect.any(String) },
        whose: 'Está na sua lista e na de Iara',
      },
    ])
  })

  test('before anything arrives the page is empty and says what the Dono has', async () => {
    const fixture = useFixture()
    const { tmdb, page } = await setUp(fixture)
    await onWatchlist(fixture, 'iara', SAL)

    expect(await page('bruno')).toEqual({
      items: [],
      next: null,
      households: 1,
      withServices: 1,
    })
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [] }),
      tmdb('2026-11-29'),
      BRUNO,
    )
    expect((await page('bruno')).withServices).toBe(0)
  })
})

describe('a service under its other TMDB id (#1696)', () => {
  test('a Casa that stored its service under another TMDB id sees it (#1696)', async () => {
    const fixture = useFixture()
    const { tmdb, arrive, page } = await setUp(fixture)
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938).
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [1796] }),
      tmdb('2026-11-20'),
      BRUNO,
    )
    await onWatchlist(fixture, 'iara', SAL)
    await arrive()

    const items = (await page('bruno')).items

    expect(items).toMatchObject([
      { film: SAL, day: '2026-11-28', service: { id: 1796, name: 'Netflix' } },
    ])
  })
})

describe('what leaves the Chegou page', () => {
  test('a film nobody wants any more, or on a service the Casa dropped, leaves the page', async () => {
    const fixture = useFixture()
    const { tmdb, arrive, page } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    await arrive()
    expect((await page('bruno')).items).toHaveLength(1)

    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307] }),
      tmdb('2026-11-29'),
      BRUNO,
    )
    expect((await page('bruno')).items).toEqual([])
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307, 8] }),
      tmdb('2026-11-29'),
      BRUNO,
    )
    expect((await page('bruno')).items).toHaveLength(1)

    await fixture.ok(
      removeFromHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    expect((await page('bruno')).items).toEqual([])
  })

  test('a Casa the Dono is not in is not read', async () => {
    const fixture = useFixture()
    const { arrive, page, tmdb } = await setUp(fixture)
    await onWatchlist(fixture, 'iara', SAL)
    await arrive()

    const outcome = await fixture.run(
      householdArrivals({ household: 'casa-de-ninguem' }),
      tmdb('2026-11-29'),
      BRUNO,
    )

    expect(outcome.exitCode).not.toBe(0)
    expect((await page('bruno', { household: CASA })).items).toHaveLength(1)
  })
})

describe('the pages of the Chegou page', () => {
  test('come by the cursor, newest day first, none repeated', async () => {
    const fixture = useFixture()
    const { arrive, page } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    await arrive()
    // A later day's arrival, as the check would have written it.
    const casa = `households/${CASA}.md`
    fixture.docs.write(
      casa,
      fixture.docs
        .read(casa)
        .replace('arrivals: {', 'arrivals: {tt9000104: 2026-12-01, '),
    )
    const checks = `household-offers/${CASA}.json`
    fixture.docs.write(
      checks,
      JSON.stringify({
        ...(JSON.parse(fixture.docs.read(checks)) as object),
        tt9000104: { checked: '2026-12-01', services: [8] },
      }),
    )
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: 'tt9000104' }),
      {},
      BRUNO,
    )

    const first = await page('bruno', { limit: 1 })
    const second = await page('bruno', { limit: 1, before: first.next })

    expect(first.items.map((i) => [i.film, i.day])).toEqual([
      ['tt9000104', '2026-12-01'],
    ])
    expect(first.next).not.toBeNull()
    expect(second.items.map((i) => i.film)).toEqual([SAL])
    expect(second.next).toBeNull()
  })
})

describe('the Lista da Casa in the daily check', () => {
  test('a film on Queremos ver that arrives gives the Aviso, saying it is the Casa list', async () => {
    const fixture = useFixture()
    const { arrive } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )

    const due = await arrive()

    expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
      bruno: 'Está na lista da Casa',
      iara: 'Está na lista da Casa',
      teo: 'Está na lista da Casa',
    })
  })

  test('on her list and the Casa list, the body names both', async () => {
    const fixture = useFixture()
    const { arrive } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    await onWatchlist(fixture, 'iara', SAL)
    await onWatchlist(fixture, 'teo', SAL)

    const due = await arrive()

    expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
      bruno: 'Está na lista de Iara e Teo e na da Casa',
      iara: 'Está na sua lista, na de Teo e na da Casa',
      teo: 'Está na sua lista, na de Iara e na da Casa',
    })
  })
})
