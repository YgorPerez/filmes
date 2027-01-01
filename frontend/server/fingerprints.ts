// Where the Impressões do áudio (#1947) live: a SQLite beside `auth.sqlite`
// (`markers.sqlite`, or `FILMES_MARKERS_DB`), shared by every Casa, with no
// Pessoa in it. A device uploads the fingerprint of the file it played; the
// season's markers are found again and kept per file, and the resolver adds
// them to a source when IntroDB has none. Nothing goes to IntroDB.
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { POINTS_PER_SECOND, seasonMarkers } from './audio-markers.ts'
import type { EpisodeMarkers } from './introdb.ts'

/** Four hours of points: longer is not an episode. */
const MAX_POINTS = Math.ceil(4 * 3600 * POINTS_PER_SECOND)
/** Files of one season compared at once; the newest are kept. */
const SEASON_FILES = 40

type AudioEpisode = { show: string; season: number; episode: number }

/** The file key: the torrent, or the NZB by its MD5, and its file
 * (`<infoHash>/<index>`), or the path of a direct link. */
export function audioFileKey(
  file: { infoHash: string; fileIdx: number } | string,
) {
  if (typeof file !== 'string')
    return `${file.infoHash.toLowerCase()}/${file.fileIdx}`
  try {
    return 'link:' + new URL(file).pathname
  } catch {
    return undefined
  }
}

const validKey = (key: unknown): key is string =>
  typeof key === 'string' &&
  key.length <= 512 &&
  (/^(?:[0-9a-f]{40}|[0-9a-f]{32})\/\d{1,5}$/.test(key) ||
    /^link:\/\S+$/.test(key))

const validEpisode = ({ show, season, episode }: AudioEpisode) =>
  /^tt\d{7,8}$/.test(show) &&
  Number.isInteger(season) &&
  Number.isInteger(episode) &&
  season >= 1 &&
  episode >= 1

let opened: { path: string; db: DatabaseSync } | undefined

const storePath = () =>
  process.env.FILMES_MARKERS_DB ??
  dirname(process.env.AUTH_DATABASE_PATH ?? '/data/auth.sqlite') +
    '/markers.sqlite'

function database() {
  const path = storePath()
  if (opened?.path === path) return opened.db
  opened?.db.close()
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS fingerprints (
      file TEXT PRIMARY KEY,
      show TEXT NOT NULL,
      season INTEGER NOT NULL,
      episode INTEGER NOT NULL,
      points BLOB NOT NULL,
      updated INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS fingerprints_by_season
      ON fingerprints (show, season, updated);
    CREATE TABLE IF NOT EXISTS audio_markers (
      file TEXT PRIMARY KEY,
      markers TEXT NOT NULL
    ) STRICT;`)
  opened = { path, db }
  return db
}

/** Closes the store: for tests. */
export function closeFingerprints() {
  opened?.db.close()
  opened = undefined
}

/** The points of an upload: base64 of little-endian 32-bit integers. */
export function decodePoints(text: unknown) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return
  const bytes = Buffer.from(text, 'base64')
  if (bytes.length % 4 || bytes.length === 0 || bytes.length > MAX_POINTS * 4)
    return
  const points = new Uint32Array(bytes.length / 4)
  for (let i = 0; i < points.length; i++) points[i] = bytes.readUInt32LE(i * 4)
  return points
}

const blob = (points: Uint32Array) =>
  new Uint8Array(points.buffer, points.byteOffset, points.byteLength)

const fromBlob = (bytes: Uint8Array) => {
  const copy = new Uint8Array(bytes)
  return new Uint32Array(copy.buffer, 0, copy.length >> 2)
}

/** A device that heard only parts of the file fills in what it heard: a
 * point it knows replaces one nobody knew. */
function merged(kept: Uint32Array | undefined, points: Uint32Array) {
  if (!kept) return points
  const out = new Uint32Array(Math.max(kept.length, points.length))
  out.set(kept)
  points.forEach((p, i) => {
    if (p) out[i] = p
  })
  return out
}

function fingerprintMarkers(markers: EpisodeMarkers | undefined) {
  return (
    markers &&
    Object.fromEntries(
      Object.entries(markers).map(([kind, part]) => [
        kind,
        { ...part, source: 'fingerprint' as const },
      ]),
    )
  )
}

/** The markers found for this file, or none. */
export function audioMarkers(file: unknown): EpisodeMarkers | undefined {
  if (!validKey(file)) return
  // Until a device uploads, there is no store to open.
  if (opened?.path !== storePath() && !existsSync(storePath())) return
  try {
    const row = database()
      .prepare('SELECT markers FROM audio_markers WHERE file = ?')
      .get(file) as { markers: string } | undefined
    return row
      ? fingerprintMarkers(JSON.parse(row.markers) as EpisodeMarkers)
      : undefined
  } catch {
    return undefined
  }
}

/** Keeps the fingerprint of a file of an episode and finds the season's
 * markers again; answers this file's. Undefined when the upload is not
 * one. */
export function recordFingerprint(
  episode: AudioEpisode,
  file: unknown,
  points: Uint32Array,
  now = Date.now(),
): { markers?: EpisodeMarkers } | undefined {
  if (!validKey(file) || !validEpisode(episode)) return
  const db = database()
  const { show, season } = episode
  db.exec('BEGIN IMMEDIATE')
  try {
    const kept = db
      .prepare('SELECT points FROM fingerprints WHERE file = ?')
      .get(file) as { points: Uint8Array } | undefined
    const all = merged(kept && fromBlob(kept.points), points)
    db.prepare(
      `INSERT INTO fingerprints (file, show, season, episode, points, updated)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (file) DO UPDATE SET show = excluded.show,
         season = excluded.season, episode = excluded.episode,
         points = excluded.points, updated = excluded.updated`,
    ).run(file, show, season, episode.episode, blob(all), now)
    const rows = db
      .prepare(
        `SELECT file, episode, points FROM fingerprints
         WHERE show = ? AND season = ? ORDER BY updated DESC LIMIT ?`,
      )
      .all(show, season, SEASON_FILES) as {
      file: string
      episode: number
      points: Uint8Array
    }[]
    const found = seasonMarkers(
      rows.map((r) => ({ ...r, points: fromBlob(r.points) })),
    )
    const save = db.prepare(
      `INSERT INTO audio_markers (file, markers) VALUES (?, ?)
       ON CONFLICT (file) DO UPDATE SET markers = excluded.markers`,
    )
    const drop = db.prepare('DELETE FROM audio_markers WHERE file = ?')
    for (const { file: f } of rows) {
      const m = found.get(f)
      if (m) save.run(f, JSON.stringify(m))
      else drop.run(f)
    }
    db.exec('COMMIT')
    return { markers: fingerprintMarkers(found.get(file)) }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
