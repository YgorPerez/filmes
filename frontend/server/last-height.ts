import { languageBase } from '@filmes/finder/source-details'
import type { Stream } from './addons/stremio'
import { askedLanguages, linkAudio, type AskedAudio } from './direct-tracks'
import { audioOf } from './heard-audio'
import { playbackFile, type LastFile } from './playback-file'

type Asked = LastFile &
  AskedAudio & {
    /** The height that played last in this title, which nobody picked. */
    lastHeight?: number
    /** The request says no language, and takes what is ready. */
    anyReadyFirst?: boolean
  }

/** The files at the height that played last, for a title she comes back to. Her
 * language is chosen before it (#4669): with none in it there, and one at
 * another height, that height keeps none out. The last file still holds it when
 * she picked it, or when nobody knows its language (#2705). */
export function atLastHeight<
  T extends Pick<Stream, 'hash' | 'index' | 'audio' | 'heard' | 'resolution'>,
>(files: T[], asked: Asked): T[] {
  const { lastHeight, preferredFile, pickedFile, avoidAudio } = asked
  if (lastHeight === undefined) return files
  const there = files.filter((file) => file.resolution === lastHeight)
  if (asked.anyReadyFirst) return there
  const languages = avoidAudio ? [avoidAudio] : askedLanguages(asked)
  if (!languages) return there
  const heard = (file: T) => linkAudio(file) ?? audioOf(file)
  const hers = (file: T) => {
    const audio = heard(file)
    const speaks = audio.some((tag) =>
      languages.some((one) => languageBase(one) === languageBase(tag)),
    )
    return avoidAudio ? audio.length > 0 && !speaks : speaks
  }
  const last = there.find((file) => playbackFile(file) === preferredFile)
  const holds = last && (pickedFile || !heard(last).length)
  return holds || there.some(hers) || !files.some(hers) ? there : files
}
