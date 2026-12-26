import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

// What the pages of a watch of the Histórico and of a Lista read from the address and their loaders (#602): the answers of
// the reaction and Moderação forms, the 404, and no Curtidas nor comments on a private item.

type Read = (input: { data: object }) => Promise<unknown>
const reads = vi.hoisted(() => ({
  entry: vi.fn<Read>(),
  list: vi.fn<Read>(),
  reactions: vi.fn<Read>(),
}))

vi.mock('#/content/profile-reads', async (actual) => ({
  ...(await actual<typeof import('#/content/profile-reads')>()),
  readHistoryWatchPage: reads.entry,
}))
vi.mock('#/content/lists', () => ({ readPublicList: reads.list }))
// The Lista's link preview (#1999), which its own test covers.
vi.mock('#/content/social-preview', () => ({
  readListPreview: () => Promise.resolve([]),
}))
vi.mock('#/content/household-collection', async (original) => ({
  ...(await original<object>()),
  readReactions: reads.reactions,
}))

const { Route: Entry } = await import('#/routes/u/$handle/historico/$id')
const { Route: List } = await import('#/routes/u/$handle/lista/$id')

const REACTIONS = { target: 'x', comments: [] }

type Loader = (args: {
  params: Record<string, string>
  deps: object
}) => Promise<unknown>
const load = (route: typeof Entry | typeof List, params: object) =>
  (route.options.loader as unknown as Loader)({
    params: { handle: 'ana', id: '2026-11-20-1', ...params },
    deps: {},
  })

beforeEach(() => {
  reads.reactions.mockResolvedValue(REACTIONS)
})

describe('the pages of a watch and a Lista', () => {
  it('read the answer, the comment being edited and the Moderação notice, and drop the rest', () => {
    for (const route of [Entry, List]) {
      const search = route.options.validateSearch as (s: object) => object
      expect(
        search({
          reacao: 'comentado',
          comentario: '2026-11-20-1',
          moderacao: 'denunciado',
          'moderacao-erro': 'sumiu',
        }),
      ).toEqual({
        reacao: 'comentado',
        comentario: '2026-11-20-1',
        moderacao: 'denunciado',
        'moderacao-erro': 'sumiu',
      })
      expect(search({ reacao: 'x', comentario: '../', moderacao: 1 })).toEqual({
        reacao: undefined,
        comentario: undefined,
        moderacao: undefined,
        'moderacao-erro': undefined,
      })
    }
  })

  it('read the reactions of the item they show, only when it is public', async () => {
    reads.entry.mockResolvedValue({
      watch: { visibility: 'public', target: 'diary:2026-11-20-1' },
    })
    reads.list.mockResolvedValue({ list: { visibility: 'private' } })

    expect(await load(Entry, {})).toMatchObject({ reactions: REACTIONS })
    expect(reads.reactions).toHaveBeenLastCalledWith({
      data: { target: 'diary:2026-11-20-1' },
    })
    reads.entry.mockResolvedValueOnce({
      watch: { visibility: 'private', target: 'seen:ana.tt9000101' },
    })
    expect(await load(Entry, {})).toMatchObject({ reactions: null })
    expect(await load(List, { id: '0a1b2c3d4e' })).toMatchObject({
      reactions: null,
    })
    expect(reads.reactions).toHaveBeenLastCalledWith({
      data: { target: 'list:0a1b2c3d4e' },
    })
  })

  it('are the 404 for an item she cannot see, and fail when the engine cannot run', async () => {
    for (const [route, read] of [
      [Entry, reads.entry],
      [List, reads.list],
    ] as const) {
      read.mockResolvedValueOnce('unknown')
      await expect(load(route, {})).rejects.toMatchObject({ isNotFound: true })
      read.mockResolvedValueOnce(null)
      await expect(load(route, {})).rejects.toThrow(/unavailable/)
    }
  })
})
