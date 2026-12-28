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
 * language is chosen before it, and what is ready in it before a download (#4669):
 * the height keeps none out while another one has the better file of hers. The
 * last file still holds it when she picked it, or when nobody knows its language
 * (#2705). */
export function atLastHeight<
  T extends Pick<
    Stream,
    'hash' | 'index' | 'audio' | 'heard' | 'resolution'
  > & {
    toFetch?: true
  },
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
  const isReady = (file: T) => hers(file) && !file.toFetch
  const best = files.some(isReady) ? isReady : hers
  return holds || there.some(best) || !files.some(best) ? there : files
}
