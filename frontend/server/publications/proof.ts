// Which of two episodes an untitled `S02E13` is, by when its torrent came out
// and by the group's weekly sequence (#6362, measured in #6356). It proves the
// newer episode only. Everything else stays as the name alone leaves it.
import type { Media, Stream } from '../addons/stremio'
import { episodeCode, episodeMapping, matchesEpisode } from '../episode-mapping'
import { askPublications } from './ask'
import { LONGEST_TITLE, releaseGroup } from './group'
import { releasesOf, type PublishedRelease } from './store'

type Mapping = NonNullable<ReturnType<typeof episodeMapping>>
type Catalog = NonNullable<Media['catalogEpisode']>
type Aired = Required<Pick<Catalog, 'airDate' | 'previousAirDate'>>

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

/** A number alone in brackets that is not the episode's absolute one. */
const hasOtherNumber = (name: string, absolute: number) =>
  [...name.matchAll(/[[({] ?(\d{1,3}) ?[\])}]/g)].some(
    ([, number]) => Number(number) !== absolute,
  )

/** The name with the episode's id beside its number, if the matcher reads in
 * it that episode alone. The id is what every later check, and the subtitles,
 * know the episode by. */
function identified(mapping: Mapping, name: string, catalog: Catalog) {
  const { provider, alternate } = mapping
  if (name.length > LONGEST_TITLE) return
  if (hasOtherNumber(name, alternate.absolute)) return
  const code = numbered(name)
  if (episodeCode(code) !== `${provider.season}:${provider.episode}`) return
  const told = code.replace(
    /s\d+[ .]?e\d+(?:v\d)?([ ._])?/i,
    (found, separator = ' ') =>
      found.trim() + separator + catalog.episode + separator,
  )
  return matchesEpisode(mapping, told, catalog) ? told : undefined
}

/** Whether `title` is episode `number` of the newer season, read as the file
 * itself is: the older year, its absolute number or a special refuses it. */
function isNewer(mapping: Mapping, title: string, number: number) {
  const { film, provider, former, alternate } = mapping
  const away = number - provider.episode
  const other = {
    ...mapping,
    provider: { ...provider, episode: number },
    former: { ...former, absolute: former.absolute + away },
    // The id of that episode is not known here. The show's stands in for it.
    alternate: {
      ...alternate,
      absolute: alternate.absolute + away,
      episode: film,
    },
  }
  return identified(other, title, { episode: film }) !== undefined
}

/** Whether `title` belongs, or may belong, to the older season: a group that
 * posts it again in these weeks proves nothing. */
function mayBeOlder(mapping: Mapping, title: string) {
  const { provider, former, alternate } = mapping
  const name = numbered(title)
  const [season, number] = (episodeCode(name) ?? '').split(':').map(Number)
  if (season === provider.season && number !== undefined)
    // The next one may come out early. One further on has not aired.
    return number > provider.episode + 1 || !isNewer(mapping, title, number)
  const absolute = /(?: - |\bE)0*(\d{2,3})(?![\dp])/i.exec(name)?.[1]
  return (
    name.includes(former.year) ||
    Number(absolute) <= alternate.absolute - provider.episode ||
    // A whole season, while the newer one still airs, or a code in doubt.
    new RegExp(`\\bS(?:eason )?0?${provider.season}(?!\\d)`, 'i').test(name)
  )
}

/** Whether the torrent holds the listed file and no other. A source that
 * counts the files decides. Without one the sizes tell, as far as Nyaa's one
 * decimal goes. */
function isSingle(known: readonly PublishedRelease[], listed?: number) {
  const counted = known.filter((r) => r.files !== null)
  if (counted.length) return counted.every((r) => r.files === 1)
  return known.every(({ size }) => {
    if (!size || !listed) return false
    const unit = 1024 ** Math.floor(Math.log(size) / Math.log(1024))
    return Math.abs(size - listed) <= unit * 0.051
  })
}

/** Whether the same group published the previous number in that one's week,
 * and nothing of the older season in either. */
function followsItsGroup(
  mapping: Mapping,
  title: string,
  { airDate, previousAirDate }: Aired,
  releases: readonly PublishedRelease[],
) {
  const group = releaseGroup(title)
  if (group === null) return false
  const beside = releases.filter(
    (r) =>
      (inItsWeek(r.published, previousAirDate) ||
        inItsWeek(r.published, airDate)) &&
      releaseGroup(r.title) === group,
  )
  return (
    !beside.some((r) => mayBeOlder(mapping, r.title)) &&
    beside.some(
      (r) =>
        inItsWeek(r.published, previousAirDate) &&
        isNewer(mapping, r.title, mapping.provider.episode - 1),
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
    names.every(Boolean) &&
    known.every((r) => inItsWeek(r.published, airDate)) &&
    isSingle(known, stream.size) &&
    known.some((r) =>
      followsItsGroup(mapping, r.title, { airDate, previousAirDate }, releases),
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

/** Whether a date that comes in the middle of a play may add files to it. */
export const mayBeProved = (media: Media) =>
  media.catalogEpisode?.previousAirDate !== undefined &&
  episodeMapping(media) !== undefined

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
