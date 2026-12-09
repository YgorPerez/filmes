// Where the Dica is (#1179): some services, or a Casa's Serviços and
// Coleção, by the Só o que temos rule. The TMDB offers are the recorded
// ones of only-ours.test.ts: As Horas Lentas is on Netflix.

import { describe, expect, test } from 'vite-plus/test'
import { addToCollection, recommend, tip } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const BRUNO = { owner: 'bruno' }

const top = async (
  fixture: Fixture,
  request: Parameters<typeof recommend>[0],
) => (await fixture.ok(recommend(request))).films.map((f) => f.id)

describe('where the Dica is', () => {
  test('only a film on one of the services comes', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(
      tip({ person: 'dono', services: [NETFLIX] }),
      TMDB,
    )
    const other = await fixture.ok(
      tip({ person: 'dono', services: [NETFLIX], after: [out.film!.id] }),
      TMDB,
    )

    expect(out.film?.title).toBe('As Horas Lentas')
    expect(out.left).toBe(0)
    expect(other.film).toBeNull()
  })

  test("a Casa's Coleção counts, and a Casa with nothing gives no film", async () => {
    const fixture = useFixture()
    const none = await fixture.ok(
      tip({ person: 'bruno', household: 'casa-do-bruno' }),
      undefined,
      BRUNO,
    )
    const [film] = await top(fixture, {
      attendees: ['bruno'],
      count: 1,
      unseen: true,
    })
    await fixture.ok(
      addToCollection({
        household: 'casa-do-bruno',
        film: film!,
        format: 'disc',
      }),
      undefined,
      BRUNO,
    )

    const owned = await fixture.ok(
      tip({ person: 'bruno', household: 'casa-do-bruno' }),
      undefined,
      BRUNO,
    )

    expect(none.film).toBeNull()
    expect(owned.film?.id).toBe(film)
  })
})

describe('whose Casa the Dica reads', () => {
  test('a Casa she is not in does not exist, and a Casa with services is refused', async () => {
    const fixture = useFixture()

    const stranger = await fixture.run(
      tip({ person: 'vera', household: 'casa-do-bruno' }),
      undefined,
      { owner: 'vera' },
    )
    const both = await fixture.run(
      tip({ person: 'bruno', household: 'casa-do-bruno', services: [8] }),
      undefined,
      BRUNO,
    )

    expect(stranger).toMatchObject({
      output: { error: { code: 'unknown_household' } },
    })
    expect(both).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
  })
})
