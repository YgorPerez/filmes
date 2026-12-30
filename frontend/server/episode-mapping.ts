import type { Media, Stream } from './addons/stremio'

// Verified numbering differences (#5345). A row permits one lookup only.
const mappings = [
  {
    film: 'tt7441658',
    season: 5,
    episode: 13,
    provider: { season: 2, episode: 13 },
    former: { year: '2018', absolute: 64 },
    alternate: { year: '2026', absolute: 183, episode: 'tt54016008' },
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
  const ambiguous: string[] = []
  const proof = name
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/(\d)v\d+\b/g, '$1')
    // Bit depth is integral, so 183.10bit has two fields.
    .replace(/\b\d+\s*bits?\b/g, ' ')
    .replace(
      /\b(\d+)([.,]\d+)?[\s.([{-]*(?:[kmg]i?b(?:its?)?(?:ps|\/s)?|fps|khz|hz|nits)\b/g,
      // A dot may separate fields or be a decimal point. Its left side
      // can veto a match, but cannot establish either identity.
      (_, whole: string, fraction?: string) => {
        if (fraction?.startsWith('.')) ambiguous.push(whole)
        return ' '
      },
    )
    .replace(/\b\d{3,4}x\d{3,4}\b/g, ' ')
    .replace(/\b(\d{1,2})x(\d{1,3})\b/g, 's$1e$2')
    .replace(/\bs(\d+)[ .-]+e(\d+)\b/g, 's$1e$2')
    .replace(/\b(?:ep?|episode)[ .-]*(\d{1,3})\b/g, 'e$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return {
    proof,
    conflicting: episodeCode(name) === null,
    evidence: [proof, ...ambiguous].join(' '),
  }
}

function conflictsWithCatalog(
  mapping: Mapping,
  name: string,
  catalog?: Media['catalogEpisode'],
) {
  for (const [id] of name.matchAll(/\btt\d{7,10}\b/g))
    if (id !== mapping.film && id !== catalog?.episode) return true
  if (catalog?.airDate)
    for (const [date] of name.matchAll(/\b20\d\d \d\d \d\d\b/g))
      if (date.replaceAll(' ', '-') !== catalog.airDate) return true
  return false
}

function providerCode(mapping: Mapping, code: RegExpMatchArray | null) {
  return (
    Number(code?.[1]) === mapping.provider.season &&
    Number(code?.[2]) === mapping.provider.episode
  )
}

function conflictingSeason(path: string, expected: number) {
  for (const [, season] of path.matchAll(
    /(?:^|[^a-z0-9])s(?:eason)?[ ._-]*(\d+)(?![a-z0-9])/gi,
  ))
    if (Number(season) !== expected) return true
  return false
}

function conflictsWithNumbering(
  mapping: Mapping,
  name: string,
  absolute: number,
) {
  if (conflictingSeason(name, mapping.provider.season)) return true
  for (const code of name.matchAll(/\bs(\d+) ?e(\d+)\b/g))
    if (!providerCode(mapping, code)) return true
  for (const [, episode] of name.matchAll(/\be(\d{1,3})\b/g))
    if (
      Number(episode) !== absolute &&
      Number(episode) !== mapping.provider.episode
    )
      return true
  for (const [number] of name.matchAll(/\b\d{3}\b/g))
    if (
      !['480', '720', '264', '265'].includes(number) &&
      Number(number) !== absolute
    )
      return true
  return false
}

function conflicts(
  mapping: Mapping,
  { evidence: name, conflicting }: ReturnType<typeof words>,
  catalog?: Media['catalogEpisode'],
  identity: 'alternate' | 'former' = 'alternate',
) {
  const other = identity === 'alternate' ? mapping.former : mapping.alternate
  return (
    conflicting ||
    /\b(?:specials?|ova|oad|sample|extra|trailer)\b/.test(name) ||
    name.split(' ').includes(other.year) ||
    name.split(' ').includes(String(other.absolute)) ||
    conflictsWithCatalog(mapping, name, catalog) ||
    conflictsWithNumbering(mapping, name, mapping[identity].absolute)
  )
}

export function conflictsWithCanonical(
  mapping: Mapping,
  release: string,
  catalog?: Media['catalogEpisode'],
) {
  const { season, episode } = mapping
  return conflicts(
    { ...mapping, provider: { season, episode } },
    words(release),
    catalog,
  )
}

function numberedFile(mapping: Mapping, path: string) {
  const file = path.split(/[\\/]/).at(-1) ?? ''
  return providerCode(mapping, /\bs(\d+)e(\d+)\b/.exec(words(file).proof))
}

function catalogMatch(
  mapping: Mapping,
  proof: string,
  catalog?: Media['catalogEpisode'],
) {
  if (catalog?.episode !== mapping.alternate.episode) return false
  if (proof.split(' ').includes(catalog.episode)) return true
  const date = catalog.airDate
  if (!date?.startsWith(mapping.alternate.year + '-')) return false
  return (' ' + proof + ' ').includes(' ' + date.replaceAll('-', ' ') + ' ')
}

export function matchesEpisode(
  mapping: Mapping,
  file: string,
  catalog?: Media['catalogEpisode'],
) {
  const name = words(file)
  if (conflicts(mapping, name, catalog)) return false
  if (!namesShow(mapping, name.proof)) return false
  return (
    identifiesAlternate(mapping, name.proof) ||
    (catalogMatch(mapping, name.proof, catalog) && numberedFile(mapping, file))
  )
}

// A provider lookup alone cannot distinguish the two S02E13s. Bind
// corroboration to the numbered file and the release of the same row.
export function mappedRelease(
  mapping: Mapping,
  { filename, release }: Pick<Stream, 'filename' | 'release'>,
  catalog?: Media['catalogEpisode'],
) {
  if (release && conflicts(mapping, words(release), catalog)) return
  if (!filename) {
    if (!release || !identifiesAlternate(mapping, words(release).proof)) return
    return matchesEpisode(mapping, release, catalog) ? release : undefined
  }
  if (matchesEpisode(mapping, filename, catalog)) return filename
  if (!release || catalog?.episode !== mapping.alternate.episode) return
  const name = words(filename)
  if (
    namesShow(mapping, name.proof) &&
    numberedFile(mapping, filename) &&
    !release.includes('://') &&
    numberedFile(mapping, release) &&
    !conflicts(mapping, name, catalog) &&
    matchesEpisode(mapping, release, catalog)
  )
    return release
}

function identifiesAlternate(mapping: Mapping, name: string) {
  const absolute = String(mapping.alternate.absolute)
  return (
    name.includes(mapping.title) ||
    name.split(' ').some((word) => word === absolute || word === 'e' + absolute)
  )
}

function namesShow(mapping: Mapping, name: string) {
  return (' ' + name + ' ').includes(' ' + mapping.show + ' ')
}

export function matchesFormerEpisode(
  mapping: Mapping,
  stream: Pick<Stream, 'filename' | 'release'>,
  catalog?: Media['catalogEpisode'],
) {
  const filename = words(stream.filename ?? stream.release ?? '')
  const { proof } = filename
  const code = /\bs(\d+) ?e(\d+)\b/.exec(proof)
  const consistent = (name: ReturnType<typeof words>) =>
    !name.proof.includes(mapping.title) &&
    !conflicts(mapping, name, catalog, 'former')
  return (
    providerCode(mapping, code) &&
    namesShow(mapping, proof) &&
    proof.split(' ').includes(mapping.former.year) &&
    consistent(filename) &&
    (!stream.release || consistent(words(stream.release)))
  )
}

export function formerMapping({ film, season, episode }: Omit<Media, 'from'>) {
  return mappings.find(
    (m) =>
      m.film === film &&
      m.provider.season === season &&
      m.provider.episode === episode,
  )
}

// Filter before merging hashes. Two entries of one pack share the hash.
export function matchedFiles(
  media: Media,
  streams: Stream[],
  mapping?: Mapping,
): Stream[] {
  const selected = mapping ?? episodeMapping(media)
  if (!selected) {
    const other = formerMapping(media)
    if (!other) return streams
    return streams
      .filter((stream) =>
        matchesFormerEpisode(other, stream, media.catalogEpisode),
      )
      .map((stream) => ({
        ...stream,
        filename: stream.filename ?? stream.release,
        exactFilename: true,
      }))
  }
  const { season, episode } = selected.provider
  const episodeCode = [season, episode].join(':')
  const files: Stream[] = []
  for (const stream of streams) {
    const file = stream.filename ?? stream.release
    const release = mappedRelease(selected, stream, media.catalogEpisode)
    if (!file || !release) {
      if (
        !mapping &&
        [file, stream.release].every(
          (name) =>
            !name ||
            !conflictsWithCanonical(selected, name, media.catalogEpisode),
        )
      )
        files.push(stream)
      continue
    }
    files.push({
      ...stream,
      filename: file,
      release,
      exactFilename: true,
      catalogEpisode: media.catalogEpisode,
      episodeCode,
    })
  }
  return files
}

// Services may add a leading slash or use another path separator. A
// listed path must stay intact. A basename still has to agree with its folder.
export function mappedPath(
  path: string,
  filename: string,
  catalog?: Media['catalogEpisode'],
) {
  const relative = (name: string) =>
    name.replaceAll('\\', '/').replace(/^\/+/, '')
  if (episodeCode(path) === null) return false
  const actual = relative(path)
  if (/[\\/]/.test(filename)) return actual === relative(filename)
  const parts = actual.split('/')
  if (parts.pop() !== filename) return false
  if (!parts.length) return true
  const name = words(filename).proof
  const mapping = mappings.find((m) => namesShow(m, name))
  if (!mapping) return false
  const identity = name.split(' ').includes(mapping.former.year)
    ? 'former'
    : 'alternate'
  return !conflicts(mapping, words(parts.join(' ')), catalog, identity)
}

/** A named neighbor or extra cannot stand in for an episode. A name
 * without numbering still needs a file listing to settle a pack. */
export function episodeEntry(path: string, expected: string) {
  const extra =
    /(?:^|[^a-z0-9])(?:samples?|extras?|trailers?|featurettes?)(?![a-z0-9])/i
  // A leading series title can itself be "Extras".
  const markers = path.replace(
    /(^|[\\/])extras(?=[ ._-]+(?:s\d+[ ._-]?e\d+|\d{1,2}x\d+)[^\\/]*$)/i,
    '$1',
  )
  if (extra.test(markers)) return 'other'
  const code = episodeCode(path)
  if (code === undefined) return 'unknown'
  return code === expected ? 'match' : 'other'
}

// A separated E183 can corroborate S02E13, but only for the show and
// provider numbering that explicitly define that absolute number.
function knownAbsolute(
  path: string,
  season: number,
  episode: number,
  absolute: number,
) {
  return mappings.some(
    (mapping) =>
      mapping.provider.season === season &&
      mapping.provider.episode === episode &&
      [mapping.alternate.absolute, mapping.former.absolute].includes(
        absolute,
      ) &&
      namesShow(mapping, path.toLowerCase().replace(/[^a-z0-9]+/g, ' ')),
  )
}

function continuesEpisode(
  path: string,
  tail: string,
  season: number,
  episode: number,
) {
  const suffix = tail.replace(/^[ ._]*v\d+/i, '')
  const separator = /^[\s._–—+&-]*/.exec(suffix)![0]
  const next = suffix.slice(separator.length)
  if (/^x26[45](?![a-z0-9])/i.test(next)) return false
  const tag = /^(?:e(?:p(?:isode)?)?|x)[ ._-]*(\d+)/i.exec(next)
  // An untagged range ends in an episode-sized number, not 1080p or 2026.
  if (/[-–—+&]/.test(separator))
    return !!tag || /^\d{1,3}(?:v\d+)?(?![a-z0-9])/i.test(next)
  if (!tag) return false
  if (!separator || /^x/i.test(next)) return true
  return !knownAbsolute(path, season, episode, Number(tag[1]))
}

// Undefined means unnumbered. Null vetoes conflicting codes.
export function episodeCode(path = '') {
  let result: string | undefined
  for (const match of path.matchAll(
    /(?:^|[^a-z0-9])(?:s(\d+)[ ._-]?e(\d+)|(\d{1,2})x(\d{1,3}))(?!\d)/gi,
  )) {
    const [, season, episode, series, number] = match
    const current = Number(season ?? series)
    const position = Number(episode ?? number)
    const tail = path.slice(match.index + match[0].length)
    if (continuesEpisode(path, tail, current, position)) return null
    if (!result && conflictingSeason(path, current)) return null
    const code = [current, position].join(':')
    if (result && code !== result) return null
    result = code
  }
  return result
}
