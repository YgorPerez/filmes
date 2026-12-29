import { receiveFailures } from '@filmes/finder/failure-report'
import { QueryClient } from '@tanstack/react-query'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  similarQuery,
  similarThemesQuery,
  wantsSimilar,
} from './similar-titles'

const LOST = new TypeError('Failed to fetch')
vi.mock('#/content/film-page', () => ({
  readSimilarTitles: () => Promise.reject(LOST),
  readSimilarThemes: () => Promise.reject(LOST),
}))

const GOOGLEBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/143.0.0.0 Safari/537.36'
const PHONE =
  'Mozilla/5.0 (Linux; Android 14; CUBOT NOTE 50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

test('a crawler never asks for the Parecidos, and a visitor does', () => {
  expect(wantsSimilar(false, GOOGLEBOT)).toBe(false)
  expect(wantsSimilar(false, PHONE)).toBe(true)
})

test.each([
  [
    'Parecidos',
    (client: QueryClient) =>
      client.fetchQuery(similarQuery('tt9000102', 'bruno')),
  ],
  [
    'Parecidos by theme',
    (client: QueryClient) =>
      client.fetchQuery(similarThemesQuery('tt9000102', 'bruno')),
  ],
])(
  'the %s that got no answer say why, as the page only leaves them out',
  async (_, read) => {
    const send = vi.fn<(failure: object) => void>()
    onTestFinished(receiveFailures({ leaves: async () => true, send }))
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    await expect(read(client)).rejects.toBe(LOST)
    expect(send.mock.calls.map(([failure]) => failure)).toEqual([
      { operation: 'page', error: LOST },
    ])
  },
)
