// The Real-Debrid link each title last played from in this browser (#2889):
// its next play starts from it while the server is asked, as on the phone
// and the TV (#2846). Signing out forgets them all.

import { LINKS_KEY as KEY, forgetLinks } from './forget-links.ts'
import type { Source } from './web-player'

type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** What of a source outlives the play; the server says the rest again. */
export type KeptSource = Pick<
  Source,
  | 'url'
  | 'fileId'
  | 'linkId'
  | 'debridRef'
  | 'next'
  | 'audio'
  | 'originalAudio'
  | 'guessedOriginal'
  | 'container'
  | 'file'
  | 'sourceDetails'
  | 'selfSufficient'
  | 'proxy'
  | 'fileLines'
> & {
  /** Real-Debrid's name for the download, to ask its converted version. */
  download?: string
  /** The server gave its own path to this Real-Debrid file too, which only a
   * fresh answer gives again. */
  proxied?: true
}
type Kept = {
  key: string
  at: number
  source: KeptSource
  /** The file known to play by itself (#3317), learned after `source` was on
   * the screen: the next resume starts from it. */
  better?: KeptSource
}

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
    else forgetLinks(storage)
  } catch {
    /* The next play searches, as before. */
  }
}

function keptOf(source: Source): KeptSource {
  const { url, fileId, linkId, next, audio, originalAudio, container, file } =
    source
  return {
    url,
    fileId,
    linkId,
    debridRef: source.debridRef,
    next,
    audio,
    originalAudio,
    guessedOriginal: source.guessedOriginal,
    container,
    file,
    sourceDetails: source.sourceDetails?.filter((d) => d.fileId === fileId),
    selfSufficient: source.selfSufficient,
    fileLines: source.fileLines,
    download: source.converted?.download,
    // It lasts hours (`server/video-proxy.ts`), less than the link may. The
    // server decides anew who reads a Real-Debrid file there (#3620).
    ...(source.converted
      ? { proxied: source.proxy === undefined ? undefined : true }
      : { proxy: source.proxy }),
  }
}

/** Keeps the link of what plays; anything else that plays (a torrent, the
 * Motor's address or a file it stands by for, a file of hers) forgets the
 * title's. */
export function keepLink(
  storage: BrowserStorage | undefined,
  key: string,
  source: Source,
  now = Date.now(),
) {
  const others = read(storage, now).filter((k) => k.key !== key)
  if (
    source.local ||
    source.throughMotor ||
    source.supplied ||
    !/^https?:/.test(source.url)
  )
    return write(storage, others)
  const before = read(storage, now).find((k) => k.key === key)
  // The same file going on is no reason to forget the better one.
  const better =
    before?.source.fileId === source.fileId ? before?.better : undefined
  const kept = { key, at: now, source: keptOf(source), better }
  write(storage, [kept, ...others].slice(0, KEPT))
}

/** Keeps `better` beside the link that plays, for the next resume. */
export function keepBetter(
  storage: BrowserStorage | undefined,
  key: string,
  better: Source,
) {
  write(
    storage,
    read(storage, Date.now()).map((k) =>
      k.key === key ? { ...k, better: keptOf(better) } : k,
    ),
  )
}

/** The link a resume starts from: the last file's, or, on a page that plays
 * `alone` (no Motor, no Extension), the better one learned since, unless she
 * picked the last (#3317). The Extension reads any track of a file, so there
 * none is played as one that needs no reading. None when the check already
 * found one, `checked`, that this page has no link of (#3318): the server
 * gives it. */
export function resumeLink(
  storage: BrowserStorage | undefined,
  key: string,
  last: { fileId?: string; picked?: boolean },
  alone: boolean,
  checked?: string,
  now = Date.now(),
): KeptSource | undefined {
  const { source, better } = read(storage, now).find((k) => k.key === key) ?? {}
  if (!source?.fileId || source.fileId !== last.fileId) return undefined
  if (!alone) return { ...source, selfSufficient: undefined }
  const kept = better && mayMove(last, better.fileId) ? better : source
  return checked && !kept.selfSufficient && mayMove(last, checked)
    ? undefined
    : kept
}

/** Whether a resume may play `fileId`: the file she picked by hand stays. */
export const mayMove = (
  last: { fileId?: string; picked?: boolean },
  fileId: string | undefined,
) => !last.picked || last.fileId === fileId

export function forgetLink(storage: BrowserStorage | undefined, key: string) {
  write(
    storage,
    read(storage, Date.now()).filter((k) => k.key !== key),
  )
}
