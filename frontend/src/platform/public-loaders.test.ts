// The public pages' loaders (#594, #596, #602): a Perfil or a Lista the engine
// says is unknown is the 404, an engine that cannot run is the error page,
// and what it found is the page. The server functions are faked: their own
// tests run the engine.
import { QueryClient } from '@tanstack/react-query'
import { isNotFound } from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Route as Profile } from '#/routes/u/$handle/index'
import { Route as PublicList } from '#/routes/u/$handle/lista/$id'
import { Route as Watched } from '#/routes/u/$handle/viu/$film'

const answers = vi.hoisted(() => ({
  profile: null as unknown,
  list: null as unknown,
  follow: null as unknown,
  reactions: null as unknown,
  watched: null as unknown,
}))

const readProfilePage = vi.hoisted(() =>
  vi.fn<(input: { data: object }) => Promise<unknown>>(() =>
    Promise.resolve(answers.profile),
  ),
)

vi.mock('#/content/profile', async (original) => ({
  ...(await original<object>()),
  readProfilePage,
}))
vi.mock('#/content/history', () => ({
  readProfileHistory: () =>
    Promise.resolve({ items: [], total: 0, next: null }),
}))
vi.mock('#/content/follows', async (original) => ({
  ...(await original<object>()),
  readFollowState: () => Promise.resolve(answers.follow),
}))
vi.mock('#/content/reactions', () => ({
  readReactions: () => Promise.resolve(answers.reactions),
}))
vi.mock('#/content/watched-page', () => ({
  readWatchedPage: () => Promise.resolve(answers.watched),
}))
vi.mock('#/content/lists', async (original) => ({
  ...(await original<object>()),
  readPublicList: () => Promise.resolve(answers.list),
}))

type Loader = (context: object) => Promise<unknown>
const loaderOf = (route: { options: { loader?: unknown } }) =>
  route.options.loader as Loader

/** What a loader threw, or `undefined` when it returned. */
async function thrown(load: Promise<unknown>) {
  try {
    await load
    return undefined
  } catch (error) {
    return error
  }
}

beforeEach(() => {
  answers.profile = null
  answers.list = null
  answers.follow = null
  answers.reactions = null
  answers.watched = null
})

describe('the Perfil’s loader', () => {
  // Each load is a new visit: its own query client, as a page load has.
  const load = () =>
    loaderOf(Profile)({
      params: { handle: 'vera' },
      context: { queryClient: new QueryClient() },
      deps: { como: undefined },
    })

  it('reads her Perfil by the handle, with no page: the Diário left it (#1744)', async () => {
    answers.profile = { profile: { handle: 'vera' } }
    readProfilePage.mockClear()
    await load()
    expect(readProfilePage).toHaveBeenCalledWith({
      data: { handle: 'vera' },
    })
  })

  it('is the 404 for an unknown Perfil and the error page without the engine', async () => {
    answers.profile = 'unknown'
    expect(isNotFound(await thrown(load()))).toBe(true)
    answers.profile = null
    expect(await thrown(load())).toEqual(new Error('profile unavailable'))
  })

  it('gives the follow button’s state, the Perfil in its query', async () => {
    answers.profile = { profile: { handle: 'vera' } }
    answers.follow = { following: true }
    expect(await load()).toEqual({ follow: { following: true } })
  })
})

describe('the public Lista’s loader', () => {
  const load = () =>
    loaderOf(PublicList)({ params: { handle: 'vera', id: '0a1b2c3d4e' } })

  it('is the 404 for a Lista she cannot see and the error page without the engine', async () => {
    answers.list = 'unknown'
    expect(isNotFound(await thrown(load()))).toBe(true)
    answers.list = null
    expect(await thrown(load())).toEqual(new Error('list unavailable'))
  })

  it('gives the Lista, with its reactions when it is public (#602)', async () => {
    answers.reactions = { hearts: 1 }
    answers.list = { list: { id: '0a1b2c3d4e', visibility: 'public' } }
    expect(await load()).toEqual({
      page: answers.list,
      reactions: { hearts: 1 },
    })
    answers.list = { list: { id: '0a1b2c3d4e', visibility: 'private' } }
    expect(await load()).toEqual({ page: answers.list, reactions: null })
  })
})

describe('the watched film’s loader (#1682)', () => {
  const load = () =>
    loaderOf(Watched)({ params: { handle: 'vera', film: 'tt9000101' } })

  it('is the 404 for a film she does not show and the error page without the engine', async () => {
    answers.watched = 'unknown'
    expect(isNotFound(await thrown(load()))).toBe(true)
    answers.watched = null
    expect(await thrown(load())).toEqual(new Error('watched mark unavailable'))
  })

  it('gives the mark with its reactions', async () => {
    answers.reactions = { hearts: 2 }
    answers.watched = { mark: { film: 'tt9000101' }, cover: null }
    expect(await load()).toEqual({
      page: answers.watched,
      reactions: { hearts: 2 },
    })
  })
})
