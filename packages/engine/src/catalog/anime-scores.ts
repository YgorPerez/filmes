import { Effect } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { publicAnime } from '../sources/public-anime.ts'
import type { AniListMedia } from '../sources/AniList.ts'
import { field, jsonText } from '../sources/Source.ts'
import { outsideEntriesOf, type OutsideSite } from './anime-entries.ts'
import type { FilmPage } from './film-page.ts'

export interface AnimeScore {
  readonly source: 'MyAnimeList' | 'AniList' | 'Simkl'
  readonly value: number
  readonly scale: 10 | 100
  readonly url: string
  readonly part?: string
}

const readScore = Effect.fnUntraced(function* (
  { site, id }: OutsideSite,
  media: readonly AniListMedia[],
) {
  if (site === 'anilist') {
    const value = media.find((entry) => entry.id === id)?.score
    return value
      ? {
          source: 'AniList' as const,
          value,
          scale: 100 as const,
          url: 'https://anilist.co/anime/' + id,
        }
      : undefined
  }
  if (site !== 'mal' && site !== 'simkl') return
  const answer = yield* publicAnime(site, id)
  const value =
    site === 'mal'
      ? field(answer, 'mean')
      : field(field(field(answer, 'ratings'), 'simkl'), 'rating')
  if (typeof value !== 'number' || !(value > 0 && value <= 10)) return
  const slug = jsonText(field(field(answer, 'ids'), 'slug'))
  return site === 'mal'
    ? {
        source: 'MyAnimeList' as const,
        value,
        scale: 10 as const,
        url: 'https://myanimelist.net/anime/' + id,
      }
    : {
        source: 'Simkl' as const,
        value,
        scale: 10 as const,
        url:
          'https://simkl.com/anime/' +
          id +
          '/' +
          (/^[\w-]+$/.test(slug) ? slug : ''),
      }
})

function rangeLabel(site: OutsideSite) {
  return site.ranges
    .flatMap(({ season, from, to }) => {
      if (!season || !from || !to) return []
      return ['T' + season + ' E' + from + (from === to ? '' : '–' + to)]
    })
    .join(', ')
}

export const animeScoresOf = Effect.fnUntraced(
  function* (page: FilmPage, media: readonly AniListMedia[]) {
    const { mal, simkl } = (yield* Environment).animeClients
    if (!media.length && !mal && !simkl) return []
    const entries = yield* outsideEntriesOf(page.id)
    const scores: AnimeScore[] = []
    // An outage at one source should not cost the title another source's scores.
    yield* Effect.forEach(
      ['mal', 'anilist', 'simkl'] as const,
      (provider) =>
        Effect.gen(function* () {
          for (const entry of entries) {
            const site = entry.sites.find((item) => item.site === provider)
            if (!site) continue
            const part = page.kind === 'show' ? rangeLabel(site) : undefined
            if (page.kind === 'show' && !part) continue
            const score = yield* readScore(site, media)
            if (score && !scores.some((item) => item.url === score.url))
              scores.push(part ? { ...score, part } : score)
          }
        }).pipe(
          Effect.timeoutOrElse({
            duration: '3 seconds',
            orElse: () => Effect.logWarning(provider, 'timed out'),
          }),
        ),
      { concurrency: 3 },
    )
    const order = ['MyAnimeList', 'AniList', 'Simkl']
    return scores.sort(
      (a, b) => order.indexOf(a.source) - order.indexOf(b.source),
    )
  },
  Effect.catch((error) =>
    Effect.as(Effect.logWarning('Anime scores', error._tag), []),
  ),
)
