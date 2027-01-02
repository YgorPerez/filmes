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
    original: 'ja',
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

// A standalone hexadecimal checksum like E14A09FF is not an episode.
const isChecksum = (name: string, offset: number, end: number) =>
  /^e[0-9a-f]{7}\b/.test(name.slice(offset, offset + 9)) &&
  !name.startsWith('e', end)

// A marker can start a field or continue the preceding marker. Commit
// each token immediately, even when the rest of the run is malformed.
function episodeTokens(name: string) {
  let next = -1
  return name.replace(
    /(?:s(\d+)[ .-]*e(\d+)|(\d{1,2})x(\d{1,3})(?!\d)|(?:ep?|episode|x(?!26[45]\b))[ .-]*(\d{1,3})(?!\d))(?:[ .]*v\d+)?/g,
    (token, season, episode, series, position, marker, offset: number) => {
      const end = offset + token.length
      const isInWord = /[a-z0-9]/.test(name.charAt(offset - 1))
      if (
        offset !== next &&
        (isInWord || (marker && isChecksum(name, offset, end)))
      )
        return token
      next = end
      if (marker) return ' e' + marker + ' '
      return ' s' + (season ?? series) + 'e' + (episode ?? position) + ' '
    },
  )
}

// 88fps and 8561fps are no rates, so the dot in 119.88fps and 143.8561fps
// is decimal. In 182.24fps it can still separate an episode from its rate.
const isDecimalRate = (field: string) =>
  /^(?:23\.976|29\.97|59\.94|119\.88|143\.8[56]|239\.76)\d*\D*fps$/.test(field)

