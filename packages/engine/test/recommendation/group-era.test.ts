// Época do grupo (#536): a film older than what the Presentes usually see
// loses `[era] weight` from the Regra's score, with a film line. The floor
// is the 10th percentile of the years of the films they have a Nota or a
// Já visto for, or 1970 with fewer than `min_films` of them. A year
// Restrição replaces it. See the fixture's LEIAME: the `tt90536NN` films
// have 900 votes, Candidatos only with `min_votes` lowered.

import { expect, test } from 'vite-plus/test'
import type { Recommendation, RecommendRequest } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles, weightsWith } from './support.ts'

const CLASSIC = 'Sinfonia de Outrora' // 1950
const RECENT = 'Estação Central' // 2005
const LINE = 'mais antigo do que o grupo costuma ver'

const ranked = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
  more: ReadonlyArray<readonly [string, string]> = [],
) =>
  engineRecommendation(
    fixture,
    { attendees: ['bruno'], count: 200, ...request },
    weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900', more),
  )

const linesOf = (out: Recommendation, title: string) =>
  out.films.find((f) => f.title === title)?.filmLines.map((l) => l.text) ?? []

const before = (out: Recommendation, a: string, b: string) =>
  titles(out).indexOf(a) < titles(out).indexOf(b)

test('with few films seen, a film before 1970 sinks below a recent one of equal utility', async () => {
  const fixture = useFixture()

  const out = await ranked(fixture)

  // Bruno's Notas are all from 2008 on, fewer than 20: the floor is 1970.
  expect(before(out, RECENT, CLASSIC)).toBe(true)
  expect(linesOf(out, CLASSIC)).toContain(LINE)
  expect(linesOf(out, RECENT)).not.toContain(LINE)
})

test("with enough films seen, the floor is the group's 10th percentile", async () => {
  const fixture = useFixture()

  const out = await ranked(fixture, {}, [['min_films = 20', 'min_films = 5']])

  // His oldest film seen is from 2008: 2005 is older than the group too.
  expect(linesOf(out, RECENT)).toContain(LINE)
  expect(linesOf(out, CLASSIC)).toContain(LINE)
})

test('a year Restrição replaces it: no penalty', async () => {
  const fixture = useFixture()

  const out = await ranked(fixture, { since: 1900 })

  expect(before(out, CLASSIC, RECENT)).toBe(true)
  expect(linesOf(out, CLASSIC)).not.toContain(LINE)
})
