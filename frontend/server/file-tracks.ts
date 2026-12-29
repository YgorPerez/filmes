// The Faixas do arquivo (#3314): which audio tracks a file has, in its order,
// and its picture. The website plays a file's first audio track by itself, so
// the order says what will be heard. Kept in a SQLite of its own
// (`FILMES_FILE_TRACKS`, in the volume, so a deploy keeps it; in memory
// without it), by the opaque id of the file and shared by every Casa: no
// Person, Casa, title, link or time. `learn-tracks.ts` fills it.
import { DatabaseSync } from 'node:sqlite'

type FileAudioTrack = {
  /** BCP 47; null when the file does not state one, never a guess. */
  language: string | null
  /** As ffmpeg names it (`eac3`); null when unknown. */
  codec: string | null
  channels: number | null
  /** Null when the source does not say (Real-Debrid's list). */
  role: 'main' | 'commentary' | 'description' | null
  /** The file marks it as one to start with; null when nobody says. */
  default: boolean | null
}
export type FileTracks = {
  /** `header`: read in the file itself. `provider`: Real-Debrid's list. */
  source: 'header' | 'provider'
  video: {
    codec: string | null
    width: number | null
    height: number | null
    /** It needs a decoder of more than 8 bits or of another colour layout.
     * Absent when nobody can tell: Real-Debrid's list does not say, nor does
     * what was kept before this was read (#5014). */
    deep?: boolean
  } | null
  /** In the file's order. */
  audio: FileAudioTrack[]
}

/** The files kept; the first ones learned leave first. */
const MAX_FILES = 50_000

let opened: { path: string; db: DatabaseSync } | undefined

function database() {
  const path = process.env.FILMES_FILE_TRACKS ?? ':memory:'
  if (opened?.path === path) return opened.db
  closeFileTracks()
  // Short: a play does not wait on another process's lock.
  const db = new DatabaseSync(path, { timeout: 500 })
  try {
    db.exec(`PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS file_tracks (
        file_id TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL,
        video TEXT NOT NULL,
        audio TEXT NOT NULL
      ) STRICT;`)
  } catch (error) {
    db.close()
    throw error
  }
  opened = { path, db }
  return db
}

/** Closes the store, to be opened again on the next use: for tests. */
export function closeFileTracks() {
  opened?.db.close()
  opened = undefined
}

/** `run` with the store, or `otherwise` when it cannot be used. */
function withStore<A>(run: (db: DatabaseSync) => A, otherwise: A) {
  try {
    return run(database())
  } catch (error) {
    console.warn('file tracks: store failed:', (error as Error).message)
    return otherwise
  }
}

type Row = {
  file_id: string
  source: FileTracks['source']
  video: string
  audio: string
}

/** What is known of the tracks of `fileIds`, by id; the others are absent. The
 * id of a listed file is its `tracksFile`, never its `playbackFile`: that one may
 * be another file's. */
export function knownTracks(fileIds: readonly string[]) {
  return withStore((db) => {
    const rows = db
      .prepare(
        `SELECT file_id, source, video, audio FROM file_tracks
         WHERE file_id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(fileIds)) as Row[]
    return new Map(
      rows.map(({ file_id, source, video, audio }): [string, FileTracks] => [
        file_id,
        {
          source,
          video: JSON.parse(video) as FileTracks['video'],
          audio: JSON.parse(audio) as FileAudioTrack[],
        },
      ]),
    )
  }, new Map<string, FileTracks>())
}

/** Keeps `tracks`; Real-Debrid's list never replaces a header. */
export function recordTracks(
  fileId: string,
  { source, video, audio }: FileTracks,
) {
  withStore((db) => {
    db.prepare(
      `INSERT INTO file_tracks VALUES (?, ?, ?, ?)
       ON CONFLICT (file_id) DO UPDATE SET
         source = excluded.source,
         video = excluded.video,
         audio = excluded.audio
       WHERE excluded.source = 'header' OR file_tracks.source = 'provider'`,
    ).run(fileId, source, JSON.stringify(video), JSON.stringify(audio))
    db.prepare(
      `DELETE FROM file_tracks
       WHERE rowid <= (SELECT max(rowid) FROM file_tracks) - ?`,
    ).run(MAX_FILES)
  }, undefined)
}
