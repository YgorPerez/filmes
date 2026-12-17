import { describe, expect, it, vi } from 'vite-plus/test'
import type { Engine } from '@filmes/engine'
import { Route as QuickReactionCard } from '#/routes/cartao/como-foi[.]jpg'
import { quickReactionCard } from '#/content/paths'
import { cardVersion } from '#/ui/link-preview'

// The Como foi link's preview card (#1998, map #1993): the route draws the film's card from the Catálogo, read with
// no Conta and no key, and a film the Catálogo does not have, or an id that is not a film's, is a 404.

const FILM = { id: 'tt9000100', title: 'Cais 2', poster: null }

const asked = vi.hoisted(() => [] as string[])

vi.mock('#/platform/imports', () => ({
  appQuickReactionCardFilm: (film: string) => {
    asked.push(film)
    return Promise.resolve(film === 'tt9000100' ? FILM : null)
  },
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

  it('draws the film’s card from the Catálogo, cached for a day when current', async () => {
    asked.length = 0
    const v = cardVersion(quickReactionCard(FILM).shows)
    const response = await get(`${base}?filme=tt9000100&v=${v}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(asked).toEqual(['tt9000100'])
  })

  it('is a 404 for a film the Catálogo lacks, and never asks for what is not a film', async () => {
    asked.length = 0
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
    expect(asked).toEqual(['tt1'])
  })
})

describe('the card’s film', () => {
  // The real reader, over an engine that answers the Catálogo's cards.
  const read = async (cards: object[]) => {
    const { quickReactionCardFilm } =
      await vi.importActual<typeof import('./imports')>('./imports')
    const ran: unknown[] = []
    const engine = {
      run: (task: unknown) => {
        ran.push(task)
        return Promise.resolve({ exitCode: 0, output: cards })
      },
    } as unknown as Engine
    return { film: await quickReactionCardFilm('tt9000100', engine), ran }
  }

  it('is the Catálogo’s title and poster, read once with no Conta', async () => {
    const { film, ran } = await read([
      {
        id: 'tt9000100',
        title: 'Cais 2',
        poster: 'https://image.tmdb.org/p.jpg',
      },
    ])
    expect(film).toEqual({
      id: 'tt9000100',
      title: 'Cais 2',
      poster: 'https://image.tmdb.org/p.jpg',
    })
    expect(ran).toHaveLength(1)
  })

  it('is null for a film the Catálogo does not have', async () => {
    expect((await read([])).film).toBeNull()
  })
})
