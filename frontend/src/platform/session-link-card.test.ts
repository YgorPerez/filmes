import { join } from 'node:path'
import type { Engine } from '@filmes/engine'
import { afterAll, describe, expect, it, vi } from 'vite-plus/test'
import { Route as SessionCard } from '#/routes/cartao/sessao[.]jpg'
import { cardVersion } from '#/ui/link-preview'
import {
  cardSigned,
  resolveSessionLink,
  sessionLinkCard,
  signedSession,
  signedSessionLinkPath,
  type SessionCardView,
} from './session-link'
import { signingKey } from './signing-key'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'

// The Link da Sessão's preview card (#1997, map #1993): its key opens the card and nothing else, the voting link's
// key never opens the card, and the card route answers a key it does not know with a 404.

const VIEW: SessionCardView = {
  owner: 'Bruno',
  films: [
    { id: 'tt9000100', title: 'Cais 2', poster: null },
    { id: 'tt9000101', title: 'Sal e Ferrugem', poster: null },
    { id: 'tt9000102', title: 'Deserto Branco', poster: null },
  ],
}

/** An auth database with the link's key issued. */
const database = () => {
  const path = join(tempFolder('card-key', afterAll), 'auth.sqlite')
  signingKey(path, true)
  return path
}

const keyOf = (path: string) => new URL(path, 'https://f.example').searchParams

describe('the card’s key', () => {
  const db = database()
  const card = sessionLinkCard('s1', VIEW, db)!
  const cardKey = keyOf(card.path).get('chave')!
  const voteKey = keyOf(signedSessionLinkPath('s1', 'iara', db)!).get('chave')!

  it('opens the card of its Session only', () => {
    expect(card.path).toMatch(/^\/cartao\/sessao\.jpg\?sessao=s1&chave=/u)
    expect(cardSigned('s1', cardKey, db)).toBe(true)
    expect(cardSigned('s2', cardKey, db)).toBe(false)
    // Another last letter, whatever the key's own was.
    const tampered = `${cardKey.slice(0, -1)}${cardKey.endsWith('A') ? 'B' : 'A'}`
    expect(cardSigned('s1', tampered, db)).toBe(false)
  })

  it('is never the voting link’s key, either way', async () => {
    expect(cardKey).not.toBe(voteKey)
    expect(cardSigned('s1', voteKey, db)).toBe(false)
    expect(
      signedSession({ sessao: 's1', chave: cardKey, presente: undefined }, db),
    ).toBeNull()
    // Voting, joining and every page of the link resolve the link first.
    expect(
      await resolveSessionLink(
        { sessao: 's1', chave: cardKey, presente: 'iara' },
        {} as Engine,
        db,
        null,
      ),
    ).toBeNull()
  })

  it('shows a new v when the list is redone', () => {
    const redone = sessionLinkCard(
      's1',
      { ...VIEW, films: [...VIEW.films.slice(1), VIEW.films[0]!] },
      db,
    )!
    expect(redone.path).toBe(card.path)
    expect(cardVersion(redone.shows)).not.toBe(cardVersion(card.shows))
  })
})

const found = vi.hoisted(() => ({ card: null as unknown }))

vi.mock('#/platform/film-page', () => ({
  appSessionCardView: (session: string, chave: string) =>
    Promise.resolve(session === 's1' && chave === 'good' ? found.card : null),
}))

type Get = (input: { request: Request; params: object }) => Promise<Response>
const get = (url: string) =>
  (
    SessionCard.options as unknown as { server: { handlers: { GET: Get } } }
  ).server.handlers.GET({ request: new Request(url), params: {} })

describe('the card route', () => {
  const shows = { revision: 1, ...VIEW }
  found.card = {
    view: VIEW,
    card: { path: '/cartao/sessao.jpg?sessao=s1&chave=good', shows },
  }
  const base = 'https://f.example/cartao/sessao.jpg'

  it('draws the card for its key, private to whoever holds the address', async () => {
    const response = await get(
      `${base}?sessao=s1&chave=good&v=${cardVersion(shows)}`,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('private, max-age=86400')
  })

  it('is a 404 for any other key, and without one', async () => {
    for (const url of [
      `${base}?sessao=s1&chave=forged`,
      `${base}?sessao=s2&chave=good`,
      base,
    ]) {
      const response = await get(url)
      expect(response.status).toBe(404)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  })
})
