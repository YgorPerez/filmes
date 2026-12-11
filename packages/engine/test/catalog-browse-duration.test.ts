// The Galeria's duration (#1639): the maximum keeps a title with no
// duration out, as the Duração máxima does; the minimum keeps it in, as
// the Duração mínima does; a Série de TV's is its episodes' (#512).
import { expect, test } from 'vite-plus/test'
import { browseCatalog, browseCount } from '../src/index.ts'
import type { BrowseRequest } from '../src/index.ts'
import { useFixture } from './fixture.ts'

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string } }).error

const ids = async (
  fixture: ReturnType<typeof useFixture>,
  request: BrowseRequest,
) =>
  (
    await fixture.ok(browseCatalog({ ...request, sort: 'title', limit: 60 }))
  ).films
    .map((film) => film.id)
    .sort()

test('a maximum keeps the films up to it and leaves out the film with no duration', async () => {
  const fixture = useFixture()

  const short = await ids(fixture, { maxDuration: 95 })

  // Curta da Madrugada lasts 88, O Último Bonde 95; Ficha Vazia and Rolo
  // Perdido have no duration.
  expect(short).toContain('tt9000106')
  expect(short).toContain('tt9000202')
  expect(short).not.toContain('tt9000201')
  expect(short).not.toContain('tt9055802')
  expect(short).not.toContain('tt9061001')
})

test('a minimum keeps the film with no duration', async () => {
  const fixture = useFixture()

  const long = await ids(fixture, { minDuration: 300 })

  expect(long).toEqual(['tt9055802', 'tt9061001'])
})

test("a show's duration is its episodes': the IMDb runtime, else their median", async () => {
  const fixture = useFixture()

  // Estação Norte has no IMDb runtime and episodes of 29, 30 and 31;
  // Vila Serena's is 45, O Vale Calado's 55.
  expect(await ids(fixture, { kind: 'show', maxDuration: 30 })).toEqual([
    'tt9050703',
  ])
  expect(await ids(fixture, { kind: 'show', minDuration: 31 })).toEqual([
    'tt9050701',
    'tt9050702',
  ])
})

test('the count reads the same duration, and a duration under a minute is refused', async () => {
  const fixture = useFixture()

  const all = await fixture.ok(browseCount({}))
  const short = await fixture.ok(browseCount({ maxDuration: 95 }))
  expect(short.total).toBe((await ids(fixture, { maxDuration: 95 })).length)
  expect(short.total).toBeLessThan(all.total)
  expect(errorOf(await fixture.run(browseCount({ minDuration: 0 }))).code).toBe(
    'invalid_usage',
  )
})
