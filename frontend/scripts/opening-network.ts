// The only network `opening-times.ts` and `opening-browser.ts` have (#4544): whoever loads this file, as the first does
// and as the site's server does with `--import`, gets a `fetch` that answers itself, so nothing goes out.
// `opening-parity.ts` has one of its own, which gives each film another score and can stop answering. OMDb and TMDB know little of any film, and
// Trakt says the same each time. This machine's own servers still answer.

import { setTimeout as sleep } from 'node:timers/promises'

/** How long the made-up network takes to answer. */
export const NETWORK_MS = 50

/** The one film the made-up Trakt has seen her watch. */
const WATCHED = {
  id: 1,
  watched_at: '2026-01-02T20:00:00.000Z',
  action: 'watch',
  type: 'movie',
  movie: {
    title: 'O Farol de Areia',
    year: 2012,
    ids: { trakt: 1, slug: 'o-farol-de-areia', imdb: 'tt9000101' },
  },
}

const answerOf = (url: string) => {
  if (url.startsWith('https://www.omdbapi.com/'))
    return { Response: 'True', Metascore: '70' }
  if (url.startsWith('https://api.trakt.tv/'))
    return /\/history(\/movies)?\?/.test(url) ? [WATCHED] : []
  return { movie_results: [], tv_results: [] }
}

const direct = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(new URL(input))
  if (new URL(url).hostname === 'localhost') return direct(input, init)
  await sleep(NETWORK_MS)
  return new Response(JSON.stringify(answerOf(url)))
}