// `dotted` gets the 3 digits before a dotted rate, as in 183.192kbps, and
// `rates` the whole part of a decimal frame rate.
function releaseFields(
  name: string,
  ambiguous: string[],
  dotted: string[] = [],
  rates: string[] = [],
) {
  return (
    episodeTokens(name.toLowerCase().replaceAll('_', ' '))
      .replace(/(\d)[ .]*v\d+\b/g, '$1')
      // Bit depth is integral, so 183.10bit has two fields.
      .replace(/\b\d+\s*bits?\b/g, ' ')
      .replace(
        /\b(\d+)([.,]\d+)?[\s.([{-]*(?:[kmg]i?b(?:its?)?(?:ps|\/s)?|fps|khz|hz|nits)\b/g,
        // A dot may separate fields or be a decimal point. Its left side
        // can veto a match, but cannot establish either identity.
        (found: string, whole: string, fraction?: string) => {
          if (!fraction?.startsWith('.')) return ' '
          if (isDecimalRate(found)) {
            rates.push(whole)
            return ' '
          }
          ambiguous.push(whole)
          const isSize = /[kmg]i?b(?:its?)?$/.test(found)
          if (!isSize && whole.length === 3) dotted.push(whole)
          return ' '
        },
      )
      .replace(/\b\d{3,4}x\d{3,4}\b/g, ' ')
      .replace(/\bh[ .-](26[45])\b/g, 'h$1')
      .replace(/\b(?:[257]\.1|2\.0)(?:ch)?\b/g, ' channels ')
  )
}

const ordinalSeason = /\b(\d+)(?:st|nd|rd|th)[ .-]+season\b/g

// What may follow the episode in "Season 2 - 13": the end, a technical
// word, the title or the absolute number. 64 alone would read as a range.
const episodeEnd = [
  '$',
  ...mappings.flatMap(({ title, former, alternate }) => [
    title.replaceAll(' ', '[ .]+') + '\\b',
    String(alternate.absolute) + '\\b',
    '(?<=[([{])0?' + String(former.absolute) + '(?=[)\\]}])',
  ]),
  '(?:\\d{3,4}p|web(?:[ .-]?dl|rip)?|bd(?:rip)?|blu[ .-]?ray|dvd(?:rip)?|hdtv)\\b',
  '(?:[xh]26[45]|hevc|avc|av1|channels|mkv|mp4|webm|m4v|avi|mov|srt|ass)\\b',
].join('|')
const dashedEpisode =
  '[ .]*-[ .]*(\\d{1,2})(?!\\d)(?=[ .()[\\]{}]*(?:-[ .()[\\]{}]*)?(?:' +
  episodeEnd +
  '))'
const ordinalEpisode = new RegExp(ordinalSeason.source + dashedEpisode, 'g')
const plainEpisode = new RegExp(
  '\\bs(?:eason)?[ .]*(\\d{1,2})' + dashedEpisode,
  'g',
)

// A short number that no season, date or format explains can be a range, a
// count or another episode: 13~24, 13.5, "12 (183)". So can an ordinal
// that was not read. The 1 of DDP5.1 and 10-bit are formats.
function hasLooseNumber(fields: string) {
  const rest = fields
    .replace(/\b20\d\d([ .-])(?:0\d|1[0-2])\1(?:[0-2]\d|3[01])\b/g, ' ')
    .replace(/\bs(?:eason)?[ .]*\d+\b/g, ' ')
  return /(?<![a-z]\d\.(?=[012]\b))\b(?!0?64\b)\d{1,2}(?!\d|[ .-]?bit|k\b)/.test(
    rest,
  )
}

// Each code is checked against the rest of the name, so a name that repeats
// the form without end is left as it is.
function seasonCodes(fields: string, form: RegExp) {
  if ([...fields.matchAll(form)].length > 8) return fields
  return fields.replace(
    form,
    (found: string, season: string, episode: string, offset: number) => {
      const around =
        fields.slice(0, offset) + fields.slice(offset + found.length)
      const rest = around
        .replace(ordinalEpisode, ' ')
        .replace(plainEpisode, ' ')
      return hasLooseNumber(rest) ? found : 's' + season + 'e' + episode
    },
  )
}

const ordinalBatch =
  /\b(\d+)(?:st|nd|rd|th)[ .-]+season[ .([-]+(\d{1,2})[ .]*[-~–—][ .]*(\d{1,2})\b(?![ .-]*(?:19|20)\d\d\b)/g

// The number after "2nd Season" is not its season. Only a form that leaves
// no doubt is read: an episode, the absolute number or, in a folder or a
// release, the range of a batch.
function ordinalFields(fields: string, batch: boolean) {
  const seasons = [...fields.matchAll(ordinalSeason)].map((m) => Number(m[1]))
  if (new Set(seasons).size !== 1) return fields
  const coded = seasonCodes(fields, ordinalEpisode)
  const plain = coded.replace(
    /\b(\d+)(?:st|nd|rd|th)[ .-]+season(?=[^a-z0-9]+\d{3,4}(?!\d))/g,
    'season $1',
  )
  if (!hasLooseNumber(plain)) return plain
  if (!batch) return coded
  const range = [...coded.matchAll(ordinalBatch)].at(-1)
  if (!range) return coded
  const [found, season, first, last] = range
  const rest = coded.slice(range.index + found.length)
  if (hasLooseNumber(rest)) return coded
  const read = 'season ' + season + ' batch' + first + 'to' + last
  return coded.slice(0, range.index) + read + rest
}

// A resolution after the season, as in "2nd Season 1080p", is no number of it.
const ordinalNumber =
  /\b\d+(?:st|nd|rd|th)[ .-]+season[^a-z0-9]+\d+(?![a-z0-9])/

const folderLength = (path: string) =>
  Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1

// Both S02E13s share the code, E13 alone too, so there a dotted rate proves nothing. A
// name without any code has only that number to say which episode it is.
const isCoded = (read: string, seasons: string) =>
  /\b(?:s\d+)?e\d+\b/.test(read) ||
  (seasons !== read && ordinalNumber.test(read))

function seasonFields(read: string, own: boolean) {
  const start = own ? folderLength(read) : read.length
  const pack = ordinalFields(read.slice(0, start), true)
  const entry = ordinalFields(read.slice(start), false)
  return {
    fields: pack + seasonCodes(entry, plainEpisode),
    coded: isCoded(read, pack + entry),
  }
}

// `own` is the name of one file, whose folders may still name a batch.
function words(name: string, own = false) {
  const ambiguous: string[] = []
  const dotted: string[] = []
  const rates: string[] = []
  const read = releaseFields(name, ambiguous, dotted, rates)
  // The 24 of 13-24.700MB left with the size, so nothing new can be read.
  const unsure = ambiguous.some((whole) => whole.length < 3)
  const { fields, coded } = unsure
    ? { fields: read, coded: isCoded(read, read) }
    : seasonFields(read, own)
  if (unsure || hasLooseNumber(fields)) ambiguous.push(...rates)
  const proof = [fields, ...(coded ? [] : dotted)]
    .join(' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return {
    proof,
    conflicting: analyzeEpisodes(fields) === null,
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

function withoutVideoTags(name: string) {
  return name.replace(/\b(?:480|720|264|265)\b/g, ' ')
}

const batchWithout = (episode: number, name: string) =>
  [...name.matchAll(/\bbatch(\d+)to(\d+)\b/g)].some(
    ([, first, last]) => episode < Number(first) || episode > Number(last),
  )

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
  for (const [number] of withoutVideoTags(name).matchAll(/\b\d{3}\b/g))
    if (Number(number) !== absolute) return true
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
    batchWithout(mapping.provider.episode, name) ||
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

function numberedFile(mapping: Mapping, path: string, own = true) {
  const file = path.split(/[\\/]/).at(-1) ?? ''
  return providerCode(mapping, /\bs(\d+)e(\d+)\b/.exec(words(file, own).proof))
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
  own = true,
) {
  const name = words(file, own)
  if (conflicts(mapping, name, catalog)) return false
  if (!namesShow(mapping, name.proof)) return false
  return (
    identifiesAlternate(mapping, name.proof) ||
    (catalogMatch(mapping, name.proof, catalog) &&
      numberedFile(mapping, file, own))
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
    if (!release || !identifiesAlternate(mapping, words(release, true).proof))
      return
    return matchesEpisode(mapping, release, catalog) ? release : undefined
  }
  if (matchesEpisode(mapping, filename, catalog)) return filename
  if (!release || catalog?.episode !== mapping.alternate.episode) return
  const name = words(filename, true)
  if (
    namesShow(mapping, name.proof) &&
    numberedFile(mapping, filename) &&
    !release.includes('://') &&
    numberedFile(mapping, release, false) &&
    !conflicts(mapping, name, catalog) &&
    matchesEpisode(mapping, release, catalog, false)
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
  const filename = words(stream.filename ?? stream.release ?? '', true)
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
  const name = words(filename, true).proof
  const mapping = mappings.find((m) => namesShow(m, name))
  if (!mapping) return false
  const identity = name.split(' ').includes(mapping.former.year)
    ? 'former'
    : 'alternate'
  return !conflicts(mapping, words(parts.join(' ')), catalog, identity)
}

// The two provider episodes share a code. A raw listing can still name
// the alternate episode before the service supplies the physical paths.
export function alternateEpisode(
  expected: string,
  { release, catalogEpisode }: Pick<Stream, 'release' | 'catalogEpisode'>,
) {
  const mapping = mappings.find(
    ({ provider }) =>
      [provider.season, provider.episode].join(':') === expected,
  )
  if (!mapping) return
  const proof = words(release ?? '').proof
  const episode = mapping.alternate.episode
  if (
    catalogEpisode?.episode === episode ||
    proof.split(' ').includes(episode) ||
    (namesShow(mapping, proof) && identifiesAlternate(mapping, proof))
  )
    return (path: string) =>
      !conflicts(mapping, words(path, true), catalogEpisode ?? { episode })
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

// Keep separators until ranges have been checked. A date also has
// two short numbers joined by a dash, but carries catalog evidence only.
function conflictingMarkers(fields: string, season: number, episode: number) {
  const markers = withoutVideoTags(fields).replace(
    /\b(?:19|20)\d\d[ .-]\d\d[ .-]\d\d\b/g,
    ' ',
  )
  const isAbsolute = (number: number) =>
    knownAbsolute(fields, season, episode, number)
  const codes = markers.replace(/\bs\d+e(\d+)/g, ' e$1 ')
  for (const [, value] of codes.matchAll(/\be(\d{1,3})\b/g)) {
    const number = Number(value)
    if (number !== episode && !isAbsolute(number)) return true
  }
  const ranges = markers.matchAll(
    /\b(s\d+(?=e))?e?(\d{1,3})\b(?=[\s.()[\]{}]*[-–—+&][\s.()[\]{}]*(s\d+(?=e))?e?(\d{1,3})\b)/g,
  )
  return [...ranges].some((range) => !isOneEpisode(range, episode, isAbsolute))
}

// The absolute number beside the file's own code is one episode. Beside a
// plain 13 it reads as a range.
function isOneEpisode(
  [, code, first, otherCode, last]: RegExpExecArray,
  episode: number,
  isAbsolute: (number: number) => boolean,
) {
  const from = Number(first)
  const to = Number(last)
  if (from === episode && to === episode) return true
  if (from === episode) return Boolean(code) && isAbsolute(to)
  return Boolean(otherCode) && to === episode && isAbsolute(from)
}

// Undefined means unnumbered. Null vetoes conflicting codes.
function analyzeEpisodes(fields: string) {
  const codes = [...fields.matchAll(/\bs(\d+)e(\d+)/g)]
  const [first] = codes
  if (!first) return undefined
  const season = Number(first[1])
  const episode = Number(first[2])
  for (const [, series, position] of codes)
    if (Number(series) !== season || Number(position) !== episode) return null
  if (conflictingSeason(fields, season)) return null
  if (conflictingMarkers(fields, season, episode)) return null
  return [season, episode].join(':')
}

export function episodeCode(path = '') {
  return analyzeEpisodes(releaseFields(path, []))
}
