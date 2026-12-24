// Which of a title's files are known to play by themselves for whoever asks
// (#3315): the Faixas do arquivo kept for every Casa, judged by
// `self-sufficient.ts` for this browser and this language.
import { languageBase } from '@filmes/finder/source-details'
import type { Stream } from './addons/stremio'
import { knownTracks } from './file-tracks'
import { playbackFile } from './playback-file'
import { selfSufficient, wantsSelfSufficient } from './self-sufficient'
import type { Ranking } from './sources'

type Asked = Omit<Ranking, 'debrid' | 'cached'>

/** The language each of `streams` known to play by itself is heard in; the
 * others are absent. A stream that does not say which file of the torrent it
 * is may stand for another one, and is never known. */
export function knownSufficient<S extends Stream>(
  streams: readonly S[],
  asked: Asked,
): ReadonlyMap<S, string> {
  const found = new Map<S, string>()
  if (!wantsSelfSufficient(asked)) return found
  const { capabilities = {}, requestedAudio } = asked
  const language = requestedAudio ?? asked.language
  const files = streams
    .filter(({ index }) => index !== undefined)
    .map((stream) => ({ stream, id: playbackFile(stream) }))
  const known = knownTracks(files.map(({ id }) => id))
  for (const { stream, id } of files) {
    const tracks = known.get(id)
    const heard = tracks?.audio[0]?.language
    if (
      tracks &&
      heard &&
      selfSufficient(tracks, { language, stated: stream, capabilities })
    )
      found.set(stream, heard)
  }
  return found
}

/** `stream` as one known to be heard in `heard`: its list of languages has it,
 * whatever the release says. */
export const asKnown = <S extends Stream>(stream: S, heard: string) => ({
  ...stream,
  audio: stream.audio.some((tag) => languageBase(tag) === languageBase(heard))
    ? stream.audio
    : [...stream.audio, heard],
  selfSufficient: true as const,
})
