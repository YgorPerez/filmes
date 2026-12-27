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

export const animeScoresOf = Effect.fnUntraced(
  function* (page: FilmPage, media: readonly AniListMedia[]) {
    const scores: AnimeScore[] = []
    const { mal, simkl } = (yield* Environment).animeClients
    if (!media.length && !mal && !simkl) return scores
    const entries = yield* outsideEntriesOf(page.id)
    const read = Effect.gen(function* () {
      for (const entry of entries) {
        for (const site of entry.sites) {
          const score = yield* readScore(site, media)
          if (!score || scores.some((item) => item.url === score.url)) continue
          const part =
            page.kind === 'show'
              ? site.ranges
                  .flatMap(({ season, from, to }) =>
                    season && from && to
                      ? [
                          'T' +
                            season +
                            ' E' +
                            from +
                            (to !== from ? '–' + to : ''),
                        ]
                      : [],
                  )
                  .join(', ')
              : undefined
          if (page.kind === 'show' && !part) continue
          scores.push(part ? { ...score, part } : score)
        }
      }
    })
    yield* read.pipe(
      Effect.timeoutOrElse({
        duration: '3 seconds',
        orElse: () => Effect.logWarning('Anime scores timed out'),
      }),
    )
    return scores.sort(
      (a, b) =>
        ['MyAnimeList', 'AniList', 'Simkl'].indexOf(a.source) -
        ['MyAnimeList', 'AniList', 'Simkl'].indexOf(b.source),
    )
  },
  Effect.catch((error) =>
    Effect.as(Effect.logWarning('Anime scores', error._tag), []),
  ),
)
