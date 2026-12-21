// The Retrospectiva's loaders (#624, #625) and the Dono gate (`_owner`): a year that is not one, a group with nobody
// and a Pessoa or a Casa the engine does not know are the 404; the gate sends whoever is not a Dono to the login and
// reads the push strip only for an admin. The server functions are faked: their own tests run the engine.
import { isNotFound, isRedirect } from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Route as Household } from '#/routes/_owner/casas/$casa/index'
import { Route as Owner } from '#/routes/_owner'
import { Route as HouseholdReview } from '#/routes/_owner/casas/$casa/retrospectiva/$ano'
import { Route as GroupReview } from '#/routes/_owner/estatisticas/retrospectiva/$ano'
import { Route as PersonReview } from '#/routes/_owner/pessoas/$pessoa/retrospectiva/$ano'

const answers = vi.hoisted(() => ({
  household: 'unknown' as unknown,
  page: 'unknown' as unknown,
  asked: [] as unknown[],
}))

vi.mock('#/content/stats', async (original) => ({
  ...(await original<object>()),
  readYearInReviewPage: (input: { data: unknown }) => {
    answers.asked.push(input.data)
    return Promise.resolve(answers.page)
  },

  readGroupYearInReviewPage: (input: { data: unknown }) => {
    answers.asked.push(input.data)
    return Promise.resolve(answers.page)
  },
}))
vi.mock('#/content/operations', async (original) => ({
  ...(await original<object>()),
  readPushAlert: () => Promise.resolve({ failures: 3 }),
}))

/** A server function that notes its call and answers `value`. */
const fake = vi.hoisted(
  () => (name: string, value: () => unknown) => (input?: unknown) => {
    answers.asked.push(
      input === undefined ? name : `${name} ${JSON.stringify(input)}`,
    )
    return Promise.resolve(value())
  },
)

vi.mock('#/content/household-collection', async (original) => ({
  ...(await original<object>()),
  readHouseholdPage: fake('page', () => answers.household),
  readDefaultsChoices: fake('choices', () => ({ moods: [] })),
  readHouseholdCollection: fake('collection', () => []),
  readHouseholdListSection: fake('list', () => null),
  readHouseholdStats: fake('stats', () => null),
  readHouseholdShows: fake('shows', () => []),
}))
vi.mock('#/content/people', () => ({
  readFilmCard: fake('card', () => ({ id: 'tt9000601' })),
}))
vi.mock('#/content/catalog-search', async (original) => ({
  ...(await original<object>()),
  searchFor: (query: string | undefined) =>
    Promise.resolve(query === undefined ? null : { query }),
}))

type Fn = (context: object) => unknown
const option = (route: { options: object }, name: string) =>
  (route.options as Record<string, unknown>)[name] as Fn

/** What a call threw, or `undefined` when it returned. */
async function thrown(run: () => unknown) {
  try {
    await run()
    return undefined
  } catch (error) {
    return error
  }
}

beforeEach(() => {
  answers.household = 'unknown'
  answers.page = 'unknown'
  answers.asked = []
})

describe('a Casa’s page', () => {
  const load = () =>
    option(
      Household,
      'loader',
    )({ params: { casa: 'casa-1' }, deps: { year: 1901 } }) as Promise<
      Record<string, unknown>
    >

  it('is the 404 for a Casa she is not in', async () => {
    expect(isNotFound(await thrown(load))).toBe(true)
  })

  it('reads the Casa and each of its sections', async () => {
    answers.household = { slug: 'casa-1' }
    expect(await load()).toEqual({
      household: { slug: 'casa-1' },
      choices: { moods: [] },
      collection: [],
      list: null,
      stats: null,
      shows: [],
    })
    expect(answers.asked).toContain(
      'stats {"data":{"household":"casa-1","year":1901}}',
    )
    expect(answers.asked).toContain('shows {"data":"casa-1"}')
  })
})

describe('a Pessoa’s Retrospectiva', () => {
  const load = (ano: string) =>
    option(PersonReview, 'loader')({ params: { pessoa: 'ana', ano } })

  it('reads the year of the address', async () => {
    answers.page = { review: {} }
    expect(await load('2026')).toEqual({ page: { review: {} }, year: 2026 })
    expect(answers.asked).toEqual([{ person: 'ana', year: 2026 }])
  })

  it('is the 404 for what is not a year, and for an unknown Pessoa', async () => {
    expect(isNotFound(await thrown(() => load('26')))).toBe(true)
    expect(answers.asked).toEqual([])
    expect(isNotFound(await thrown(() => load('2026')))).toBe(true)
  })
})

describe('a Casa’s Retrospectiva', () => {
  const load = (ano: string) =>
    option(HouseholdReview, 'loader')({ params: { casa: 'casa-1', ano } })

  it('reads the Casa’s year, and is the 404 otherwise', async () => {
    expect(isNotFound(await thrown(() => load('x')))).toBe(true)
    expect(isNotFound(await thrown(() => load('2025')))).toBe(true)
    answers.page = { review: {} }
    expect(await load('2025')).toMatchObject({ year: 2025 })
    expect(answers.asked.at(-1)).toEqual({ household: 'casa-1', year: 2025 })
  })
})

describe('a group’s Retrospectiva', () => {
  const load = (ano: string, people: string[]) =>
    option(GroupReview, 'loader')({ params: { ano }, deps: { people } })

  it('needs a year and somebody', async () => {
    expect(isNotFound(await thrown(() => load('2025', [])))).toBe(true)
    expect(isNotFound(await thrown(() => load('ano', ['ana'])))).toBe(true)
    expect(isNotFound(await thrown(() => load('2025', ['ana'])))).toBe(true)
    answers.page = { review: {} }
    expect(await load('2025', ['ana', 'teo'])).toEqual({
      page: { review: {} },
      year: 2025,
      slugs: ['ana', 'teo'],
    })
  })
})

describe('the Dono gate', () => {
  it('sends whoever is not a Dono to the login', async () => {
    const before = option(Owner, 'beforeLoad')
    expect(
      isRedirect(
        await thrown(() =>
          before({
            context: {},
            location: { pathname: '/retrospectiva', searchStr: '' },
          }),
        ),
      ),
    ).toBe(true)
    const owner = { person: 'ana', admin: false }
    expect(before({ context: { owner } })).toEqual({ owner })
  })

  it('reads the push strip only for an admin', async () => {
    const load = option(Owner, 'loader')
    expect(load({ context: { owner: { admin: false } } })).toBeNull()
    expect(await load({ context: { owner: { admin: true } } })).toEqual({
      failures: 3,
    })
  })
})
