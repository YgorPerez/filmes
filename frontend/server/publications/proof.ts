// Which of two episodes an untitled `S02E13` is, by when its torrent came out
// and by the group's weekly sequence (#6362, measured in #6356). It proves the
// newer episode only. Everything else stays as the name alone leaves it.
import type { Media, Stream } from '../addons/stremio'
import { episodeCode, matchesEpisode } from '../episode-mapping'
import type { episodeMapping } from '../episode-mapping'
import { askPublications } from './ask'
import { releasesOf, type PublishedRelease } from './store'

type Mapping = NonNullable<ReturnType<typeof episodeMapping>>
type Catalog = NonNullable<Media['catalogEpisode']>

const DAY = 24 * 60 * 60_000

/** From the day before the episode aired to the seventh after it, whole days
 * in UTC. An air date has no time zone, and a day in Japan starts 9 hours
 * before the one in UTC: the day before covers it. */
function inItsWeek(published: number, airDate: string) {
  const aired = Date.parse(airDate)
  return published >= aired - DAY && published < aired + 8 * DAY
}

/** `S2 - 13` as `S02E13`, when only tags follow the number. */
const numbered = (name: string) =>
  name.replace(
    /\bS0?(\d{1,2}) - (\d{1,3})(?=(?:v\d)?(?: END)?(?: ?[[(](?!\d{1,3}\b)|\.\w{2,4}$|$))/i,
    (_, season: string, episode: string) =>
      `S${season.padStart(2, '0')}E${episode.padStart(2, '0')}`,
  )

const spaced = (name: string) =>
  ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `

/** The name with the episode's id beside its number, if it names the show and
 * that number alone. The id is what every later check, and the subtitles, know
 * the episode by. */
function identified(mapping: Mapping, name: string, { episode }: Catalog) {
  const { season, episode: number } = mapping.provider
  const code = numbered(name)
  if (episodeCode(code) !== `${season}:${number}`) return
  return code.replace(
    /s\d+[ .]?e\d+(?:v\d)?([ ._])?/i,
    (found, separator = ' ') => found.trim() + separator + episode + separator,
  )
}

/** The group, from `[Group] ...` or `...-GROUP`. The end of `WEB-DL` is none. */
export function releaseGroup(title: string) {
  const [, first] = /^\s*[[(]([^\])]+)[\])]/.exec(title) ?? []
  const bare = title.replace(/\.(?:mkv|mp4)$/i, '').replace(/\s*[[(].*$/, '')
  const [, last] = /-(?!(?:dl|rip|ray)$)([a-z0-9]+)$/i.exec(bare) ?? []
  return (first ?? last)?.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || null
}

/** Whether the torrent holds the listed file and no other. Without a count,
 * the sizes tell, as far as Nyaa's one decimal goes. */
function isSingle({ files, size }: PublishedRelease, listed?: number) {
  if (files !== null) return files === 1
  if (!size || !listed) return false
  const unit = 1024 ** Math.floor(Math.log(size) / Math.log(1024))
  return Math.abs(size - listed) <= unit * 0.06
}

/** Whether the same group published the previous number in that one's week. */
function followsItsGroup(
  { provider, show }: Mapping,
  title: string,
  airDate: string,
  releases: readonly PublishedRelease[],
) {
  const group = releaseGroup(title)
  const before = `${provider.season}:${provider.episode - 1}`
  return (
    group !== null &&
    releases.some(
      (r) =>
        inItsWeek(r.published, airDate) &&
        releaseGroup(r.title) === group &&
        spaced(r.title).includes(` ${show} `) &&
        episodeCode(numbered(r.title)) === before,
    )
  )
}

function proved(
  mapping: Mapping,
  stream: Stream,
  catalog: Catalog,
  releases: readonly PublishedRelease[],
): Stream {
  const { airDate, previousAirDate } = catalog
  if (!airDate || !previousAirDate) return stream
  const known = releases.filter((r) => r.hash === stream.hash.toLowerCase())
  const names = [stream.filename, stream.release, ...known.map((r) => r.title)]
    .filter((name) => name !== undefined)
    .map((name) => identified(mapping, name, catalog))
  // Every source that knows the torrent has to agree.
  const holds =
    known.length > 0 &&
    names.every((name) => name && matchesEpisode(mapping, name, catalog)) &&
    known.every(
      (r) => inItsWeek(r.published, airDate) && isSingle(r, stream.size),
    ) &&
    known.some((r) =>
      followsItsGroup(mapping, r.title, previousAirDate, releases),
    )
  if (!holds) return stream
  const [release] = names
  const { privateNames } = stream
  return {
    ...stream,
    release,
    publishedAs: catalog.episode,
    // A name with a key in it stays private under its new form.
    ...(privateNames && { privateNames: new Set([...privateNames, release!]) }),
  }
}

/** The streams, with the ones the publication proves saying which episode they
 * are. */
export function provedBy(
  releases: readonly PublishedRelease[],
  mapping: Mapping,
  streams: Stream[],
  catalog: Media['catalogEpisode'],
) {
  if (!catalog || !releases.length) return streams
  return streams.map((s) => proved(mapping, s, catalog, releases))
}

/** `provedBy` with what is kept now. Without an ambiguous episode, as is. */
export const withPublications = (
  { catalogEpisode }: Media,
  streams: Stream[],
  mapping?: Mapping,
) =>
  mapping && catalogEpisode?.previousAirDate && streams.length
    ? provedBy(releasesOf(mapping.show), mapping, streams, catalogEpisode)
    : streams

/** Starts asking when the releases of an ambiguous episode came out. */
export function seekPublications(
  { catalogEpisode }: Media,
  { show, provider }: Mapping,
) {
  const { airDate, previousAirDate } = catalogEpisode ?? {}
  if (!airDate || !previousAirDate) return
  const { season, episode } = provider
  askPublications(show, season, episode, Date.parse(airDate))
}
