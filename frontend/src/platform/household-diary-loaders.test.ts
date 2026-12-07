// The loaders of a Casa's page (#485) and her Diário (#593, #923): the
// Casa she is not in is the 404, and the Diário's form reads the card and
// her Nota only for the film the address names. The server functions are
// faked: their own tests run the engine.
import { QueryClient } from '@tanstack/react-query'
import { isNotFound } from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Route as Household } from '#/routes/_owner/casas/$casa/index'
import { Route as Diary } from '#/routes/_owner/diario/index'

const answers = vi.hoisted(() => ({
  household: 'unknown' as unknown,
  asked: [] as string[],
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

vi.mock('#/content/households', async (original) => ({
  ...(await original<object>()),
  readHouseholdPage: fake('page', () => answers.household),
}))
vi.mock('#/content/household-defaults-read', () => ({
  readDefaultsChoices: fake('choices', () => ({ moods: [] })),
}))
vi.mock('#/content/household-collection-read', () => ({
  readHouseholdCollection: fake('collection', () => []),
}))
vi.mock('#/content/household-list', async (original) => ({
  ...(await original<object>()),
  readHouseholdListSection: fake('list', () => null),
}))
vi.mock('#/content/household-stats', async (original) => ({
  ...(await original<object>()),
  readHouseholdStats: fake('stats', () => null),
}))
vi.mock('#/content/household-shows', async (original) => ({
  ...(await original<object>()),
  readHouseholdShows: fake('shows', () => []),
}))
vi.mock('#/content/diary', async (original) => ({
  ...(await original<object>()),
  readMyDiary: fake('diary', () => ({ handle: 'ana', total: 0, entries: [] })),
}))
vi.mock('#/content/ratings', () => ({
  readFilmCard: fake('card', () => ({ id: 'tt9000601' })),
  readMyRating: fake('rating', () => ({ rating: 8 })),
}))
vi.mock('#/content/catalog-search', async (original) => ({
  ...(await original<object>()),
  searchFor: (query: string | undefined) =>
    Promise.resolve(query === undefined ? null : { query }),
}))

type Fn = (context: object) => unknown
const option = (route: { options: object }, name: string) =>
  (route.options as Record<string, unknown>)[name] as Fn

beforeEach(() => {
  answers.household = 'unknown'
  answers.asked = []
})

describe('a Casa’s page', () => {
  const load = () =>
    option(Household, 'loader')({ params: { casa: 'casa-1' } }) as Promise<
      Record<string, unknown>
    >

  it('is the 404 for a Casa she is not in', async () => {
    const error = await load().then(
      () => undefined,
      (thrown: unknown) => thrown,
    )
    expect(isNotFound(error)).toBe(true)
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
    expect(answers.asked).toContain('shows {"data":"casa-1"}')
  })
})

describe('her Diário', () => {
  const load = (deps: object) =>
    option(
      Diary,
      'loader',
    )({
      deps,
      context: { queryClient: new QueryClient() },
    })

  it('reads the card and her Nota only for the film the address names', async () => {
    expect(await load({ buscar: 'casa' })).toEqual({
      search: { query: 'casa' },
      picked: null,
      current: null,
    })
    expect(answers.asked.some((call) => call.startsWith('card'))).toBe(false)
    expect(await load({ filme: 'tt9000601' })).toEqual({
      search: null,
      picked: { id: 'tt9000601' },
      current: { rating: 8 },
    })
  })

  it('keeps only what the page knows in the query', () => {
    const search = option(Diary, 'validateSearch') as (
      query: object,
    ) => Record<string, unknown>
    expect(search({ filme: 'Q1', feito: 'x', erro: 'y' })).toMatchObject({
      filme: undefined,
      feito: undefined,
      erro: undefined,
    })
    expect(
      option(Diary, 'loaderDeps')({ search: { buscar: 'a', filme: 'tt1' } }),
    ).toEqual({ buscar: 'a', filme: 'tt1' })
  })
})
