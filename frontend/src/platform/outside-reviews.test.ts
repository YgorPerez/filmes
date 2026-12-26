// The reviews from Trakt on a title's page (#3833): offered with the page and read apart, on the site, the phone and
// the TV. Which ones and what their text becomes is the engine's
// (`packages/engine/test/social/outside-reviews.test.ts`).

import { childBirthYearSet, type Engine } from '@filmes/engine'
import type { OutsideReviewView } from '@filmes/finder/outside-reviews'
import type { TitlePage } from '@filmes/finder/title-page'
import { expect, test, vi } from 'vite-plus/test'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support.ts'
import { linkKeys, pairedDevice, tvOwner } from '../../test/finder'
import * as engines from './engine'
import { appTitleBundle } from './film-page'
import { appOutsideReviews } from './lists'

/** Free for all ages, and for 12 (tests/fixture/LEIAME.md). */
const [FREE, TWELVE] = ['tt9000101', 'tt9000104'] as const

/** The Casa's device, over an engine that reads Trakt's recordings. */
async function withTrakt(fixture: Fixture) {
  linkKeys(fixture)
  const tv = await pairedDevice(
    { ...fixture, vars: { ...fixture.vars, FILMES_GRAVACOES: RECORDINGS } },
    { trakt: { clientId: 'fixture', accessToken: async () => null } },
  )
  vi.spyOn(engines, 'appEngine').mockReturnValue(tv.engine)
  return tv
}

/** Iara is 10: nothing over L. */
const childOf = async (engine: Engine) => {
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const set = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    { owner: 'bruno', account: done.output.account },
  )
  expect(set.exitCode).toBe(0)
}

test('a visitor’s page offers them, and they are read apart, each with its start', async () => {
  await withTrakt(useFixture())
  const { view } = await appTitleBundle(FREE, null, false)
  expect(view?.outside).toBe(true)
  expect(JSON.stringify(view)).not.toContain('trakt.tv')
  const reviews = await appOutsideReviews(FREE, null)
  expect(reviews).toHaveLength(5)
  const [long] = reviews!
  expect(long?.start).toMatch(/^The lighthouse is the only thing .+…$/s)
  expect(long?.start).not.toContain('never there')
  expect(reviews?.at(-1)?.start).toBeNull()
  // Trakt has none of this one: the page stops offering it.
  expect(await appOutsideReviews('tt9000102', null)).toEqual([])
  expect(
    (await appTitleBundle('tt9000102', null, false)).view,
  ).not.toHaveProperty('outside')
  expect(await appOutsideReviews('tt0000000', null)).toBeNull()
})

test("the app reads them for the profile; a child's gets none, and nothing of a title over her age", async () => {
  const { engine, api, deviceToken } = await withTrakt(useFixture())
  await childOf(engine)
  const title = (person: string, film: string, part?: string) =>
    api('titulo', deviceToken, { person, film, ...(part && { part }) })
  const reviewsOf = async (person: string) => {
    const response = await title(person, FREE, 'outside')
    expect(response.status).toBe(200)
    return ((await response.json()) as { reviews: OutsideReviewView[] }).reviews
  }
  expect(await reviewsOf('bruno')).toHaveLength(5)
  expect(await reviewsOf('iara')).toEqual([])
  const page = (await (await title('iara', FREE)).json()) as TitlePage
  expect(page.outside).toBeUndefined()
  expect((await title('iara', TWELVE, 'outside')).status).toBe(404)
  // The site's own read, in her profile.
  expect(await appOutsideReviews(FREE, 'iara')).toEqual([])
})
