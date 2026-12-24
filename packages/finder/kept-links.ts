// The Real-Debrid link each title last played from in this browser (#2889):
// its next play starts from it while the server is asked, as on the phone
// and the TV (#2846). Signing out forgets them all.

import type { Source } from './web-player'

type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** What of a source outlives the play; the server says the rest again. */
export type KeptSource = Pick<
  Source,
  | 'url'
  | 'fileId'
  | 'linkId'
  | 'next'
  | 'audio'
  | 'originalAudio'
  | 'container'
  | 'file'
  | 'sourceDetails'
> & {
  /** Real-Debrid's name for the download, to ask its converted version. */
  download?: string
}
type Kept = { key: string; at: number; source: KeptSource }

const KEY = 'finder:links'
const KEPT = 20
const KEPT_MS = 7 * 24 * 3_600_000

function read(storage: BrowserStorage | undefined, now: number): Kept[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]')
    if (!Array.isArray(kept)) return []
    return (kept as Partial<Kept>[]).filter(
      (k): k is Kept =>
        typeof k?.key === 'string' &&
        typeof k.at === 'number' &&
        now - k.at < KEPT_MS &&
        typeof k.source?.url === 'string',
    )
  } catch {
    return []
  }
}

function write(storage: BrowserStorage | undefined, kept: Kept[]) {
  try {
    if (kept.length) storage?.setItem(KEY, JSON.stringify(kept))
    else storage?.removeItem(KEY)
  } catch {
    /* The next play searches, as before. */
  }
}

/** Keeps the link of what plays; anything else that plays (a torrent, the
 * Motor's address, a file of hers) forgets the title's. */
export function keepLink(
  storage: BrowserStorage | undefined,
  key: string,
  source: Source,
  now = Date.now(),
) {
  const others = read(storage, now).filter((k) => k.key !== key)
  if (source.local || source.supplied || !/^https?:/.test(source.url))
    return write(storage, others)
  const { url, fileId, linkId, next, audio, originalAudio, container, file } =
    source
  const kept: KeptSource = {
    url,
    fileId,
    linkId,
    next,
    audio,
    originalAudio,
    container,
    file,
    sourceDetails: source.sourceDetails?.filter((d) => d.fileId === fileId),
    download: source.converted?.download,
  }
  write(storage, [{ key, at: now, source: kept }, ...others].slice(0, KEPT))
}

export const keptLink = (
  storage: BrowserStorage | undefined,
  key: string,
  now = Date.now(),
) => read(storage, now).find((k) => k.key === key)?.source

export function forgetLink(storage: BrowserStorage | undefined, key: string) {
  write(
    storage,
    read(storage, Date.now()).filter((k) => k.key !== key),
  )
}

export const forgetLinks = (storage: BrowserStorage | undefined) =>
  write(storage, [])
