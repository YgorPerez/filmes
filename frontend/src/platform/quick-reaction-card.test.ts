import { describe, expect, it, vi } from 'vite-plus/test'
import { Route as QuickReactionCard } from '#/routes/cartao/como-foi[.]jpg'
import {
  quickReactionCard,
  quickReactionMeta,
} from '#/ui/quick-reaction-preview'

// The Como foi link's preview card (#1998, map #1993): the route draws the film's card from the Catálogo, read with
// no Conta and no key, and a film the Catálogo does not have, or an id that is not a film's, is a 404. The engine is
// faked: whatever it is asked, the Catálogo's public cards (`filmCards`) hold one film.

const FILM = { id: 'tt9000100', title: 'Cais 2', poster: null }

const ran = vi.hoisted(() => [] as unknown[][])

vi.mock('#/platform/engine', async (original) => ({
  ...(await original<object>()),
  appEngine: () => ({
    run: (task: unknown, options?: unknown) => {
      ran.push([task, options])
      return Promise.resolve({ exitCode: 0, output: [FILM] })
    },
  }),
}))

type Get = (input: { request: Request; params: object }) => Promise<Response>
const get = (url: string) =>
  (
    QuickReactionCard.options as unknown as {
      server: { handlers: { GET: Get } }
    }
  ).server.handlers.GET({ request: new Request(url), params: {} })

const base = 'https://f.example/cartao/como-foi.jpg'

describe('the Como foi card', () => {
  it('is the film’s alone: no key and no Presente in its address', () => {
    const card = quickReactionCard(FILM)
    expect(card.path).toBe('/cartao/como-foi.jpg?filme=tt9000100')
    expect(card.shows).toEqual({ revision: 1, title: 'Cais 2', poster: null })
  })

  it('draws the film’s card from the Catálogo, read once with no Conta, cached for a day when current', async () => {
    ran.length = 0
    // The address the page's `og:image` names, with its `v`.
    const image = quickReactionMeta({
      origin: 'https://f.example',
      session: 's1',
      person: 'iara',
      film: FILM,
    }).find((m) => 'property' in m && m.property === 'og:image')
    expect(image && 'content' in image && image.content).toMatch(
      /^https:\/\/f\.example\/cartao\/como-foi\.jpg\?filme=tt9000100&v=\w+$/u,
    )
    const response = await get(image && 'content' in image ? image.content : '')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(ran).toHaveLength(1)
    expect(ran[0]![1]).toBeUndefined()
  })

  it('is a 404 for a film the Catálogo lacks, and never asks for what is not a film', async () => {
    ran.length = 0
    for (const url of [
      `${base}?filme=tt1`,
      `${base}?filme=Q42`,
      `${base}?filme=..%2Fx`,
      base,
    ]) {
      const response = await get(url)
      expect(response.status).toBe(404)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
    expect(ran).toHaveLength(1)
  })
})
