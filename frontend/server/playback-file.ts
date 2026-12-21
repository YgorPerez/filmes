import { createHash } from 'node:crypto'
import type { Stream } from './addons/stremio'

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
  return createHash('sha256').update(JSON.stringify(key)).digest('hex')
}

export function remainingFiles(
  files: readonly Parameters<typeof playbackFile>[0][],
) {
  return Math.max(0, new Set(files.map(playbackFile)).size - 1)
}

/** Keep the original cursors for manual selection. Only eligible files
 * participate, and the provider must still authorize the chosen file. */
export function preferFile<T>(
  files: T[],
  preferred: string | undefined,
  id: (item: T) => string,
) {
  if (!preferred) return
  const index = files.findIndex((item) => id(item) === preferred)
  if (index > 0) files.unshift(...files.splice(index, 1))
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
