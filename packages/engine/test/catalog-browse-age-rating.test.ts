// The Galeria's ClassInd filter (#1102): "Classificação até" keeps the films
// whose rating, by the stored part of the `child` chain, is at most the
// badge. ClassInd beats every other system; else the highest of the others
// holds; a film with no rating the table takes, or an IMDb adult, is out.
import { expect, test } from 'vite-plus/test'
import { browseCatalog, browseCount } from '../src/index.ts'
import { useFixture } from './fixture.ts'

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string } }).error

const sortedIds = async (
  fixture: ReturnType<typeof useFixture>,
  maxAgeRating: 'L' | '10' | '12' | '14' | '16' | '18',
) =>
  (
    await fixture.ok(browseCatalog({ maxAgeRating, sort: 'title', limit: 60 }))
  ).films
    .map((film) => film.id)
    .sort()

test('up to L keeps the films rated L, a free label that counts as none leaves the other system', async () => {
  const fixture = useFixture()

  // tt9000101 is ClassInd L; tt9000102 is Kijkwijzer AL (the CNC's "tous
  // publics" counts as no information).
  expect(await sortedIds(fixture, 'L')).toEqual(['tt9000101', 'tt9000102'])
})

test('up to 12: ClassInd beats a stricter MPA, and a 6 or a 7 passes under 10', async () => {
  const fixture = useFixture()

  expect(await sortedIds(fixture, '10')).toEqual([
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000403',
    'tt9000503',
  ])
  // tt9000104 is ClassInd 12 over an MPA R; tt9000105 is PG and 12A, the
  // highest holding; tt9000202 is the CNC's -12.
  expect(await sortedIds(fixture, '12')).toEqual([
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000104',
    'tt9000105',
    'tt9000202',
    'tt9000403',
    'tt9000503',
  ])
})

test('up to 14 lets ClassInd 14 and PG-13 in, not an R; a film with no rating is out', async () => {
  const fixture = useFixture()

  const ids = await sortedIds(fixture, '14')

  expect(ids).toContain('tt9055801')
  expect(ids).toContain('tt9000303')
  expect(ids).not.toContain('tt9000401')
  // EIRIN's G is no information: no rating, so out.
  expect(ids).not.toContain('tt9000203')
  expect(ids).toHaveLength(10)
})

test('the count reads the same filter', async () => {
  const fixture = useFixture()

  expect(await fixture.ok(browseCount({ maxAgeRating: '12' }))).toEqual({
    total: 8,
  })
})

test('a badge off the ClassInd scale fails', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    browseCatalog({ maxAgeRating: '13' as 'L' }),
  )

  expect(errorOf(outcome).code).toBe('invalid_usage')
})
