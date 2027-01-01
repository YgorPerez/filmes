// What a device's local server reads from the bytes of the file it plays
// (#1945, map #1932): the Motor on the PC, the app on the phone and the TV.
// Only text and timings come here, never the video nor the audio:
//
// - the speech timings of the file's first minutes, to align a subtitle that
//   has no text reference (no hash-matched one, no embedded track);
// - the file's embedded text track, which is the reference of a text-to-text
//   sync (sync.ts) and the source of a translation (translate.ts).
//
// Both are kept per file, by its hash, for every Casa, like the delay.
import { createHash } from 'node:crypto'
import { align, around, GAIN, spans, shifted, type Span } from './align'
import {
  fileKey,
  keepSubtitle,
  keptSubtitle,
  madeSubtitleId,
  openBeside,
  servedAs,
  subtitleOrNext,
  type Served,
  type Subtitle,
  type SubtitleQuery,
} from './index'
import { releaseRatio } from './frame-rate'
import { liveFit, type Heard } from './live-fit'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS file_speech (
    file    TEXT PRIMARY KEY,
    spans   TEXT NOT NULL,
    updated INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS file_embedded (
    file     TEXT PRIMARY KEY,
    language TEXT,
    id       TEXT,
    updated  INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS subtitle_audio_syncs (
    id       TEXT PRIMARY KEY,
    subtitle TEXT NOT NULL,
    file     TEXT NOT NULL,
    vtt      TEXT
) WITHOUT ROWID;
`

function localStore(path?: string) {
  const db = openBeside(SCHEMA, path)
  const sql = (text: string) => db.prepare(text)
  const speech = sql('SELECT spans FROM file_speech WHERE file = ?')
  const keepSpeech = sql(
    'INSERT OR REPLACE INTO file_speech (file, spans, updated) VALUES (?, ?, ?)',
  )
  const embedded = sql('SELECT language, id FROM file_embedded WHERE file = ?')
  // The first reading of a file stays: the same bytes give the same track.
  const keepEmbedded = sql(
    'INSERT OR IGNORE INTO file_embedded (file, language, id, updated) VALUES (?, ?, ?, ?)',
  )
  const sync = sql(
    'SELECT subtitle, file, vtt FROM subtitle_audio_syncs WHERE id = ?',
  )
  const offer = sql(
    'INSERT OR IGNORE INTO subtitle_audio_syncs (id, subtitle, file) VALUES (?, ?, ?)',
  )
  const keep = sql('UPDATE subtitle_audio_syncs SET vtt = ? WHERE id = ?')
  type Row<T> = T | undefined
  return {
    speech: (file: string) =>
      (speech.get(file) as Row<{ spans: string }>)?.spans,
    keepSpeech: (file: string, json: string) =>
      void keepSpeech.run(file, json, Date.now()),
    embedded: (file: string) =>
      embedded.get(file) as Row<{ language: string | null; id: string | null }>,
    keepEmbedded: (file: string, language: string | null, id: string | null) =>
      void keepEmbedded.run(file, language, id, Date.now()),
    sync: (id: string) =>
      sync.get(id) as Row<{
        subtitle: string
        file: string
        vtt: string | null
      }>,
    offer: (id: string, subtitle: string, file: string) =>
      void offer.run(id, subtitle, file),
    keep: (id: string, vtt: string) => void keep.run(vtt, id),
  }
}

let shared: ReturnType<typeof localStore> | undefined
const store = () => (shared ??= localStore())

/** Starts from an empty store: for tests. */
export function forgetLocal(path = ':memory:') {
  shared = localStore(path)
}

/** The longest the speech reaches: a film of four hours. */
const LONGEST = 4 * 3600_000
const MOST_SPANS = 20_000

function mediaTime(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= LONGEST
  )
}

/** One `[start, end]` pair in whole ms, or null. */
function spanOf(pair: unknown): Span | null {
  if (!Array.isArray(pair) || pair.length !== 2) return null
  const [start, end] = pair as unknown[]
  return mediaTime(start) && mediaTime(end) && start < end
    ? { start, end }
    : null
}

/** Speech timings as a device sends them: `[start, end]` in ms, in order,
 * apart; null when they are not. */
function speechSpans(value: unknown): Span[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MOST_SPANS)
    return null
  const spans = value.map(spanOf)
  const ordered = spans.every(
    (span, i) => span && (i === 0 || span.start >= (spans[i - 1]?.end ?? 0)),
  )
  return ordered ? (spans as Span[]) : null
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})/
const TIMING = new RegExp(`^${TIME.source}\\s+-->\\s+${TIME.source}`)
/** Any markup but italics, bold and underline. */
const MARKUP = /<(?!\/?[ibu]>)[^>]*>/g

const stamp = (t: number) =>
  [3_600_000, 60_000, 1000]
    .map((unit, i) => {
      const n = Math.floor(t / unit)
      return String(i ? n % 60 : n).padStart(2, '0')
    })
    .join(':') +
  '.' +
  String(t % 1000).padStart(3, '0')

function ms(parts: string[]) {
  const [h, m, s, milli] = parts.map((p) => Number(p ?? 0))
  return ((h! * 60 + m!) * 60 + s!) * 1000 + milli!
}

/** A cue's text as players get it: plain, with only italics, bold and
 * underline, never markup a device made up. */
const cleanText = (line: string) =>
  line
    .replace(MARKUP, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/-->/g, '→')
    .replace(/&(?![a-z]+;|#\d+;)/gi, '&amp;')
    .trim()

/** An uploaded track as WebVTT made here from its cues alone; null when it
 * has none or too many. */
export function cleanVtt(text: string): string | null {
  const cues: string[] = []
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n')
    const at = lines.findIndex((line) => TIMING.test(line.trim()))
    if (at < 0) continue
    const t = TIMING.exec(lines[at]!.trim())!
    const start = ms(t.slice(1, 5))
    const end = ms(t.slice(5, 9))
    const words = lines
      .slice(at + 1)
      .map(cleanText)
      .filter(Boolean)
    if (end <= start || end > LONGEST || !words.length) continue
    cues.push(`${stamp(start)} --> ${stamp(end)}\n${words.join('\n')}`)
    if (cues.length > MOST_SPANS) return null
  }
  return cues.length ? 'WEBVTT\n\n' + cues.join('\n\n') + '\n' : null
}

const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/
/** The largest track a device may send: a long film's is about 150 kB. */
const LARGEST_TRACK = 2_000_000

/** An embedded track as a device sends it: `{ language, vtt }`, or `false`
 * when the file has no text track. Undefined when it is neither. */
function embeddedTrack(value: unknown) {
  if (value === false) return null
  const track = value as { language?: unknown; vtt?: unknown } | null
  if (typeof track !== 'object' || track === null) return undefined
  const { language, vtt } = track
  if (typeof language !== 'string' || !LANGUAGE.test(language)) return undefined
  if (typeof vtt !== 'string' || vtt.length > LARGEST_TRACK) return undefined
  const clean = cleanVtt(vtt)
  return clean === null ? undefined : { language, vtt: clean }
}

/** Keeps what the device read from the file (`speech`, `embedded` in the
 * body of its `legendas`); false when it sent something it should not. */
export function keepReading(
  query: SubtitleQuery,
  body: { speech?: unknown; embedded?: unknown },
) {
  const file = fileKey(query)
  if (body.speech === undefined && body.embedded === undefined) return true
  if (file === null) return false
  if (body.speech !== undefined) {
    const speech = speechSpans(body.speech)
    if (!speech) return false
    store().keepSpeech(
      file,
      JSON.stringify(speech.map((s) => [s.start, s.end])),
    )
  }
  if (body.embedded !== undefined) {
    const track = embeddedTrack(body.embedded)
    if (track === undefined) return false
    if (track === null) store().keepEmbedded(file, null, null)
    else if (!store().embedded(file)) {
      const id = madeSubtitleId(`embedded ${file}`)
      keepSubtitle(id, `embedded ${file}`, track.vtt)
      store().keepEmbedded(file, track.language, id)
    }
  }
  return true
}

/** The file's embedded track the device sent, in `language` when asked:
 * matched to the file as a hash match is. */
export function embeddedSubtitle(
  query: SubtitleQuery,
  language?: string,
): Subtitle | null {
  const file = fileKey(query)
  const row = file === null ? undefined : store().embedded(file)
  if (!row?.id || !row.language) return null
  const base = (tag: string) => tag.toLowerCase().split('-')[0]
  if (language && base(language) !== base(row.language)) return null
  return {
    id: row.id,
    url: `/api/legendas/${row.id}.vtt`,
    language: row.language,
    match: 'hash',
    provider: 'embedded',
    hearingImpaired: false,
  }
}

type Listed = Omit<Subtitle, 'match'> & {
  match: string
  note?: string
  synced?: true
  raw?: string
  kept?: true
}

const servedId = (url: string) => /([0-9a-f]{32})\.vtt$/.exec(url)?.[1]

/** The list with each subtitle found only by the title, and aligned to no
 * text of this file, served aligned to the speech the device read from it:
 * from the timing it came with (`raw`), which stays for Desfazer (#2048),
 * even when it was aligned to one of the same release (#2640). A time kept for
 * the file (#5463) stays. */
function audioSynced<T extends Listed>(file: string, listed: T[]): T[] {
  return listed.map((subtitle) => {
    if (subtitle.match !== 'imdb' || subtitle.synced || subtitle.kept)
      return subtitle
    const raw = subtitle.raw ?? subtitle.url
    const found = servedId(raw) ?? subtitle.id
    const id = createHash('sha256')
      .update(`audio ${found} ${file}`)
      .digest('hex')
      .slice(0, 32)
    store().offer(id, found, file)
    return {
      ...subtitle,
      id,
      url: `/api/legendas/${id}.vtt`,
      synced: true,
      raw,
    }
  })
}

/** What the server asks the device to read from the file: its speech, when a
 * subtitle in the list has no text to align to; its embedded track, when
 * nothing in `language` matched the file. */
function wanted(
  file: string,
  language: string,
  listed: Listed[],
  autosync: boolean,
) {
  const wants: ('speech' | 'embedded')[] = []
  const unsynced =
    autosync && listed.some((s) => s.match === 'imdb' && !s.synced)
  if (unsynced && store().speech(file) === undefined) wants.push('speech')
  const base = (tag: string) => tag.toLowerCase().split('-')[0]
  const own = listed.some(
    (s) => s.match === 'hash' && base(s.language) === base(language),
  )
  if (!own && !store().embedded(file)) wants.push('embedded')
  return wants
}

/** The answer to a player's `legendas` with what its local server read:
 * subtitles aligned by the audio where it can, unless `autosync` is off
 * (#2048), and what to read when it cannot yet (`local`). Nothing changes
 * without the file's hash. */
export function withLocalReading<T extends object>(
  query: SubtitleQuery,
  language: string,
  answer: T,
  autosync = true,
): T & { local?: ('speech' | 'embedded')[] } {
  const file = fileKey(query)
  if (file === null || !('subtitles' in answer)) return answer
  const listed = answer.subtitles as Listed[]
  const subtitles =
    !autosync || store().speech(file) === undefined
      ? listed
      : audioSynced(file, listed)
  const local = wanted(file, language, subtitles, autosync)
  return local.length
    ? { ...answer, subtitles, local }
    : { ...answer, subtitles }
}

/** An audio sync must stand this far out of a typical shift, as part of what
 * was left to gain: speech found in music and noise matches more by chance
 * than two subtitles do, so it asks less than the text sync. */
const STANDS_OUT = 0.25

/** `incoming` moved onto the speech, or as it was when no shift fits
 * clearly better; with `from`, fitted around that time (#2048). */
export function alignedToSpeech(
  speech: Span[],
  incoming: string,
  from?: number,
) {
  const lines = around(speech, spans(incoming), from)
  const best = align(lines.reference, lines.incoming)
  const clear = best.score - best.typical >= STANDS_OUT * (1 - best.typical)
  if (!clear || best.score < best.before + GAIN) return incoming
  return shifted(incoming, best)
}

/** A subtitle aligned by the audio, by the id the players got: aligned the
 * first time anyone asks; null for any other id. With `from` (ms),
 * Sincronizar de novo (#2048): aligned again around that time, not kept. */
export async function audioSyncedFile(
  id: string,
  from?: number,
): Promise<Served | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null
  const sync = store().sync(id)
  if (!sync) return null
  if (sync.vtt !== null && from === undefined)
    return { vtt: sync.vtt, final: true }
  const incoming = servedAs(await subtitleOrNext(sync.subtitle))
  const speech = speechSpans(JSON.parse(store().speech(sync.file) ?? 'null'))
  if (incoming === null || !speech)
    return incoming && { ...incoming, final: false }
  const vtt = alignedToSpeech(speech, incoming.vtt, from)
  // Another source's stand-in (#2653) is not kept as this one's.
  if (from === undefined && incoming.final) store().keep(id, vtt)
  return { ...incoming, vtt }
}

/** The WebVTT a player got under an id, or null. */
type KeptLines = (id: string) => string | null

// For embedded or already retimed dialogue the player observes the actual
// cue intervals. A provider id might instead resolve to the original file.
function liveCues(value: object, autosync: boolean, kept: KeptLines) {
  if ('cues' in value)
    return 'subtitle' in value ? null : speechSpans(value.cues)
  if (
    !('subtitle' in value) ||
    typeof value.subtitle !== 'string' ||
    !/^[0-9a-f]{32}$/.test(value.subtitle)
  )
    return null
  const vtt = autosync && kept(value.subtitle)
  return vtt ? spans(vtt) : []
}

/** As long as a film gets, in ms. */
const A_FILM = 2 * 60 * 60_000

/** The most stretches of a film a player hears: what plays, and a few others. */
const MOST_HEARD = 32
/** A run of dialogue, not isolated signs or a continuous song. */
const FEWEST_HEARD = 20
const MOST_SPOKEN = 300

/** What the player listened to (`heard`: `[from, to]` in ms, #5438), each with
 * the speech in it. Between two of them nothing is known, which is not
 * silence. A player that does not say listened to one, from its first speech
 * to its last. Null when the two do not go together. */
function heardStretches(speech: Span[], heard: unknown): Heard[] | null {
  if (heard === undefined)
    return [{ start: speech[0]!.start, end: speech.at(-1)!.end, speech }]
  const stretches = speechSpans(heard)
  if (!stretches || stretches.length > MOST_HEARD) return null
  const out = stretches.map((stretch) => ({
    ...stretch,
    speech: speech.filter(
      (s) => s.start >= stretch.start && s.end <= stretch.end,
    ),
  }))
  const kept = out.reduce((count, stretch) => count + stretch.speech.length, 0)
  return kept === speech.length ? out : null
}

/** The speech a player heard, as it sends it in a question; null when it is
 * not one, or says too little (`liveAlignment`). */
export function heardSpeech(value: { speech?: unknown; heard?: unknown }) {
  const speech = speechSpans(value.speech)
  if (!speech || speech.length < FEWEST_HEARD || speech.length > MOST_SPOKEN)
    return null
  return heardStretches(speech, value.heard)
}

/** The fit the player has now. */
function fitNow(value: object) {
  const previous = 'previous' in value ? value.previous : null
  return previous &&
    typeof previous === 'object' &&
    'ratio' in previous &&
    typeof previous.ratio === 'number' &&
    'offset' in previous &&
    typeof previous.offset === 'number'
    ? { ratio: previous.ratio, offset: previous.offset }
    : undefined
}

/** A stateless fit to the playing track. The client owns the source/track
 * lifetime and applies cueMs * ratio + offset before its manual delay.
 * Never populate the legacy file-wide speech cache from a live request.
 * `confirmed` says that the time the subtitle then has is right for the whole
 * film, and the app stops listening (#5438); an app from before, and the
 * site, only read the fit. */
export function liveAlignment(
  value: unknown,
  autosync: boolean,
  kept: KeptLines = keptSubtitle,
) {
  if (!value || typeof value !== 'object' || !('speech' in value)) return null
  const cues = liveCues(value, autosync, kept)
  if (!cues) return null
  if (Array.isArray(value.speech) && !value.speech.length)
    return { alignment: null }
  const speech = speechSpans(value.speech)
  if (!speech) return null
  const heard = heardStretches(
    speech,
    'heard' in value ? value.heard : undefined,
  )
  if (!heard) return null
  if (
    !autosync ||
    speech.length < FEWEST_HEARD ||
    speech.length > MOST_SPOKEN ||
    cues.length < 20 ||
    cues.length > MOST_SPANS
  )
    return { alignment: null }
  const { fit, confirmed } = liveFit(
    heard,
    // A player that sends the lines may have seen only the first of them.
    'subtitle' in value ? { cues } : { cues, until: A_FILM },
    fitNow(value),
    releaseRatio(value),
  )
  return { alignment: fit, ...(confirmed && { confirmed: true }) }
}
