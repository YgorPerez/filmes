import { languageBase } from '@filmes/finder/source-details'
import type { Stream } from './addons/stremio'
import { isDirect } from './direct-http'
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
 * (#2705). `holds`: whether an account has the file: Real-Debrid does not say
 * what else it has ready. It is asked only while its answer may change which. */
export function atLastHeight<
  T extends Pick<
    Stream,
    'hash' | 'index' | 'audio' | 'heard' | 'resolution' | 'direct'
  > & {
    toFetch?: true
    tooHeavy?: true
  },
>(files: T[], asked: Asked, holds: (file: T) => boolean = () => false): T[] {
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
  const keepsIt = last && (pickedFile || !heard(last).length)
  const those = files.filter(hers)
  if (keepsIt || !those.length) return there
  if (!those.some((file) => file.resolution === lastHeight)) return files
  // Nobody picked it, and the network carries none of that height (#5448).
  if (
    there.every(({ tooHeavy }) => tooHeavy) &&
    those.some(({ tooHeavy, toFetch }) => !tooHeavy && !toFetch)
  )
    return files
  if (those.every((file) => file.resolution === lastHeight)) return there
  const isReady = (file: T) => hers(file) && !file.toFetch
  // Nothing is added to an account for these.
  const isSure = (file: T) => isReady(file) && (holds(file) || isDirect(file))
  // The last height first: with hers there, no other entry is read.
  for (const is of [isSure, isReady, hers]) {
    if (there.some(is)) return there
    if (files.some(is)) return files
  }
  return there
}

/** The files with those at the last height first. It is a preference that nobody
 * stated: the others stay, and play when none of these is ready (#6242). */
export function lastHeightFirst<
  T extends Parameters<typeof atLastHeight>[0][number],
>(files: T[], asked: Asked, holds?: (file: T) => boolean) {
  const there = atLastHeight(files, asked, holds)
  // The file that she picked is no preference.
  if (asked.pickedFile) return there
  const those = new Set(there)
  return [...those, ...files.filter((file) => !those.has(file))]
}

/** The most entries read for one choice by the last height. */
const MOST_READ = 3
/** The time for all of them. After it the list of the account is believed. */
const READ_MS = 1500

/** Which of the files said to be held an entry really has. Real-Debrid lists
 * torrents, and keeps of each only the files chosen in it: an entry of a season
 * may have another episode (#4669). `read` tells of one file, and `choose` says
 * which ones the choice goes by, with what is known so far. */
export async function heldFiles<T extends Parameters<typeof playbackFile>[0]>(
  choose: (holds: (file: T) => boolean) => void,
  read: (file: T, signal: AbortSignal) => Promise<boolean>,
) {
  const known = new Map<string, boolean>()
  const said = (file: T) => known.get(playbackFile(file)) ?? true
  const { promise: over, resolve } = Promise.withResolvers<true>()
  // Whoever opens the file then asks anew: the look that hung is no answer.
  const stop = new AbortController()
  const timer = setTimeout(() => {
    resolve(true)
    stop.abort(new DOMException('Looked too long', 'TimeoutError'))
  }, READ_MS)
  while (known.size < MOST_READ) {
    const asked = new Map<string, T>()
    choose((file) => {
      const id = playbackFile(file)
      const room = known.size + asked.size < MOST_READ
      if (!known.has(id) && room) asked.set(id, file)
      return said(file)
    })
    if (!asked.size) break
    await Promise.all(
      [...asked].map(async ([id, file]) =>
        known.set(id, await Promise.race([read(file, stop.signal), over])),
      ),
    )
  }
  clearTimeout(timer)
  return said
}
