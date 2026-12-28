// AnimeThemes (#4219). Read only metadata for this title. A video's tags
// identify the page on AnimeThemes. We never request a media URL.
import { Effect, Result } from 'effect'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { Run } from '../runtime/Run.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { postJson, Transport } from '../sources/Source.ts'
import { failureKind, SourceFailure } from '../sources/failure.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { FilmPage, FilmPageViewer } from './film-page.ts'
import { outsideEntriesOf, type OutsideSite } from './anime-entries.ts'

export interface AnimeTheme {
  readonly part: string
  readonly type: 'OP' | 'ED'
  readonly title: string | null
  readonly artists: readonly string[]
  readonly episodes: string
  readonly video: string | null
  readonly song: string | null
}

const profile = {
  id: 'animethemes',
  folder: 'anime',
  notFound: { data: { findAnimeByExternalSite: [] } },
}

const fetchParts = Effect.fnUntraced(function* (site: string, ids: number[]) {
  const run = yield* Run
  const cache = yield* SourceCache
  const key = `themes-${site}-${ids.join('-')}`
  const cached = yield* cache.read(profile.folder, key, run.today)
  if (cached) return list(cached.body)
  if (yield* run.isSourceDisabled(profile.id)) return []
  const query = `{findAnimeByExternalSite(site:${site.toUpperCase()},id:[${ids.join(',')}]){
   slug title{romaji} resources{nodes{site externalId}}
   animethemes{
     slug type song{title{romaji native} performances{alias artist{name{main}}} resources{nodes{site link}}}
     animethemeentries{episodes spoiler version videos{nodes{tags}}}
   }
 }}`
  const transport = yield* Transport
  const live = postJson(
    'https://graphql.animethemes.moe',
    {},
    JSON.stringify({ query }),
  )
  const answer = yield* Effect.result(
    transport.answer(profile, key, live).pipe(
      Effect.timeoutOrElse({
        duration: '3 seconds',
        orElse: () =>
          Effect.fail(
            new SourceFailure({ reason: 'timed out', transient: false }),
          ),
      }),
    ),
  )
  const body = Result.isSuccess(answer) ? answer.success : null
  const parts = field(field(body, 'data'), 'findAnimeByExternalSite')
  if (!Array.isArray(parts) || list(field(body, 'errors')).length) {
    const kind = Result.isFailure(answer)
      ? failureKind(answer.failure)
      : 'graphql'
    yield* run.disableSource(profile.id, kind)
    yield* run.warn(`AnimeThemes não respondeu (${kind})`)
    return []
  }
  yield* cache.write(profile.folder, key, parts, run.today, 1)
  return list(parts)
})

const nodes = (value: unknown, key: string) =>
  list(field(field(value, key), 'nodes'))

function songLink(song: unknown) {
  const links = nodes(song, 'resources').map((item) =>
    jsonText(field(item, 'link')),
  )
  return (
    links.find((url) =>
      /^https:\/\/open\.spotify\.com\/track\/[\da-zA-Z]{22}$/.test(url),
    ) ??
    links.find((url) =>
      /^https:\/\/music\.youtube\.com\/watch\?v=[\w-]{11}$/.test(url),
    ) ??
    null
  )
}

// Use the first appearance, in this part's numbering. When it cannot
// be mapped, an opted-in profile stays protected.
function alreadySeen(
  episodes: string,
  site: OutsideSite,
  page: Pick<FilmPage, 'kind' | 'seasons'>,
) {
  const first = Number(/^\d+/.exec(episodes)?.[0])
  const range = site.ranges.find((r) => r.first <= first && first <= r.last)
  if (!range || range.from === null || range.to === null) return false
  const season = page.seasons.find((s) => s.number === range.season)
  const number =
    range.from +
    (range.to - range.from === range.last - range.first
      ? first - range.first
      : 0)
  const episode = season?.episodes.find((e) => e.number === number)
  return !!episode && !episode.hidden
}

