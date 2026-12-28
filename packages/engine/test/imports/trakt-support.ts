// A Trakt that answers page by page, and Teo with her account connected to it (#4779).
import { onTestFinished } from 'vite-plus/test'
import { Effect } from 'effect'
import {
  Fetch,
  makeEngine,
  personSeen,
  sendAllToTrakt,
  syncTrakt,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { traktPage } from '../sources/trakt-paging.ts'

export const FILM = 'tt9000101'

type Lists = Record<string, unknown[]>

export const film = (n: number, imdb = `tt8${String(n).padStart(6, '0')}`) => ({
  ids: { trakt: n, imdb },
  title: `Filme ${n}`,
  year: 2001,
})
export const play = (n: number, imdb?: string) => ({
  id: n,
  watched_at: '2026-01-02T20:00:00.000Z',
  type: 'movie',
  movie: film(n, imdb),
})
/** `size` plays, the newest first, down to number 1. */
export const plays = (size: number) =>
  Array.from({ length: size }, (_, i) => play(size - i))
export const numbered = (items: unknown) =>
  (items as { id: number }[]).map(({ id }) => id).sort((a, b) => a - b)
export const upTo = (size: number) =>
  Array.from({ length: size }, (_, i) => i + 1)

/** Trakt itself: its lists, and what was asked of it and sent to it. */
const traktSite = (start: Lists) => {
  const lists: Lists = { ...start }
  const asked: string[] = []
  const sent: { path: string; movies: { ids: { imdb: string } }[] }[] = []
  /** Answers some requests in its own way, or changes the lists first. */
  const site: {
    answers: (
      list: string,
      page: number,
      url: URL,
    ) => Response | undefined | Promise<Response | undefined>
    /** How a POST ends, once it is counted in `sent`. */
    posts: (path: string) => Response | undefined | Promise<Response>
  } = { answers: () => undefined, posts: () => undefined }
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (init?.method === 'POST') {
      sent.push({
        path: url.pathname,
        ...(JSON.parse(init.body as string) as { movies: never }),
      })
      return (
        (await site.posts(url.pathname)) ??
        Response.json({ not_found: { movies: [] } })
      )
    }
    const list = url.pathname.replace(/^\/users\/[^/]+\//, '')
    const page = Number(url.searchParams.get('page') ?? 1)
    asked.push(`${list} ${page}`)
    return (
      (await site.answers(list, page, url)) ?? traktPage(url, lists[list] ?? [])
    )
  }
  return { lists, asked, sent, site, fetch }
}

export const useTrakt = (start: Lists) => {
  const fixture = useFixture()
  const { fetch, ...trakt } = traktSite(start)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: undefined },
    {
      trakt: {
        clientId: 'fixture',
        accessToken: async () => 'token',
      },
    },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    engine.run(Effect.provideService(effect, Fetch, fetch))
  const read = async (user?: string) => {
    const done = await run(
      syncTrakt({
        person: 'teo',
        ...(user && { user }),
        author: { name: 'filmes', email: '' },
      }),
    )
    if (done.exitCode !== 0) return { done, kept: null, warnings: null }
    const { file, warnings } = done.output as {
      file: string
      warnings?: string[]
    }
    return {
      done,
      warnings,
      kept: JSON.parse(fixture.docs.read(file)!) as Lists,
    }
  }
  return {
    fixture,
    run,
    ...trakt,
    read,
    sends: () => run(sendAllToTrakt({ person: 'teo' })),
    sees: () =>
      run(personSeen({ person: 'teo', film: FILM, watched: '2026-10-02' })),
  }
}
