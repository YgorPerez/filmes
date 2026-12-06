// The Prateleiras [shelves] (#653): what one Pessoa can browse outside a
// Session, each a Recomendação with her alone as Presente and `unseen` on.
// Bruno has Notas (the fixture's LEIAME), so each of them is a Já visto of
// his; Teo's watchlist comes from a Letterboxd import, as in
// watchlist.test.ts.

import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  makeEngine,
  recommend,
  recommendSession,
  shelves,
  type Shelf,
  type Shelves,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { weightsWith } from './support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const shelvesOf = async (fixture: Fixture, person: string) =>
  JSON.parse(JSON.stringify(await fixture.ok(shelves({ person })))) as Shelves

const shelf = (out: Shelves, key: string, mood?: string): Shelf | undefined =>
  out.shelves.find(
    (s) => s.key === key && (mood === undefined || s.mood === mood),
  )

const ids = (s: Shelf | undefined) => s?.films.map((film) => film.id) ?? []

/** The films her "já viu" weighs against, in a round without `unseen`. */
const seenBy = async (fixture: Fixture, person: string) => {
  const all = await fixture.ok(recommend({ attendees: [person], count: 500 }))
  return new Set(
    all.films
      .filter((f) => f.evidence[person]?.some((e) => e.text === 'já viu'))
      .map((f) => f.id),
  )
}

describe('the shelves', () => {
  test('Para você has up to 12 films, none of her Já vistos', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const seen = await seenBy(fixture, 'bruno')

    const forYou = shelf(out, 'for_you')

    expect(out.person).toBe('bruno')
    expect(forYou?.title).toBe('Para você')
    expect(forYou?.films.length).toBe(12)
    expect(seen.size).toBeGreaterThan(0)
    expect(ids(forYou).filter((id) => seen.has(id))).toEqual([])
  })

  test('Para você is the plain Regra order with her alone and unseen', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const plain = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 12, unseen: true }),
    )

    expect(ids(shelf(out, 'for_you'))).toEqual(plain.films.map((f) => f.id))
  })

  test('with no Session, the Clima shelves are leve, tenso and pra pensar', async () => {
    const out = await shelvesOf(useFixture(), 'bruno')

    expect(
      out.shelves.filter((s) => s.key === 'mood').map((s) => s.mood),
    ).toEqual(expect.arrayContaining(['leve']))
    for (const s of out.shelves.filter((s) => s.key === 'mood'))
      expect(['leve', 'tenso', 'pra pensar']).toContain(s.mood)
  })

  test('a Clima shelf only has films that sustain the Clima', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const leve = shelf(out, 'mood', 'leve')
    const sustain = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 500, onlyMoods: ['leve'] }),
    )

    expect(leve?.title).toBe('Leve')
    expect(ids(leve)).toContain('tt9001101') // Dia de Feira, "feel-good"
    const allowed = new Set(sustain.films.map((f) => f.id))
    expect(ids(leve).filter((id) => !allowed.has(id))).toEqual([])
  })

  test('her most frequent Climas in her last Sessions come first', async () => {
    const fixture = useFixture()
    for (const moods of [['pra rir'], ['pra rir', 'leve'], ['leve'], ['leve']])
      await fixture.ok(
        recommendSession({ attendees: ['dono'], count: 3, moods }),
      )

    const out = await shelvesOf(fixture, 'bruno')
    const moods = out.shelves.filter((s) => s.key === 'mood').map((s) => s.mood)

    // leve (3), pra rir (2), then the first fallback not taken (tenso),
    // left out when no film of the fixture sustains it.
    expect(moods.slice(0, 2)).toEqual(['leve', 'pra rir'])
    expect(moods.slice(2).every((m) => m === 'tenso')).toBe(true)
  })

  test('Da sua lista only has her watchlist', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd-teo.zip',
        content: zipOf([
          [
            'watchlist.csv',
            'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n',
          ],
        ]),
        author: AUTHOR,
      }),
    )

    const out = await shelvesOf(fixture, 'teo')

    expect(shelf(out, 'watchlist')?.title).toBe('Da sua lista')
    expect(ids(shelf(out, 'watchlist'))).toEqual(['tt9000301'])
    // Bruno has no watchlist: no shelf.
    expect(shelf(await shelvesOf(fixture, 'bruno'), 'watchlist')).toBe(
      undefined,
    )
  })

  test('Aposta has the films that may be the Aposta, by Nota prevista', async () => {
    const fixture = useFixture()
    // Bruno's taste neighbours on, as in bet.test.ts: Pequenos Milagres
    // (601) is his one film with a good Nota prevista and no Fact.
    const vars = weightsWith(
      fixture,
      'k = 50\nmin_shared = 10',
      'k = 3\nmin_shared = 5',
    )
    const out = JSON.parse(
      JSON.stringify(await fixture.ok(shelves({ person: 'bruno' }), vars)),
    ) as Shelves

    const bets = shelf(out, 'bet')

    expect(bets?.title).toBe('Aposta')
    expect(ids(bets)).toEqual(['tt9000601'])
    expect(bets?.films[0]?.predictedRating?.['bruno']?.value).toBeGreaterThan(8)
    // Without taste neighbours, no Aposta: no shelf.
    expect(shelf(await shelvesOf(fixture, 'bruno'), 'bet')).toBe(undefined)
  })

  test('her Vetos hold', async () => {
    const fixture = useFixture()
    const withVeto = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 500, unseen: true }),
    )
    const out = await shelvesOf(fixture, 'bruno')

    const allowed = new Set(withVeto.films.map((f) => f.id))
    for (const s of out.shelves)
      expect(ids(s).filter((id) => !allowed.has(id))).toEqual([])
  })

  test('cached for the day: a second call on the same engine gives the same shelves', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const first = await engine.run(shelves({ person: 'bruno' }))
      const second = await engine.run(shelves({ person: 'bruno' }))
      expect(first.exitCode).toBe(0)
      expect(second.output).toBe(first.output)
      const other = await engine.run(shelves({ person: 'teo' }))
      expect(other.output).not.toBe(first.output)
    } finally {
      await engine.dispose()
    }
  })

  test('an unknown Pessoa is an error', async () => {
    const outcome = await useFixture().run(shelves({ person: 'ninguem' }))

    expect(outcome.exitCode).not.toBe(0)
  })
})
