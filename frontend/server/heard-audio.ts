// The languages of a file, for a play to rank by (#3778): the ones its own
// tracks were found to have, else the ones its listing names. A listing that
// names none is taken for English, but not on a title made in another
// language: there it says nothing until someone reads the file.
import { languageBase, namesLanguage } from '@filmes/finder/source-details'
import type { Stream } from './addons/stremio'
import { isDirect, type DirectHttp } from './direct-http'
import { heardIn, linkAudio, speaksAny, type AskedAudio } from './direct-tracks'
import { knownTracks, type FileTracks } from './file-tracks'
import { playbackFile, tracksFile } from './playback-file'
import {
  castTracksPlay,
  withTrackCodecs,
  type StatedRelease,
} from './self-sufficient'
import type { SourceKind } from './source-kind'

type Listed = {
  kind?: SourceKind
  hash: string
  index?: number
  place?: number
  direct?: DirectHttp
  /** The languages its listing names. */
  audio?: readonly string[]
  /** `audio` is only a guess. */
  assumedAudio?: true
}

/** The languages the tracks give the file. Where one of them states none, the
 * listing may be right about it, when it names any. */
function heardOf({ audio = [], assumedAudio }: Listed, tracks?: FileTracks) {
  if (!tracks) return undefined
  const heard = heardIn(tracks)
  const unsaid = tracks.audio.some(
    ({ language, role }) =>
      language === null && (role === 'main' || role === null),
  )
  const named = audio.length > 0 && !assumedAudio
  return heard.length && !(unsaid && named) ? heard : undefined
}

/** What the tracks of each of `files` say it has; the others are absent. A
 * link keeps its own (`linkAudio`). */
export function tracksByFile<F extends Listed>(files: readonly F[]) {
  const listed = files
    .filter((file) => !isDirect(file))
    .map((file) => ({ file, id: tracksFile(file) }))
  const tracks = listed.length
    ? knownTracks(listed.map(({ id }) => id))
    : new Map<string, FileTracks>()
  return new Map(
    listed.flatMap(({ file, id }) => {
      const found = tracks.get(id)
      return found ? [[file, found] as const] : []
    }),
  )
}

export function knownAudio<F extends Listed>(files: readonly F[]) {
  const known = new Map<F, string[]>()
  for (const [file, tracks] of tracksByFile(files)) {
    const heard = heardOf(file, tracks)
    if (heard) known.set(file, heard)
  }
  return known
}

type Asked = AskedAudio & {
  capabilities?: { skipUnplayable?: true; cast?: boolean }
  /** The title's original languages, when they are known. */
  original?: readonly string[]
  /** "Só estes": no guess is enough to start a file (#3937). */
  onlyAudio?: boolean
  verifyOriginal?: boolean
}

const isEnglish = (tag: string) => languageBase(tag) === 'en'

/** Whether a listing that names no language says nothing: the title was not
 * made in English, and English is not what is asked for. With "Só estes" only
 * a title made in English lets it pass for English. */
function namesNothing({
  original = [],
  language,
  requestedAudio,
  onlyAudio,
}: Asked) {
  if (onlyAudio) return !original.some(isEnglish)
  const asked = [requestedAudio ?? language ?? []].flat()
  return (
    original.some((tag) => namesLanguage(tag)) &&
    ![...original, ...asked].some(isEnglish)
  )
}

type Told = {
  audio: string[]
  assumedEnglish?: boolean
  ambiguousAudio?: boolean
  audioClaims?: Stream['audioClaims']
  heard?: string[]
  unstatedAudio?: true
}

function playbackCodecs<S extends StatedRelease>(
  listing: S,
  tracks: FileTracks | undefined,
  capabilities: Asked['capabilities'],
): S {
  if (!tracks || !(capabilities?.skipUnplayable || capabilities?.cast))
    return listing
  const read = withTrackCodecs(listing, tracks)
  return capabilities.cast && !castTracksPlay(tracks)
    ? { ...read, castIncompatible: true }
    : read
}

// MULTI can omit the original, even when the only named language is a dub.
// Keep the listing intact and inspect only on routes that can read tracks.
function needsInspection(stream: Told, silent: boolean, asked: Asked) {
  if (silent && !stream.audio.length) return true
  if (asked.verifyOriginal && stream.ambiguousAudio) return true
  return (
    asked.verifyOriginal &&
    stream.audioClaims?.some(
      (claim) => !claim.audio.length || claim.ambiguousAudio,
    )
  )
}

/** `streams` with what is known of the audio of each. `reads`: whether the
 * server reads the file before it plays. */
export function withHeardAudio<S extends Listed & Told & StatedRelease>(
  streams: readonly S[],
  asked: Asked,
  reads: (stream: S) => boolean,
): S[] {
  const known = tracksByFile(streams)
  const silent = asked.verifyOriginal || namesNothing(asked)
  // Once she stopped waiting for a language, any other will do.
  const waitsForAudio = (stream: S) =>
    asked.avoidAudio === undefined && reads(stream)
  return streams.map((listing) => {
    const tracks = known.get(listing)
    const stream = playbackCodecs(listing, tracks, asked.capabilities)
    const heard = heardOf(stream, tracks)
    const unstated = !heard && needsInspection(stream, silent, asked)
    if (!heard && !unstated) return stream
    const asks = unstated && waitsForAudio(stream)
    return {
      ...stream,
      assumedEnglish: undefined,
      ...(heard && { heard }),
      ...(asks && { unstatedAudio: true as const }),
    }
  })
}

/** Whether only reading the file says which language it has. */
export const isUnstated = (file: Pick<Told, 'unstatedAudio' | 'heard'>) =>
  file.unstatedAudio === true && !file.heard

/** Whether its listing leaves the languages open: it says "Multi", or
 * nothing. */
export const isUnclear = (
  file: Pick<Told, 'unstatedAudio' | 'heard'> & { saysMulti?: boolean },
) => file.saysMulti === true || isUnstated(file)

/** The languages the file has, as far as anyone knows. */
export const audioOf = ({ audio, heard }: Pick<Told, 'audio' | 'heard'>) =>
  heard ?? audio

type File = Listed &
  Pick<Told, 'audio' | 'heard' | 'unstatedAudio'> & {
    saysMulti?: boolean
  }

/** Whether the listing or the tracks of the file say that it may have one of
 * the `languages`. A debrid's "Multi" says no more than the ones it names. */
export function mayHaveOneOf(file: File, languages: readonly string[]) {
  const learned = linkAudio(file)
  if (learned) return speaksAny(learned, languages)
  return (
    speaksAny(audioOf(file), languages) ||
    (isDirect(file) ? isUnclear(file) : isUnstated(file))
  )
}

/** Whether the file is unstated, and so gives way unread. Not the last one she
 * watched of the title: that one waits only for proof (#2705). */
export const yieldsUnread = (
  file: File,
  { preferredFile }: { preferredFile?: string },
) => isUnstated(file) && playbackFile(file) !== preferredFile

/** A missing codec is no refusal. Keep the open file for fallback while
 * another ready copy at the same quality can satisfy the same request. */
export function knownAlternative(
  file: StatedRelease,
  next: (File & StatedRelease & { camera?: true }) | undefined,
  languages?: readonly string[],
) {
  return (
    !file.codec &&
    next?.codec &&
    !next.camera &&
    next.resolution === file.resolution &&
    (!languages || speaksAny(linkAudio(next) ?? audioOf(next), languages))
  )
}
