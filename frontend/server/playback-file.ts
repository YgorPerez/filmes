import { createHash } from 'node:crypto'
import { languageBase } from '@filmes/finder/source-details'
import type { Stream } from './addons/stremio'
import { isUsenet, type SourceKind } from './source-kind'

/** The torrents whose ids left lately, newest last: what a Relatório de falha
 * names by the opaque id is told by its torrent (#2924). */
const torrents = new Map<string, { infoHash: string; fileIndex: number }>()
const MAX_TORRENTS = 5000

/** The title each torrent was last listed for. */
const listedFor = new Map<string, string>()

export function rememberListing(film: string, streams: readonly Stream[]) {
  for (const { hash } of streams) {
    listedFor.delete(hash.toLowerCase())
    listedFor.set(hash.toLowerCase(), film)
    const oldest = listedFor.keys().next().value
    if (listedFor.size > MAX_TORRENTS && oldest !== undefined)
      listedFor.delete(oldest)
  }
}

/** The torrent file behind an id this process gave, while it is known, if the
 * addons listed it for `film`. */
export function torrentOfFile(id: unknown, film: unknown) {
  const torrent = torrents.get(String(id))
  return torrent && listedFor.get(torrent.infoHash) === film
    ? torrent
    : undefined
}

function remember(
  id: string,
  { hash, index = 0 }: Pick<Stream, 'hash' | 'index'>,
) {
  // The MD5 of an NZB (#3603) and the hash of a link's address (#3602) name
  // no torrent.
  if (hash.length !== 40) return
  torrents.delete(id)
  torrents.set(id, { infoHash: hash.toLowerCase(), fileIndex: index })
  const oldest = torrents.keys().next().value
  if (torrents.size > MAX_TORRENTS && oldest !== undefined)
    torrents.delete(oldest)
}

/** Only an opaque id crosses the resolver boundary. Signed links rotate. */
export function playbackFile(
  file:
    | Pick<Stream, 'hash' | 'index'>
    | { folder: string; file: string }
    | { url: string },
) {
  const key =
    'hash' in file
      ? ['torrent', file.hash.toLowerCase(), file.index ?? 0]
      : 'folder' in file
        ? ['premiumize', file.folder, file.file]
        : directKey(new URL(file.url))
  const id = createHash('sha256').update(JSON.stringify(key)).digest('hex')
  if ('hash' in file) remember(id, file)
  return id
}

type Listed = { kind?: SourceKind; hash: string; index?: number }

/** Whether the id of the file may stand for it alone. A torrent has to be
 * listed with the place of its file. Few addons give one for an NZB, which is
 * mostly of one video: whoever opens it sees (`definiteFile`). */
export const mayBeDefinite = (source: Listed) =>
  source.index !== undefined || isUsenet(source)

/** The id under which the tracks of a file are kept, given its place among
 * those of the torrent or NZB that was opened (`position`), and whether that
 * one has no other video. None when the listing does not say which file it is,
 * or says another one: one id would then stand for two files. */
export function definiteFile(
  source: Listed,
  { position, onlyVideo }: { position: number; onlyVideo?: boolean },
) {
  const itself =
    source.index === undefined
      ? isUsenet(source) && onlyVideo === true
      : source.index === position
  return itself ? playbackFile(source) : undefined
}

/** How many files are left besides the one answered, with those `toCome`. */
export function remainingFiles(
  files: readonly Parameters<typeof playbackFile>[0][],
  toCome = 0,
) {
  return Math.max(0, new Set(files.map(playbackFile)).size - 1) + toCome
}

/** Keep the original cursors for manual selection. Only eligible files
 * participate, and the provider must still authorize the chosen file. The
 * file goes behind the first ones that are `ahead` of it (#2705). */
export function preferFile<T>(
  files: T[],
  preferred: string | undefined,
  id: (item: T) => string,
  ahead: (item: T, preferred: T) => boolean = () => false,
) {
  if (!preferred) return
  const index = files.findIndex((item) => id(item) === preferred)
  if (index <= 0) return
  const [file] = files.splice(index, 1)
  let to = 0
  while (to < index && ahead(files[to], file)) to++
  files.splice(to, 0, file)
}

/** What a play says of the last file and of the language it looks for. */
export type LastFile = {
  preferredFile?: string
  /** She chose that file, or its language, by hand. */
  pickedFile?: boolean
  language: string | readonly string[]
  requestedAudio?: string
  avoidAudio?: string
}

/** A reopened title goes back to its last file, unless that file says it has
 * no audio in the wanted language and she did not pick it: then the files in
 * that language come first (#2705). So do the ones known to play by themselves
 * on the website, ahead of one she did not pick that is not known to (#3317),
 * and with the converter down the ones that open without it, in the wanted
 * language, ahead of one that needs it (#4917). One the device has no decoder
 * for stays after the ones it shows (#5014). */
export function preferLastFile<
  T extends Pick<Stream, 'hash' | 'index' | 'audio' | 'heard'> & {
    selfSufficient?: true
    needsConverter?: true
    unshown?: true
  },
>(
  files: T[],
  { preferredFile, pickedFile, language, requestedAudio, avoidAudio }: LastFile,
) {
  const lastFile = files.find((file) => playbackFile(file) === preferredFile)
  if (lastFile?.unshown && files.some(({ unshown }) => !unshown)) return
  const audioOf = ({ audio, heard }: T) => heard ?? audio
  const speaks = (file: T, wanted: string | readonly string[]) =>
    [wanted]
      .flat()
      .some((l) =>
        audioOf(file).some((tag) => languageBase(tag) === languageBase(l)),
      )
  const wanted = requestedAudio ?? language
  preferFile(files, preferredFile, playbackFile, (item, last) => {
    if (avoidAudio) return speaks(last, avoidAudio)
    if (pickedFile || last.selfSufficient) return false
    if (item.selfSufficient) return true
    if (!speaks(item, wanted)) return false
    if (last.needsConverter && !item.needsConverter) return true
    return audioOf(last).length > 0 && !speaks(last, wanted)
  })
}

/** The cursor still addresses manual choices and clients without history. */
export function untried(
  next: number,
  from: number,
  failedFiles: ReadonlySet<string> | undefined,
  fileId: string,
) {
  return failedFiles?.size ? !failedFiles.has(fileId) : next > from
}

function directKey({ origin, pathname }: URL) {
  return ['link', origin, pathname]
}
