// Which files of a play may stand for one another on an automatic resume
// (#4960), and how one goes ahead of an equivalent that opened slower. Whether
// a file is direct, ready and in the wanted language is `sources.ts`'s to say.
import type { Stream } from './addons/stremio'
import { knownTracks } from './file-tracks'
import { mayBeDefinite, playbackFile } from './playback-file'

/** What a release name says of the scene, the picture and the words on it that
 * no field of the file has: another cut moves the saved place, and burned-in
 * subtitles stay on. */
const VERSION =
  /\b(?:extended|uncut|unrated|theatrical|director'?s|final[ .]cut|special[ .]edition|imax|open[ .-]?matte|3d|h-?sbs|h-?ou|(?:hard|hc|kor)-?subs?(?:bed)?|hc|legendad[oa]|commentary|cd ?\d|(?:10|12)[ .-]?bits?|hi10p?|(?:4[89]|50|59|60|120)[ .]?fps)\b/gi

/** The languages the addons' parser does not read in a release name: a file
 * that names one passes for English. */
const LANGUAGE =
  /\b(?:(?:true)?french|vf[fiq2]?|vostfr|hindi|tamil|telugu|japanese|jpn|korean|kor|chinese|polish|lektor|dutch|swedish|danish|norwegian|finnish|czech|hungarian|turkish|greek|hebrew|arabic|persian|ukrainian|ukr|romanian|thai|vietnamese|indonesian)\b/gi

function versionOf({ release = '', filename = '' }: Stream) {
  const name = `${release}\n${filename}`.toLowerCase()
  const words = [VERSION, LANGUAGE].flatMap((some) => name.match(some) ?? [])
  return [...new Set(words.map((word) => word.replace(/[ .'-]/g, '')))].sort()
}

/** What the tracks of the file say, once somebody read them. The width goes in
 * steps: encoders crop a few pixels differently. */
function readOf(s: Stream) {
  const id = playbackFile(s)
  const tracks = knownTracks([id]).get(id)
  return (
    tracks && [
      Math.round((tracks.video?.width ?? 0) / 160),
      tracks.audio.map(({ language, codec, channels }) => [
        language,
        codec,
        channels,
      ]),
    ]
  )
}

/** Whether a name or the tracks settle everything two files are compared by. A
 * file with two languages starts in whichever comes first. */
const isDefinite = (s: Stream) =>
  Boolean(s.resolution && s.codec && s.audioCodec) &&
  mayBeDefinite(s) &&
  !s.camera &&
  (s.heard !== undefined || (!s.ambiguousAudio && s.audio.length <= 1))

/** What the name of a file says a viewer would notice, but for the language. */
export const namedLikeness = (s: Stream) => [
  s.kind,
  s.resolution,
  s.codec,
  s.hdr,
  s.audioCodec,
  s.channels,
  versionOf(s),
]

/** What two files share when a viewer cannot tell one from the other; none for
 * a file that nobody can be sure of. Seeds and the addons that list it are not
 * in it. */
export const likenessOf = (s: Stream) =>
  isDefinite(s)
    ? [...namedLikeness(s), s.audio, s.assumedEnglish, readOf(s)]
    : undefined

/** `ranked` with each file ahead of the first of its `groupOf` whose `paceOf` is
 * greater. Nothing else moves, and equal paces keep their order. */
export function leadEquivalents<T>(
  ranked: readonly T[],
  groupOf: (file: T) => string | undefined,
  paceOf: (file: T) => number,
) {
  const files: { file: T; group?: string; pace: number }[] = []
  for (const file of ranked) {
    const [group, pace] = [groupOf(file), paceOf(file)]
    const at =
      group === undefined
        ? -1
        : files.findIndex((other) => other.group === group && other.pace > pace)
    files.splice(at < 0 ? files.length : at, 0, { file, group, pace })
  }
  return files.map(({ file }) => file)
}
