import { expect, test } from 'vite-plus/test'
import { finderClient, type ShelfData } from '@filmes/finder/client'
import { shelfRows } from '@filmes/finder/home'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, withRecordings } from '../../test/finder'

// The home's Estreias de séries (#4087) as the installed apps read them.

/** A device paired in the Casa whose server has TMDB's recorded lists. */
async function device(fixture: Fixture) {
  const { api, deviceToken } = await pairedDevice(withRecordings(fixture))
  return async (action: string, body: object = {}) =>
    (await api(action, deviceToken, body)).json() as Promise<unknown>
}

test('the phone and the TV have the row after the Lançamentos, each season said', async () => {
  const request = await device(useFixture())
  const shelf = await finderClient(request).shelf('bruno')
  const rows = shelfRows(shelf!, 'Bruno')
  const keys = rows.map(({ key }) => key)
  expect(keys.indexOf('estreias')).toBe(keys.indexOf('lancamentos') + 1)
  expect(rows.find(({ key }) => key === 'estreias')).toMatchObject({
    title: 'Estreias de séries',
    films: [
      { id: 'tt9408203', kind: 'show' },
      { id: 'tt9408201', kind: 'show' },
      { id: 'tt9050701', kind: 'show', newSeason: 4 },
    ],
  })
  const releases = rows.find(({ key }) => key === 'lancamentos')!
  for (const film of releases.films) expect(film.kind).not.toBe('show')
})

/** What the app 1.2.0-beta.60 made of `prateleiras`: a copy of its
 * `client.ts` and `home.ts`, so it never follows this repository's. */
function readByBeta60(answer: { shelves: ShelfData[] }) {
  const { shelves } = answer
  const shelf = shelves.find((row) => row.films.length > 0)
  const series = shelves.find((row) => row.films[0]?.kind === 'show')
  const ORDER = ['para-voce', '*', 'da-sua-lista', 'lancamentos', 'aposta']
  const rank = (slug = '') => {
    if (slug === 'series') return ORDER.length
    const at = ORDER.indexOf(slug)
    return at < 0 ? ORDER.indexOf('*') : at
  }
  const home = shelves as (ShelfData & { slug: string })[]
  return {
    shelf,
    series,
    rows: home
      .toSorted((a, b) => rank(a.slug) - rank(b.slug))
      .filter((row) => row.films.length > 0),
  }
}

test('an app from before the row has every row it had, and opens the new one’s cards as shows', async () => {
  const request = await device(useFixture())
  const answer = (await request('prateleiras', { person: 'bruno' })) as {
    shelves: (ShelfData & { slug: string })[]
  }
  const without = {
    ...answer,
    shelves: answer.shelves.filter((row) => row.slug !== 'estreias'),
  }
  const [now, before] = [readByBeta60(answer), readByBeta60(without)]
  expect(now.shelf).toEqual(before.shelf)
  expect(now.series).toEqual(before.series)
  expect(now.series).toMatchObject({ slug: 'series' })
  expect(now.rows.filter((row) => row.slug !== 'estreias')).toEqual(before.rows)
  expect(now.rows[0]?.slug).toBe('para-voce')

  const cards = now.rows.find((row) => row.slug === 'estreias')!.films
  expect(cards.length).toBeGreaterThan(0)
  // What a card of the app needs, and the title's own page.
  for (const { id, title, kind } of cards) {
    expect([typeof title, kind]).toEqual(['string', 'show'])
    const page = await request('titulo', { person: 'bruno', film: id })
    expect(page).toHaveProperty('header')
  }
})
