// Coleção da Casa (#656): the films a Casa owns on disc or as a file, and
// Só o que temos passing them even with no offer in Brazil. Recorded TMDB
// offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix;
// Sal e Ferrugem and Noite de Estreia have no Brazilian offer.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  addToCollection,
  billboardModel,
  deleteHousehold,
  editSessionRequest,
  householdCollection,
  recommendSession,
  removeFromCollection,
  sessionRequestEditDraft,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }
const CASA = 'casa-do-bruno'
const NETFLIX = 8
const SAL = 'tt9000105' // Sal e Ferrugem, no offer in Brazil
const NOITE = 'tt9000203' // Noite de Estreia, no offer in Brazil

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

const add = (fixture: Fixture, film: string, format: 'disc' | 'file') =>
  fixture.ok(
    addToCollection({ household: CASA, film, format }),
    undefined,
    AS_BRUNO,
  )

describe('the Coleção', () => {
  test('starts empty, takes films with their format, in the order added', async () => {
    const fixture = useFixture()
    expect(
      await fixture.ok(
        householdCollection({ household: CASA }),
        undefined,
        AS_BRUNO,
      ),
    ).toEqual({ household: CASA, films: [] })

    await add(fixture, SAL, 'disc')
    const out = await add(fixture, NOITE, 'file')

    expect(out).toEqual({
      household: CASA,
      films: [
        { film: SAL, title: 'Sal e Ferrugem', year: 2023, format: 'disc' },
        { film: NOITE, title: 'Noite de Estreia', year: 2022, format: 'file' },
      ],
    })
    expect(
      JSON.parse(
        readFileSync(
          join(fixture.data, 'household-collections', `${CASA}.json`),
          'utf8',
        ),
      ),
    ).toEqual([
      { film: SAL, format: 'disc' },
      { film: NOITE, format: 'file' },
    ])
  })

  test('adding a film it has changes the format in place', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')
    await add(fixture, NOITE, 'disc')

    const out = await add(fixture, SAL, 'file')

    expect(out.films.map((f) => [f.film, f.format])).toEqual([
      [SAL, 'file'],
      [NOITE, 'disc'],
    ])
  })

  test('removing the last film takes the file out', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    const out = await fixture.ok(
      removeFromCollection({ household: CASA, film: SAL }),
      undefined,
      AS_BRUNO,
    )

    expect(out.films).toEqual([])
    expect(
      existsSync(join(fixture.data, 'household-collections', `${CASA}.json`)),
    ).toBe(false)
  })

  test('refuses a film outside the Catálogo, a bad id and an unknown format', async () => {
    const fixture = useFixture()
    expect(
      await errorOf(
        fixture.run(
          addToCollection({
            household: CASA,
            film: 'tt0000001',
            format: 'disc',
          }),
          undefined,
          AS_BRUNO,
        ),
      ),
    ).toMatchObject({ code: 'unknown_target' })
    expect(
      await errorOf(
        fixture.run(
          addToCollection({ household: CASA, film: 'Sal', format: 'disc' }),
          undefined,
          AS_BRUNO,
        ),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await errorOf(
        fixture.run(
          addToCollection({
            household: CASA,
            film: SAL,
            format: 'vhs' as 'disc',
          }),
          undefined,
          AS_BRUNO,
        ),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
  })

  test('to a Dono outside the Casa it does not exist', async () => {
    const fixture = useFixture()
    expect(
      await errorOf(
        fixture.run(
          householdCollection({ household: CASA }),
          undefined,
          AS_VERA,
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
    expect(
      await errorOf(
        fixture.run(
          addToCollection({ household: CASA, film: SAL, format: 'disc' }),
          undefined,
          AS_VERA,
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
  })

  test('goes with the Casa when it is deleted', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    await fixture.ok(deleteHousehold({ household: CASA }), undefined, AS_BRUNO)

    expect(
      existsSync(join(fixture.data, 'household-collections', `${CASA}.json`)),
    ).toBe(false)
  })
})

describe('Só o que temos with the Coleção', () => {
  const open = (
    fixture: Fixture,
    request: RecommendSessionRequest,
    vars: Record<string, string | undefined> = TMDB,
  ) => fixture.ok(recommendSession({ count: 100, ...request }), vars, AS_BRUNO)

  test('a film in the Coleção passes with no offer, with its line; removed, it leaves', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    const out = await open(fixture, {
      attendees: ['bruno'],
      onlyOurs: { services: [NETFLIX], household: CASA },
    })

    expect(out.films.map((f) => f.title).sort()).toEqual([
      'As Horas Lentas',
      'Sal e Ferrugem',
    ])
    const sal = out.films.find((f) => f.id === SAL)
    expect(sal?.filmLines.map((l) => l.text)).toContain('na coleção da Casa')
    expect(out.constraints['only_ours']).toMatchObject({
      services: [NETFLIX],
      household: CASA,
    })

    await fixture.ok(
      removeFromCollection({ household: CASA, film: SAL }),
      undefined,
      AS_BRUNO,
    )
    const after = await open(fixture, {
      attendees: ['bruno'],
      onlyOurs: { services: [NETFLIX], household: CASA },
    })
    expect(after.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
  })

  test('with no services, only the Coleção stays, even without the TMDB key', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    const out = await open(
      fixture,
      { attendees: ['bruno'], onlyOurs: { household: CASA } },
      NO_TMDB,
    )

    expect(out.films.map((f) => f.title)).toEqual(['Sal e Ferrugem'])
    expect(out.warnings.join(' ')).not.toContain('Só o que temos não vale')
  })

  test('a Session from the Casa takes its Coleção, and a refazer keeps it', async () => {
    const fixture = useFixture()
    await add(fixture, NOITE, 'file')

    const opened = await open(fixture, {
      attendees: [],
      household: CASA,
      onlyOurs: { services: [NETFLIX] },
      count: 5,
    })
    expect(opened.films.map((f) => f.title).sort()).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
    ])
    // The Cartaz says so on the film the Coleção let in, and only there.
    const cartaz = await fixture.ok(
      billboardModel({ session: opened.session.id }),
      TMDB,
      AS_BRUNO,
    )
    expect(
      cartaz.films
        .map((f) => [f.title, f.collection ?? null])
        .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual([
      ['As Horas Lentas', null],
      ['Noite de Estreia', 'na coleção da Casa'],
    ])

    const redone = await open(fixture, {
      attendees: ['bruno', 'iara', 'teo'],
      session: opened.session.id,
      count: 5,
    })
    expect(redone.constraints['only_ours']).toMatchObject({
      services: [NETFLIX],
      household: CASA,
    })
    expect(redone.films.map((f) => f.title).sort()).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
    ])
  })

  test('"só o que temos" in a Casa with only a Coleção, and Editar o pedido keeps it', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')
    const opened = await open(fixture, {
      attendees: [],
      household: CASA,
      onlyOurs: {},
      count: 5,
    })
    expect(opened.films.map((f) => f.title)).toEqual(['Sal e Ferrugem'])
    const id = opened.session.id

    const draft = await fixture.ok(sessionRequestEditDraft(id))
    expect(draft.onlyOurs).toEqual({ services: [], household: CASA })
    const kept = await fixture.ok(editSessionRequest(id, draft), TMDB, AS_BRUNO)
    expect(kept.films.map((f) => f.title)).toEqual(['Sal e Ferrugem'])
  })

  test('the Coleção of a Casa she is not in counts for nothing', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    expect(
      await errorOf(
        fixture.run(
          recommendSession({
            attendees: ['vera'],
            onlyOurs: { household: CASA },
          }),
          TMDB,
          AS_VERA,
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
  })
})
