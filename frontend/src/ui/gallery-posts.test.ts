import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { postNominate } from './gallery-nominate'
import { postSeen } from './gallery-seen'
import { postWatchlist } from './gallery-watchlist'

type GalleryAnswer = Awaited<
  ReturnType<typeof postSeen | typeof postWatchlist | typeof postNominate>
>
type GallerySubmit = (
  route: string,
  form: FormData,
) => Promise<{ value: GalleryAnswer } | { status: number }>

const mutations = vi.hoisted(() => ({
  markSeenSubmit: vi.fn<GallerySubmit>(),
  toggleWatchlistSubmit: vi.fn<GallerySubmit>(),
  nominateFromGallerySubmit: vi.fn<GallerySubmit>(),
}))
vi.mock('#/content/catalog-mutations', () => mutations)

describe.each([
  [
    'Já vi',
    postSeen,
    mutations.markSeenSubmit,
    '/galeria/ja-vi',
    { nota: '8' },
    { mark: 8, undo: [] },
  ],
  [
    'Quero ver',
    postWatchlist,
    mutations.toggleWatchlistSubmit,
    '/galeria/quero-ver',
    { lista: 'sim' },
    { watchlist: 'filmes' },
  ],
  [
    'Indicação',
    postNominate,
    mutations.nominateFromGallerySubmit,
    '/galeria/indicar',
    { sessao: 'sexta' },
    { nominated: 'entrou' },
  ],
] as const)(
  'the Galeria post of %s',
  (_, post, submit, route, fields, answer) => {
    beforeEach(() => {
      submit.mockReset()
    })

    const form = () => {
      const sent = new FormData()
      sent.set('filme', 'tt9000104')
      for (const [name, value] of Object.entries(fields)) sent.set(name, value)
      return sent
    }

    it('sends the form to its mutation and returns the saved value', async () => {
      submit.mockResolvedValueOnce({ value: answer })
      const sent = form()
      expect(await post(sent)).toEqual(answer)
      expect(submit).toHaveBeenCalledWith(route, sent)
    })

    it('keeps the reason when the mutation returns a domain error', async () => {
      const value = { error: 'pedido' } as const
      submit.mockResolvedValueOnce({ value })
      expect(await post(form())).toEqual(value)
    })

    it('reads a refused request as unavailable', async () => {
      submit.mockResolvedValueOnce({ status: 403 })
      expect(await post(form())).toEqual({ error: 'indisponivel' })
      expect(submit).toHaveBeenCalledWith(route, expect.any(FormData))
    })

    it('reads a request that never arrived as unavailable', async () => {
      submit.mockRejectedValueOnce(new TypeError('offline'))
      expect(await post(form())).toEqual({ error: 'indisponivel' })
      expect(submit).toHaveBeenCalledWith(route, expect.any(FormData))
    })
  },
)
