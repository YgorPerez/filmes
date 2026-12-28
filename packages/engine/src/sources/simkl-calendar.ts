import { Effect, Redacted } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field, jsonText } from './json.ts'
import { simklGate } from './public-anime.ts'
import { getJson, Transport } from './Source.ts'
import { failureKind } from './failure.ts'
import { SourceCache } from './SourceCache.ts'

interface Broadcast {
  id: number
  number: number
  instant: string
  timed: boolean
  url: string
}

// The v2 archives give UTC even for a day alone (midnight in Japan).
// Keep only the schedule and the title link required by Simkl.
const schedule = (body: unknown) => {
  const calendar = field(body, 'calendar')
  const metadata = field(body, 'metadata')
  if (!Array.isArray(calendar) || !metadata) return
  const rows: Broadcast[] = []
  for (const row of calendar) {
    const episode = field(row, 'episode')
    const id = Number(field(row, 'simkl_id'))
    const title = field(metadata, String(id))
    if (!title || !Number.isSafeInteger(id) || id <= 0) return
    if (!episode || field(episode, 'season') === 0) continue
    const number = Number(field(episode, 'episode'))
    const instant = jsonText(field(row, 'date'))
    if (
      !Number.isSafeInteger(number) ||
      number <= 0 ||
      !instant.endsWith('Z') ||
      !Number.isFinite(Date.parse(instant))
    )
      return
    const path = jsonText(field(title, 'url'))
    const base = '/anime/' + id + '/'
    rows.push({
      id,
      number,
      instant,
      // Simkl v2 explicitly retains the timestamp in archives predating has_time.
      timed: field(row, 'has_time') !== false,
      url: 'https://simkl.com' + (path.startsWith(base) ? path : base),
    })
  }
  return rows
}

const monthOf = (day: string) =>
  Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1

type ArchiveRow = Broadcast | { id: number; number: number; withdrawn: true }
const identity = (row: ArchiveRow) => row.id + ':' + row.number

// Read all retained archives oldest first once per cache revision. Only the
// requested months are refreshed, but a move learned anywhere supersedes a
// stale copy even when the two weeks are opened in different requests.
const byArchive = (entries: Iterable<readonly [string, unknown]>) => {
  const latest = new Map<string, { key: string; row: ArchiveRow }>()
  for (const [key, body] of entries)
    for (const row of body as ArchiveRow[])
      latest.set(identity(row), { key, row })
  return Map.groupBy(latest.values(), (entry) => entry.key)
}

const monthSchedule = Effect.fnUntraced(function* (
  month: number,
  cachedOnly: boolean,
) {
  const client = (yield* Environment).animeClients.simkl
  const run = yield* Run
  if (!client || month < 2024 * 12 + 6 || month > monthOf(run.today) + 3) return
  const year = Math.floor(month / 12)
  const part = (month % 12) + 1
  const key = `calendar-${year}-${part}`
  const cache = yield* SourceCache
  if (cachedOnly || (yield* run.isSourceDisabled('simkl'))) return key
  const kept = yield* cache.peek('simkl-calendar', key, run.today)
  if (kept?.fetchedOn === run.today) return key
  const params = new URLSearchParams({
    client_id: Redacted.value(client),
    'app-name': 'Finder',
    'app-version': '1.0',
  })
  const answer = yield* (yield* Transport)
    .answer(
      { id: 'simkl', folder: 'anime', notFound: null },
      key,
      simklGate.withPermits(1)(
        Effect.andThen(
          Effect.sleep(110),
          getJson(
            `https://data.simkl.in/calendar/v2/${year}/${part}/anime.json?${params}`,
          ),
        ),
      ),
    )
    .pipe(Effect.result)
  const rows = answer._tag === 'Success' ? schedule(answer.success) : undefined
  if (!rows) {
    const reason =
      answer._tag === 'Failure'
        ? failureKind(answer.failure)
        : answer.success === null
          ? 'HTTP 404'
          : 'invalid calendar'
    yield* Effect.logWarning('Simkl calendar', reason)
    // An archive may fail independently. Still ask for the adjacent month.
    if (reason === 'HTTP 429') yield* run.disableSource('simkl', reason)
    return key
  }
  // When the latest archive drops an episode, keep its identity without a
  // date so an older copy cannot surface. A later listing in any month wins.
  // Only the current owner can withdraw it, even on repeated empty refreshes.
  const archive: ArchiveRow[] = [...rows]
  if (kept) {
    const previous = yield* cache.index('simkl-calendar', run.today, byArchive)
    const listed = new Set(rows.map(identity))
    for (const { row } of previous.get(key) ?? [])
      if (!listed.has(identity(row)))
        archive.push({ id: row.id, number: row.number, withdrawn: true })
  }
  yield* cache.write('simkl-calendar', key, archive, run.today, 3650)
  return key
})

export const broadcasts = Effect.fnUntraced(function* (
  from: string,
  to: string,
  cachedOnly = false,
) {
  const keys: string[] = []
  for (let month = monthOf(from); month <= monthOf(to); month++) {
    const key = yield* monthSchedule(month, cachedOnly)
    if (key) keys.push(key)
  }
  if (!keys.length) return []
  const index = yield* (yield* SourceCache).index(
    'simkl-calendar',
    (yield* Run).today,
    byArchive,
  )
  return keys.flatMap(
    (key) =>
      index.get(key)?.flatMap(({ row }) => ('withdrawn' in row ? [] : [row])) ??
      [],
  )
})
