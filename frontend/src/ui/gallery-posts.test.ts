// The Galeria's posts (#562, #566, #567): each sends its form to its
// route and reads the JSON back; a refused or failed request reads as
// `indisponivel`, so the poster says why instead of hanging.
import '#/ui/mutation.fixture'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { postNominate } from './gallery-nominate'
import { postSeen } from './gallery-seen'
import { postWatchlist } from './gallery-watchlist'

afterEach(() => {
  vi.unstubAllGlobals()
})

const answering = (answer: () => Promise<Response>) => {
  const answered = vi.fn<typeof fetch>(answer)
  vi.stubGlobal('fetch', answered)
  return answered
}

const form = () => {
  const sent = new FormData()
  sent.append('filme', 'tt9000104')
  return sent
}

describe.each([
  ['Já vi', postSeen, '/galeria/ja-vi', { mark: 8, undo: [] }],
  ['Quero ver', postWatchlist, '/galeria/quero-ver', { watchlist: 'filmes' }],
  ['Indicação', postNominate, '/galeria/indicar', { nominated: 'entrou' }],
] as const)('the Galeria post of %s', (_, post, route, answer) => {
  it('posts the form to its route and reads the answer', async () => {
    const fetched = answering(() => Promise.resolve(Response.json(answer)))
    const sent = form()
    expect(await post(sent)).toEqual(answer)
    expect(fetched).toHaveBeenCalledWith(route, { method: 'POST', body: sent })
  })

  it('reads a refused request as unavailable', async () => {
    answering(() => Promise.resolve(new Response('', { status: 500 })))
    expect(await post(form())).toEqual({ error: 'indisponivel' })
  })

  it('reads a request that never arrived as unavailable', async () => {
    answering(() => Promise.reject(new TypeError('offline')))
    expect(await post(form())).toEqual({ error: 'indisponivel' })
  })
})
