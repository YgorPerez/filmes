// The Galeria's row of service logos (#1177) on the engine fixture and
// TMDB's recorded list of Brazil: the first Casa's Serviços, or the 12 most
// common when no Casa has any; no row without the list.
import { execFileSync } from 'node:child_process'
import { makeEngine, setHouseholdServices, type Engine } from '@filmes/engine'
import { expect, it, onTestFinished } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support.ts'
import { galleryPage } from './gallery'
import { galleryServiceRow, withRowServices } from './gallery-services'

function engineOf(fixture: Fixture, key = true): Engine {
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_GRAVACOES: RECORDINGS,
    ...(key && { FILMES_TMDB_CHAVE: 'x' }),
  })
  onTestFinished(() => engine.dispose())
  return engine
}

/** The fixture's filmes-dados as a git repository, so a Casa can be
 * written. */
const commitData = (fixture: Fixture) =>
  execFileSync(
    'sh',
    [
      '-c',
      'git init -q -b master && git add -A && ' +
        'git -c user.name=fixture -c user.email=fixture@example.org commit -qm initial',
    ],
    { cwd: fixture.data },
  )

it('with no Serviço in her Casas, shows the 12 most common of Brazil', async () => {
  const row = await galleryServiceRow(engineOf(useFixture()), 'bruno')

  expect(row).toHaveLength(12)
  expect(row.slice(0, 3).map((s) => [s.id, s.name])).toEqual([
    [8, 'Netflix'],
    [119, 'Amazon Prime Video'],
    [337, 'Disney+'],
  ])
  expect(row[0]?.logo).toMatch(/^https:\/\/image\.tmdb\.org\//)
})

it('shows the Serviços of her Casa, in the Casa’s order', async () => {
  const fixture = useFixture()
  commitData(fixture)
  const engine = engineOf(fixture)
  const set = await engine.run(
    setHouseholdServices({ household: 'casa-do-bruno', services: [1899, 8] }),
    { owner: 'bruno' },
  )
  expect(set.exitCode).toBe(0)

  const row = await galleryServiceRow(engine, 'bruno')

  expect(row.map((s) => s.name)).toEqual(['Max', 'Netflix'])
})

it('has no row without TMDB’s list', async () => {
  const row = await galleryServiceRow(engineOf(useFixture(), false), 'bruno')

  expect(row).toEqual([])
})

it('comes with the first page only', async () => {
  const engine = engineOf(useFixture())

  const first = await galleryPage(engine, 'bruno', {})
  const second = await galleryPage(
    engine,
    'bruno',
    {},
    {
      cursor: first?.next ?? undefined,
    },
  )

  expect(first?.options?.serviceRow).toHaveLength(12)
  expect(second?.options).toBeUndefined()
})

it('names a logo’s service for the sheet and the chips, each service once', () => {
  const services = withRowServices(
    [{ id: 8, name: 'Netflix' }],
    [
      { id: 8, name: 'Netflix', logo: null },
      { id: 47, name: 'Looke', logo: null },
    ],
  )

  expect(services).toEqual([
    { id: 8, name: 'Netflix' },
    { id: 47, name: 'Looke' },
  ])
})
