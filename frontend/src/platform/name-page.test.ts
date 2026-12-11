// The name page (#474) on the real engine fixture: the logged-in Dono's
// own part, and an id out of the Catálogo; the shelves' posters (#1368).
import { makeEngine } from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { namePageFor, nameReadFor } from './name-page'

const withEngine = async <A>(
  vars: Record<string, string | undefined>,
  task: (run: ReturnType<typeof makeEngine>['run']) => Promise<A>,
) => {
  const engine = makeEngine(vars)
  try {
    return await task(engine.run)
  } finally {
    await engine.dispose()
  }
}

it('gives the name with the Dono’s marks, and unknown out of the Catálogo', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (run) => {
    const page = await namePageFor(run, 'Q9000001', 'bruno')
    const unknown = await namePageFor(run, 'Q0000000', 'bruno')

    expect(page).toMatchObject({
      name: 'Helena Prado',
      viewer: { person: 'bruno' },
    })
    expect(unknown).toBe('unknown')
  })
})

it('gives the Catálogo’s part alone with nobody logged in (#1633)', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (run) => {
    const page = await namePageFor(run, 'Q9000001', null)

    if (page === 'unknown' || page === null) throw new Error('no page')
    expect(page).toMatchObject({ name: 'Helena Prado', viewer: null })
    const films = page.roles.flatMap((role) => role.films)
    expect(films.length).toBeGreaterThan(0)
    expect(films.every((film) => film.viewer === null)).toBe(true)
  })
})

it('an engine that cannot run is null, and the error is logged', async () => {
  const fixture = useFixture()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const page = await withEngine(
      { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
      (run) => namePageFor(run, 'Q9000001', 'bruno'),
    )

    expect(page).toBeNull()
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
  }
})

it('asks the poster of each film its shelves show, and none for an unknown id (#1368)', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (run) => {
    const read = await nameReadFor(run, 'Q9000001', 'bruno')
    const unknown = await nameReadFor(run, 'Q0000000', 'bruno')

    expect(unknown).toBe('unknown')
    if (read === 'unknown' || read.page === null) throw new Error('no page')
    const shown = new Set(
      read.page.roles.flatMap((role) =>
        role.films.slice(0, 6).map((f) => f.id),
      ),
    )
    expect(new Set(Object.keys(read.covers))).toEqual(shown)
  })
})
