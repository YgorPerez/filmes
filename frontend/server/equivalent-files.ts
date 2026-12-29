// Which files of a play may stand for one another on an automatic resume
// (#4960), and how one goes ahead of an equivalent that opened slower. Whether
// a file is direct, ready and in the wanted language is `sources.ts`'s to say.
import { languageCode, type Stream } from './addons/stremio'
import { heardIn } from './direct-tracks'
import type { FileTracks } from './file-tracks'
import { isUsenet } from './source-kind'

/** What a release name says of the scene, the picture and the words on it that
 * no field of the file has: another cut moves the saved place, and burned-in
 * subtitles stay on. It is read in `plainName`. */
const VERSION = new RegExp(
  [
    'extended|estendid[oa]|uncut|unrated|theatrical|ultimate|redux|directors?|dc|imax|open ?matte',
    'remaster\\w*|restored|upscal\\w*|colou?ri[sz]ed',
    // Whatever it is called: "Rogue Cut", "Special Edition".
    '[\\p{L}\\p{N}]+ (?:cut|edition|version)|\\p{L}+ ending',
    '(?:part|parte|pt|cd|dis[ck]) ?(?:\\d+|[ivx]+|one|two|three)',
    '3d|h(?:alf)? ?(?:sbs|ou)',
    '(?:hard|hc|kor) ?subs?(?:bed)?|hc|hardcoded|legendad[oa]|commentary|dub(?:bed)?',
    '(?:10|12) ?bits?|hi10p?|(?:4[89]|50|59|60|120)(?: \\d+)? ?fps',
  ]
    .map((some) => `(?<= )(?:${some})(?= )`)
    .join('|'),
  'gu',
)

/** Where the picture came from: a disc and a stream are not the same quality. */
const SOURCE =
  /(?<= )(?:(?:bd|uhd)? ?remux|blu ?ray|(?:bd|br|hd|dvd|web|tv|uhd) ?rip|web ?dl|web|hdtv|dvd)(?= )/g

/** The languages, and the dubs of one, that the addons' parser has no code
 * for. */
const OTHER_LANGUAGES: [RegExp, string][] = [
  [/^(?:tam|tamil)$/, 'ta'],
  [/^(?:tel|telugu)$/, 'te'],
  [/^(?:mal|malayalam)$/, 'ml'],
  [/^(?:kan|kannada)$/, 'kn'],
  [/^(?:ben|bengali)$/, 'bn'],
  [/^(?:mar|marathi)$/, 'mr'],
  [/^(?:pun|punjabi)$/, 'pa'],
  [/^(?:urd|urdu)$/, 'ur'],
  [/^(?:cat|catalan)$/, 'ca'],
  [/^(?:mandarin|cantonese|lektor|truefrench|vostfr|vf[fiq2]?)$/, '$&'],
]
const languageNamed = (word: string) => {
  const [pattern, code] =
    OTHER_LANGUAGES.find(([other]) => other.test(word)) ?? []
  return pattern ? word.replace(pattern, code!) : languageCode(word)
}

/** The names of the file in small letters, with one space around each word: a
 * release joins them with anything. */
const plainName = ({ release = '', filename = '' }: Stream) =>
  ` ${release} \n ${filename} `
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\n]+/gu, ' ')
    .replace(/ director s /g, ' directors ')
    .replace(/ pt br /g, ' ptbr ')

const said = (words: readonly string[] | null) =>
  [...new Set(words?.map((word) => word.replaceAll(' ', '')))].sort()

/** What the name of a file says a viewer would notice. */
export function namedLikeness(s: Stream) {
  const name = plainName(s)
  return JSON.stringify([
    s.kind,
    s.resolution,
    s.codec,
    s.hdr,
    s.audioCodec,
    s.channels,
    said(name.match(VERSION)),
    said(name.match(SOURCE)),
    said(name.split(/\s+/).flatMap((word) => languageNamed(word) ?? [])),
  ])
}

/** Whether a name or the tracks settle everything two files are compared by. A
 * file with two languages starts in whichever comes first. */
const isDefinite = (s: Stream) =>
  Boolean(s.resolution && s.codec && s.audioCodec) &&
  // Few addons give the place of an NZB's file, which is mostly the only one.
  (s.index !== undefined || isUsenet(s)) &&
  !s.camera &&
  (s.heard !== undefined || (!s.ambiguousAudio && s.audio.length <= 1))

/** What a viewer could tell one file from another by. */
type Likeness = { named: string; size?: number; tracks?: FileTracks }

/** The likeness of a file; none when nobody can be sure of it. Seeds and the
 * addons that list it are not in it. `ranked`: what the order knows of it. */
export const likenessOf = (
  s: Stream,
  tracks: FileTracks | undefined,
  ranked: unknown,
): Likeness | undefined =>
  isDefinite(s)
    ? {
        named: JSON.stringify([
          ranked,
          namedLikeness(s),
          s.audio,
          s.assumedEnglish,
        ]),
        size: s.size,
        tracks,
      }
    : undefined

/** How much of the greater file the other has to have: the same picture encoded
 * again differs by less than a viewer sees. */
const SAME_SIZE = 0.8

/** Whether two files are about as large; one of unknown size is only like
 * another of unknown size. */
export const sameSize = (a?: number, b?: number) =>
  a === undefined || b === undefined
    ? a === b
    : Math.min(a, b) >= SAME_SIZE * Math.max(a, b)

/** What the tracks say. The width goes in steps: encoders crop a few pixels
 * differently. */
const readOf = ({ video, audio }: FileTracks) =>
  JSON.stringify([
    Math.round((video?.width ?? 0) / 160),
    audio.map(({ language, codec, channels }) => [language, codec, channels]),
  ])

/** Tracks that state no language prove nothing against a file nobody read:
 * both are still known only by their names. */
function sameTracks(a?: FileTracks, b?: FileTracks) {
  if (a && b) return readOf(a) === readOf(b)
  const read = a ?? b
  return !read || !heardIn(read).length
}

const isAlike = (a: Likeness, b: Likeness) =>
  a.named === b.named &&
  sameSize(a.size, b.size) &&
  sameTracks(a.tracks, b.tracks)

/** The group of each file, by its place; none for one without a likeness. Being
 * alike does not chain (10 GB, 8.5 GB and 7 GB), so a file enters the first
 * group where it is like every other: any two of a group are alike. */
export function groupsOf(files: readonly (Likeness | undefined)[]) {
  const groups: Likeness[][] = []
  return files.map((file) => {
    if (!file) return undefined
    const found = groups.findIndex((group) =>
      group.every((other) => isAlike(file, other)),
    )
    if (found < 0) return groups.push([file]) - 1
    groups[found]!.push(file)
    return found
  })
}

/** `ranked` with each file ahead of the first of its `group` whose `pace` is
 * greater. Nothing else moves, and equal paces keep their order. */
export function leadEquivalents<T extends { group?: number; pace: number }>(
  ranked: readonly T[],
) {
  const files: T[] = []
  for (const file of ranked) {
    const { group, pace } = file
    const at =
      group === undefined
        ? -1
        : files.findIndex((other) => other.group === group && other.pace > pace)
    files.splice(at < 0 ? files.length : at, 0, file)
  }
  return files
}