function themesOf(
  part: unknown,
  hidden: (episodes: string) => boolean,
): AnimeTheme[] {
  const anime = jsonText(field(part, 'slug'))
  const name = jsonText(field(field(part, 'title'), 'romaji'))
  const themes: AnimeTheme[] = []
  for (const theme of list(field(part, 'animethemes'))) {
    const type = field(theme, 'type')
    if (type !== 'OP' && type !== 'ED') continue
    const slug = jsonText(field(theme, 'slug'))
    const song = field(theme, 'song')
    const title = field(song, 'title')
    const artists = list(field(song, 'performances'))
      .map(
        (p) =>
          jsonText(field(p, 'alias')) ||
          jsonText(field(field(field(p, 'artist'), 'name'), 'main')),
      )
      .filter(Boolean)
    for (const entry of list(field(theme, 'animethemeentries'))) {
      const episodes = jsonText(field(entry, 'episodes'))
      if (field(entry, 'spoiler') === true && hidden(episodes)) {
        themes.push({
          part: name,
          type,
          episodes,
          title: null,
          artists: [],
          video: null,
          song: null,
        })
        continue
      }
      const version = field(entry, 'version')
      const tags = jsonText(field(nodes(entry, 'videos')[0], 'tags'))
      const page =
        slug +
        (typeof version === 'number' && version > 1 ? 'v' + version : '') +
        (tags ? '-' + tags : '')
      themes.push({
        part: name,
        type,
        title:
          jsonText(field(title, 'romaji')) || jsonText(field(title, 'native')),
        artists: [...new Set(artists)],
        episodes,
        video:
          nodes(entry, 'videos').length &&
          /^[\w-]+$/.test(anime) &&
          /^[\w-]+$/.test(page)
            ? `https://animethemes.moe/anime/${anime}/${page}`
            : null,
        song: songLink(song),
      })
    }
  }
  return themes
}

export const animeThemesOf = Effect.fnUntraced(function* (
  page: Pick<FilmPage, 'id' | 'kind' | 'seasons'> & {
    readonly viewer: Pick<FilmPageViewer, 'person' | 'seen'> | null
  },
  attendees: readonly string[] = page.viewer ? [page.viewer.person] : [],
) {
  const entries = yield* outsideEntriesOf(page.id)
  if (!entries.length) return {}
  let hide = false
  for (const person of new Set(attendees)) {
    if (!(yield* readPersonBySlug(person)).audioProfile?.hideSpoilers) continue
    if (page.kind === 'show') {
      // Episode visibility already reflects every protected viewer.
      hide = true
      break
    }
    const seen =
      person === page.viewer?.person
        ? page.viewer.seen
        : yield* (yield* Sqlite).read((db) =>
            db.get(
              'SELECT 1 FROM ja_vistos WHERE pessoa = ? AND filme_id = ?',
              person,
              db.releases().shown(page.id),
            ),
          )
    if (!seen) {
      hide = true
      break
    }
  }
  const sites = entries.flatMap((entry) => {
    const selected = ['mal', 'anilist', 'anidb']
      .map((site) => entry.sites.find((s) => s.site === site))
      .find((s) => s !== undefined)
    return selected ? [selected] : []
  })
  const themes: AnimeTheme[] = []
  for (const [site, group] of Map.groupBy(sites, (s) => s.site)) {
    const parts = yield* fetchParts(
      site,
      group.map((s) => s.id),
    )
    for (const part of parts) {
      const mapped = group.find((s) =>
        nodes(part, 'resources').some(
          (r) =>
            field(r, 'site') === site.toUpperCase() &&
            field(r, 'externalId') === s.id,
        ),
      )
      if (mapped)
        themes.push(
          ...themesOf(
            part,
            (episodes) =>
              hide &&
              (page.kind === 'film' || !alreadySeen(episodes, mapped, page)),
          ),
        )
    }
  }
  return themes.length ? { animeThemes: themes } : {}
})
