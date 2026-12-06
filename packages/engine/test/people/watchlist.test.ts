// The Lista do filmes (#564): the Watchlist kept in filmes, in the
// Pessoa's file. Teo has no Nota, so his only Evidence on Jardim Suspenso
// (tt9000301) is what his lists give.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  personSeen,
  personWatchlistOf,
  watchlistAdd,
  watchlistRemove,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { engineRecommendation, film } from '../recommendation/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const JARDIM = 'tt9000301'

const letterboxdWatchlist = (rows: string) =>
  zipOf([['watchlist.csv', `Date,Name,Year,Letterboxd URI\n${rows}`]])

const importLetterboxdZip = (fixture: Fixture, content: Uint8Array) =>
  fixture.ok(
    importLetterboxd({
      person: 'teo',
      original: 'letterboxd-teo.zip',
      content,
      author: AUTHOR,
    }),
  )

const ON_LETTERBOXD = '2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n'

/** Teo's Evidence on Jardim Suspenso, alone in the round. */
const teoOnJardim = async (fixture: Fixture) =>
  film(
    await engineRecommendation(fixture, { attendees: ['teo'], count: 50 }),
    'Jardim Suspenso',
  ).evidence['teo']

const texts = async (fixture: Fixture) =>
  (await teoOnJardim(fixture))?.map((e) => e.text)

describe('the Lista do filmes', () => {
  test('a film she added is a moderate Declarado in favour, from filmes', async () => {
    const fixture = useFixture()

    const added = await fixture.ok(
      watchlistAdd({ person: 'teo', film: JARDIM, author: AUTHOR }),
    )

    expect(added).toMatchObject({
      person: 'teo',
      new: true,
      entry: {
        film: JARDIM,
        label: 'Jardim Suspenso',
        date: '2026-11-20',
        addedBy: 'teo',
      },
    })
    const lines = await teoOnJardim(fixture)
    expect(lines).toHaveLength(1)
    expect(lines?.[0]).toMatchObject({
      text: 'está na sua lista do filmes',
      source: 'filmes',
      date: '2026-11-20',
      strength: 'moderate',
      kind: 'stated',
      contribution: 0.6,
    })
    expect(lines?.[0]?.factId).toMatch(/^filmes:/)
  })

  test('the entry goes in her file, with the date and who added it', async () => {
    const fixture = useFixture()

    await fixture.ok(
      watchlistAdd({ person: 'teo', film: JARDIM, addedBy: 'vera' }),
    )

    const file = readFileSync(join(fixture.data, 'people/teo.md'), 'utf8')
    expect(file).toContain(
      "watchlist:\n- {film: tt9000301, label: Jardim Suspenso, date: '2026-11-20', added_by: vera}\n",
    )
  })

  test('added by someone else, the line does not say hers', async () => {
    const fixture = useFixture()
    await fixture.ok(
      watchlistAdd({ person: 'teo', film: JARDIM, addedBy: 'vera' }),
    )

    const lines = await teoOnJardim(fixture)
    expect(lines?.[0]).toMatchObject({
      text: 'está na lista do filmes',
      source: 'filmes, por Vera',
    })
  })

  test('adding it again changes nothing', async () => {
    const fixture = useFixture()
    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))

    const again = await fixture.ok(
      watchlistAdd({ person: 'teo', film: JARDIM, date: '2026-11-21' }),
    )

    expect(again).toMatchObject({ new: false, entry: { date: '2026-11-20' } })
  })

  test('removing it takes the Evidence away', async () => {
    const fixture = useFixture()
    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))

    const removed = await fixture.ok(
      watchlistRemove({ person: 'teo', film: JARDIM, author: AUTHOR }),
    )

    expect(removed).toMatchObject({ person: 'teo', entry: { film: JARDIM } })
    expect(await texts(fixture)).toEqual(['sem fato'])
    const file = readFileSync(join(fixture.data, 'people/teo.md'), 'utf8')
    expect(file).not.toContain('watchlist:')
  })

  test('a Já visto of the film wins', async () => {
    const fixture = useFixture()
    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
    await fixture.ok(personSeen({ person: 'teo', film: JARDIM }))

    expect(await texts(fixture)).toEqual(['já viu'])
  })

  test('a newer Letterboxd import does not remove the filmes entry', async () => {
    const fixture = useFixture()
    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
    await importLetterboxdZip(fixture, letterboxdWatchlist(''))

    expect(await texts(fixture)).toEqual(['está na sua lista do filmes'])
  })

  test('on both lists, one Evidence: the latest entry', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdWatchlist(ON_LETTERBOXD))
    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))

    expect(await texts(fixture)).toEqual(['está na sua lista do filmes'])
  })

  test('an imported entry is removed at its service, not in filmes', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdWatchlist(ON_LETTERBOXD))

    const outcome = await fixture.run(
      watchlistRemove({ person: 'teo', film: JARDIM }),
    )

    expect(outcome.output).toEqual({
      error: {
        code: 'invalid_usage',
        reason: 'imported_watchlist',
        message:
          'Jardim Suspenso está na lista do Letterboxd: tire o filme de lá',
      },
    })
  })

  test('a film on no list of hers is unknown_watchlist', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      watchlistRemove({ person: 'teo', film: JARDIM }),
    )

    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_watchlist' },
    })
  })

  test('only a film goes on the list', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      watchlistAdd({ person: 'teo', film: 'Q9000018' }),
    )

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

describe('the Galeria’s mark of her lists (#566)', () => {
  test('says which list has each film: hers in filmes first', async () => {
    const fixture = useFixture()
    const marks = () =>
      fixture.ok(
        personWatchlistOf({
          person: 'teo',
          films: [JARDIM, 'tt9000601', JARDIM],
        }),
      )
    expect(await marks()).toEqual({})

    await importLetterboxdZip(fixture, letterboxdWatchlist(ON_LETTERBOXD))
    expect(await marks()).toEqual({ [JARDIM]: 'Letterboxd' })

    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
    expect(await marks()).toEqual({ [JARDIM]: 'filmes' })
    expect(
      await fixture.ok(personWatchlistOf({ person: 'teo', films: [] })),
    ).toEqual({})
  })
})
