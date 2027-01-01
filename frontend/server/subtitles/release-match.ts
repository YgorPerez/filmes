// How closely a subtitle's release name matches the file that plays (#2640):
// without the file's hash, a subtitle made for the same release (the same
// group, the same service and kind of source) keeps its timing, and serves as
// the reference the others align to.

type Parts = {
  group?: string
  service?: string
  medium?: string
  resolution?: string
}

/** Streaming services, whose cut and timing a WEB release keeps. */
const SERVICES = new Set([
  'amzn',
  'nf',
  'dsnp',
  'hmax',
  'max',
  'atvp',
  'hulu',
  'pcok',
  'pmtp',
  'stan',
  'crav',
  'glbp',
])

/** The kind of source; WEB-DL and WEBRip of one service share their timing. */
const MEDIA: [RegExp, string][] = [
  [/^(?:web(?:-?dl|-?rip)?|webdl|webrip)$/, 'web'],
  [/^(?:blu-?ray|bdrip|brrip|bdremux|bd|remux)$/, 'bluray'],
  [/^(?:hdtv|pdtv|sdtv|hdtvrip)$/, 'hdtv'],
  [/^(?:dvd(?:rip|scr|r)?|dvd9|dvd5)$/, 'dvd'],
  [/^(?:cam|hdcam|ts|hdts|telesync|tc|hdtc)$/, 'cam'],
]

/** Where the title ends: an episode, a year or a resolution. A service's
 * code before it is a word of the title (`Mad.Max`). */
const TITLE_END = /^(?:s\d+e\d+|(?:19|20)\d\d|\d{3,4}[pi])$/

/** Words a name ends with that are no group: `…1080p.WEB-DL`. */
const NOT_GROUPS = new Set(['dl', 'rip', 'web', 'x264', 'x265', 'h264', 'h265'])

function partsOf(name: string): Parts {
  const plain = name
    .trim()
    .replace(/\.(?:mkv|mp4|avi|m4v|srt|ass|ssa|sub|vtt)$/i, '')
  const words = plain
    .toLowerCase()
    .split(/[\s._[\]()]+/)
    .filter(Boolean)
  const pieces = words.flatMap((word) => [word, ...word.split('-')])
  const group = /-([a-z0-9]+)$/i.exec(plain)?.[1]?.toLowerCase()
  const resolution =
    /\b(2160|1080|720|576|480)[pi]\b/i.exec(plain)?.[1] ??
    (/\b4k\b/i.test(plain) ? '2160' : undefined)
  return {
    group: group && !NOT_GROUPS.has(group) ? group : undefined,
    service: words
      .slice(
        Math.max(
          0,
          words.findIndex((word) => TITLE_END.test(word)),
        ),
      )
      .find((word) => SERVICES.has(word)),
    medium: pieces
      .map((piece) => MEDIA.find(([pattern]) => pattern.test(piece))?.[1])
      .find(Boolean),
    resolution,
  }
}

const WEIGHTS: Record<keyof Parts, number> = {
  group: 8,
  service: 4,
  medium: 2,
  resolution: 1,
}

/** How much of `subtitle`'s release the file's `release` shares: the group
 * counts most, then the service, the kind of source and the resolution. */
function releaseScore(release: string, subtitle?: string) {
  if (!subtitle) return 0
  const file = partsOf(release)
  const other = partsOf(subtitle)
  return (Object.keys(WEIGHTS) as (keyof Parts)[]).reduce(
    (score, part) =>
      file[part] && file[part] === other[part] ? score + WEIGHTS[part] : score,
    0,
  )
}

/** The same release, as far as its timing goes: the same group, or the same
 * service and kind of source. */
export const sameRelease = (release: string, subtitle?: string) =>
  releaseScore(release, subtitle) >= WEIGHTS.service + WEIGHTS.medium

/** Sources timed apart from the rest: a DVD often runs at 25 fps, 4% faster
 * than the film, and a recording in a cinema starts anywhere. */
const APART = new Set(['dvd', 'cam'])
/** Sources that show the film at its own speed. */
const FILM_SPEED = new Set(['web', 'bluray', 'hd'])

/** The kind of source a file came from; with only its resolution to tell, one
 * too small for HD is taken for a DVD's. */
function sourceOf(release = '') {
  const { medium, resolution } = partsOf(release)
  if (medium || !resolution) return medium
  return Number(resolution) < 720 ? 'dvd' : 'hd'
}

/** What the kind of source says of a subtitle's timing when the names share
 * nothing more (#5431): 1 when it runs at the file's speed, -1 when it is a
 * DVD's or a cinema recording's and the file is not, else 0. A file that does
 * not say what it came from is not taken for either. */
function speedMatch(release?: string, subtitle?: string) {
  const file = sourceOf(release)
  const other = partsOf(subtitle ?? '').medium
  if (!other) return 0
  if (APART.has(other)) return file === other ? 1 : -1
  return file && FILM_SPEED.has(file) && FILM_SPEED.has(other) ? 1 : 0
}

/** The offers with the ones found by the hash first, then each language in
 * the order it first appears (pt-BR before pt), then by how closely their
 * release matches the file's, then by the speed of their source; the order
 * they came in otherwise. */
export function byRelease<
  T extends { match: string; language: string; release?: string },
>(offers: T[], release?: string): T[] {
  const languages = [...new Set(offers.map((o) => o.language))]
  const key = (o: T) => [
    o.match === 'hash' ? 0 : 1,
    languages.indexOf(o.language),
    release ? -releaseScore(release, o.release) : 0,
    -speedMatch(release, o.release),
  ]
  return offers
    .map((offer, index) => ({ offer, index, key: key(offer) }))
    .sort(
      (a, b) =>
        a.key.reduce((found, value, i) => found || value - b.key[i]!, 0) ||
        a.index - b.index,
    )
    .map(({ offer }) => offer)
}

/** Words of a name that say it is another cut, or a file with its own start. */
const EDITIONS =
  /^(?:extended|unrated|uncut|theatrical|directors?|final|remastered|imax|special|ultimate|open|korsub|hc)$/

const editionOf = (name: string) =>
  [...new Set(name.toLowerCase().split(/[^a-z0-9]+/))]
    .filter((word) => EDITIONS.test(word))
    .sort()
    .join()

/** Whether a subtitle can say when the lines of the file are (#5461): made for
 * the same group or service, or only for the same kind of source. Null for
 * another cut or kind of source: a DVD's or a cinema recording's says nothing
 * of another file, nor of one that does not say what it is. */
export function referenceFor(
  release: string,
  subtitle?: string,
): 'release' | 'source' | null {
  if (!subtitle || editionOf(release) !== editionOf(subtitle)) return null
  const file = partsOf(release)
  const other = partsOf(subtitle)
  const apart = other.medium === 'dvd' || other.medium === 'cam'
  if (other.medium !== file.medium && (apart || (other.medium && file.medium)))
    return null
  if (sameRelease(release, subtitle)) return 'release'
  return file.medium && other.medium && !apart ? 'source' : null
}
