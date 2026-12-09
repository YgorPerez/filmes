// The film page (#472) on the real engine fixture: the logged-in Dono's
// own part, and an id out of the Catálogo; Onde assistir (#990).
import { makeEngine } from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { RECORDINGS } from '../../../packages/engine/test/sources/support.ts'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { filmPageFor, friendsWatchedFor, watchProvidersFor } from './film-page'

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

it('gives the film with the Dono’s own Nota, and unknown out of the Catálogo', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (run) => {
    const page = await filmPageFor(run, 'tt9000101', 'bruno')
    const unknown = await filmPageFor(run, 'tt0000000', 'bruno')

    expect(page).toMatchObject({
      title: 'O Farol de Areia',
      viewer: { person: 'bruno', rating: { text: '10' } },
    })
    expect(unknown).toBe('unknown')
  })
})

it('with nobody logged in, gives the Catálogo’s part and nothing of a Pessoa (#1175)', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (run) => {
    const page = await filmPageFor(run, 'tt9000101', null)
    const unknown = await filmPageFor(run, 'tt0000000', null)

    expect(page).toMatchObject({ title: 'O Farol de Areia', viewer: null })
    // Bruno rated it 10: neither he nor his Nota is anywhere on the page.
    expect(JSON.stringify(page)).not.toMatch(/bruno|Bruno/)
    expect(unknown).toBe('unknown')
  })
})

it('an engine that cannot run is null, and the error is logged', async () => {
  const fixture = useFixture()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const page = await withEngine(
      { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
      (run) => filmPageFor(run, 'tt9000101', 'bruno'),
    )

    expect(page).toBeNull()
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
  }
})

it('gives the friends who watched the film, and null when the engine fails', async () => {
  const fixture = useFixture()
  const friends = await withEngine(fixture.vars, (run) =>
    friendsWatchedFor(run, 'tt9000101', 'bruno'),
  )
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const failed = await withEngine(
      { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
      (run) => friendsWatchedFor(run, 'tt9000101', 'bruno'),
    )

    expect(friends).toEqual({ film: 'tt9000101', friends: [], average: null })
    expect(failed).toBeNull()
  } finally {
    log.mockRestore()
  }
})

it('gives where to watch the film, and null out of the Catálogo', async () => {
  const fixture = useFixture()
  const tmdb = {
    ...fixture.vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  }
  await withEngine(tmdb, async (run) => {
    const providers = await watchProvidersFor(run, 'tt9000104')
    expect(providers?.flatrate.map((p) => p.name)).toEqual([
      'Netflix',
      'Claro video',
    ])
    expect(await watchProvidersFor(run, 'tt0000000')).toBeNull()
  })
})

it('gives no place to watch without TMDB', async () => {
  const fixture = useFixture()
  await withEngine(
    { ...fixture.vars, FILMES_TMDB_CHAVE: undefined },
    async (run) => {
      expect(await watchProvidersFor(run, 'tt9000104')).toBeNull()
    },
  )
})
