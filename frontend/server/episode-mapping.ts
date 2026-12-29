import type { Media, Stream } from './addons/stremio'

// Verified numbering differences (#5345). A row permits one lookup only.
const mappings = [
  {
    film: 'tt7441658',
    season: 5,
    episode: 13,
    provider: { season: 2, episode: 13 },
    formerYear: '2018',
    absolute: 183,
    show: 'black clover',
    title: 'final declaration',
  },
]

export function episodeMapping({ film, season, episode }: Omit<Media, 'from'>) {
  return mappings.find(
    (m) => m.film === film && m.season === season && m.episode === episode,
  )
}

type Mapping = (typeof mappings)[number]

function words(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function conflicts(
  mapping: Mapping,
  name: string,
  catalog?: Media['catalogEpisode'],
) {
  if (/\b(?:specials?|ova|oad|sample|extra|trailer)\b/.test(name)) return true
  if (name.split(' ').includes(mapping.formerYear)) return true
  for (const [id] of name.matchAll(/\btt\d{7,10}\b/g))
    if (id !== mapping.film && id !== catalog?.episode) return true
  if (catalog?.airDate)
    for (const [date] of name.matchAll(/\b20\d\d \d\d \d\d\b/g))
      if (date.replaceAll(' ', '-') !== catalog.airDate) return true
  for (const [, season, episode] of name.matchAll(/\bs(\d+) ?e(\d+)\b/g))
    if (
      Number(season) !== mapping.provider.season ||
      Number(episode) !== mapping.provider.episode
    )
      return true
  for (const [number] of name.matchAll(/\b\d{3}\b/g))
    if (
      !['480', '720', '264', '265'].includes(number) &&
      Number(number) !== mapping.absolute
    )
      return true
  return false
}

export function matchesEpisode(
  mapping: Mapping,
  file: string,
  catalog?: Media['catalogEpisode'],
) {
  const name = words(file)
  return (
    !conflicts(mapping, name, catalog) &&
    (' ' + name + ' ').includes(' ' + mapping.show + ' ') &&
    (name.includes(mapping.title) ||
      name.split(' ').includes(String(mapping.absolute)))
  )
}

// Filter before merging hashes. Two entries of one pack share the hash.
export function matchedFiles(
  media: Media,
  streams: Stream[],
  mapping?: Mapping,
): Stream[] {
  if (!mapping) {
    const other = mappings.find(
      (m) =>
        m.film === media.film &&
        m.provider.season === media.season &&
        m.provider.episode === media.episode,
    )
    if (!other) return streams
    return streams.filter((s) => {
      const name = words(s.filename ?? s.release ?? '')
      const code = /\bs(\d+) ?e(\d+)\b/.exec(name)
      return (
        Number(code?.[1]) === other.provider.season &&
        Number(code?.[2]) === other.provider.episode &&
        (' ' + name + ' ').includes(' ' + other.show + ' ') &&
        name.split(' ').includes(other.formerYear) &&
        !name.includes(other.title) &&
        !name.split(' ').includes(String(other.absolute))
      )
    })
  }
  const files: Stream[] = []
  for (const stream of streams) {
    const file = stream.filename ?? stream.release
    if (!file || !matchesEpisode(mapping, file, media.catalogEpisode)) continue
    if (
      stream.release &&
      conflicts(mapping, words(stream.release), media.catalogEpisode)
    )
      continue
    files.push({
      ...stream,
      filename: file,
      release: file,
      exactFilename: true,
    })
  }
  return files
}
