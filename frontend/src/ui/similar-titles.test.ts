import { receiveFailures } from '@filmes/finder/failure-report'
import { QueryClient } from '@tanstack/react-query'
import { expect, test, vi } from 'vite-plus/test'
import {
  similarQuery,
  similarThemesQuery,
  wantsSimilar,
} from './similar-titles'

const lost = new TypeError('Failed to fetch')
vi.mock('#/content/film-page', () => ({
  readSimilarTitles: () => Promise.reject(lost),
  readSimilarThemes: () => Promise.reject(lost),
}))

const GOOGLEBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/143.0.0.0 Safari/537.36'
const PHONE =
  'Mozilla/5.0 (Linux; Android 14; CUBOT NOTE 50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

test('a crawler never asks for the Parecidos, and a visitor does', () => {
  expect(wantsSimilar(false, GOOGLEBOT)).toBe(false)
  expect(wantsSimilar(false, PHONE)).toBe(true)
})

test('a read of the Parecidos, or of their rows by theme, that fails is told', async () => {
  const send = vi.fn<Parameters<typeof receiveFailures>[0]['send']>()
  receiveFailures({ send, leaves: async () => true })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  for (const ask of [
    () => client.fetchQuery(similarQuery('tt9000102', 'bruno')),
    () => client.fetchQuery(similarThemesQuery('tt9000102', 'bruno')),
  ]) {
    send.mockClear()
    await expect(ask()).rejects.toBe(lost)
    expect(send).toHaveBeenCalledExactlyOnceWith(
      { operation: 'page', error: lost },
      [],
    )
  }
})
