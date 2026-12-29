import { Clock, Context, Effect, Layer, Option, Queue, Schema } from 'effect'
import { animeIdsOf, animeTitlesOf } from '../catalog/anime-entries.ts'
import { keywordLabeller, tagLabels } from '../catalog/title.ts'
import { Run } from '../runtime/Run.ts'
import { aniListGate } from './anilist-gate.ts'
import { Transport } from './Source.ts'
import { Fetch, SourceFailure } from './failure.ts'
import { serviceNames } from './service-ids.ts'
import { SourceCache } from './SourceCache.ts'

// One public entry on demand (#4215). The API forbids mass collection:
// no list query, no prefetch from a catalogue pass, no refresh job.
const profile = { folder: 'anilist', id: 'anilist', notFound: null }
const query =
  'query($id: Int!) { Media(id: $id, type: ANIME) { id averageScore tags { name rank isGeneralSpoiler isMediaSpoiler } } }'
const percent = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
const Media = Schema.Struct({
  id: Schema.Int,
  averageScore: Schema.NullOr(percent),
  tags: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      rank: percent,
      isGeneralSpoiler: Schema.Boolean,
      isMediaSpoiler: Schema.Boolean,
    }),
  ),
})
const ResponseBody = Schema.Struct({
  data: Schema.Struct({ Media }),
  errors: Schema.optionalKey(Schema.Array(Schema.Unknown)),
})

export interface AniListTag {
  readonly tag: string
  readonly label: string
  readonly rank: number
  readonly spoiler: boolean
}

export interface AniListMedia {
  readonly id: number
  readonly fetchedOn: string
  readonly score: number | null
  readonly tags: ReadonlyArray<AniListTag>
}

// Even instant replies stay below the degraded limit of 30 requests/min.
const intervalMs = 2100
const failure = (reason: string) =>
  new SourceFailure({ reason, transient: false })

const httpFailure = (response: Response) => {
  if (response.status !== 429) return failure(`HTTP ${response.status}`)
  const seconds = Number(response.headers.get('Retry-After'))
  return new SourceFailure({
    reason: 'HTTP 429',
    transient: false,
    retryAfter: Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 60,
  })
}

const ask = Effect.fnUntraced(function* ({ id, fetch }: Job) {
  const body = { query, variables: { id } }
  const asked = Effect.tryPromise({
    try: (signal) =>
      fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Finder' },
        body: JSON.stringify(body),
        signal,
        redirect: 'error',
      }),
    catch: () => failure('network'),
  }).pipe(
    Effect.flatMap((response) =>
      response.ok
        ? Effect.tryPromise({
            try: () => response.json(),
            catch: () => failure('json'),
          })
        : Effect.fail(httpFailure(response)),
    ),
    Effect.timeoutOrElse({
      duration: '10 seconds',
      orElse: () => Effect.fail(failure('timeout')),
    }),
    Effect.tapError(({ reason, retryAfter }) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        if (retryAfter !== undefined) aniListGate.close(now, retryAfter, reason)
      }),
    ),
  )
  // Her lists ask the same address (`anilist-service.ts`), under one limit.
  const live = Effect.andThen(aniListGate.turn, asked)
  const answer = yield* (yield* Transport).answer(profile, String(id), live, {
    path: '/',
    body,
  })
  const parsed = Schema.decodeUnknownOption(ResponseBody)(answer)
  if (
    Option.isNone(parsed) ||
    parsed.value.errors?.length ||
    parsed.value.data.Media.id !== id
  )
    return yield* failure('graphql')
  yield* (yield* SourceCache).write(
    profile.folder,
    String(id),
    parsed.value.data.Media,
    (yield* Run).today,
    7,
  )
})

interface Job {
  readonly id: number
  readonly fetch: typeof globalThis.fetch
}

/** One bounded FIFO for the life of the engine. A full queue drops new
 * misses; a later visit may ask again. */
export class AniList extends Context.Service<
  AniList,
  {
    readonly enabled: boolean
    readonly enqueue: (id: number) => Effect.Effect<void>
  }
>()('@filmes/engine/sources/AniList') {
  static readonly layer = (off: string | undefined) =>
    Layer.effect(
      AniList,
      Effect.gen(function* () {
        if (serviceNames(off).includes('anilist'))
          return AniList.of({ enabled: false, enqueue: () => Effect.void })
        const jobs = yield* Queue.dropping<Job>(30)
        const pending = new Set<number>()
        const next = Effect.gen(function* () {
          const job = yield* Queue.take(jobs)
          const pause = yield* ask(job).pipe(
            Effect.as(intervalMs),
            Effect.provide(Run.layer),
            Effect.catch((error) =>
              Effect.as(
                Effect.logWarning(
                  'AniList',
                  error._tag === 'SourceFailure' ? error.reason : error._tag,
                ),
                error._tag === 'SourceFailure' && error.retryAfter !== undefined
                  ? Math.max(intervalMs, error.retryAfter * 1000)
                  : intervalMs,
              ),
            ),
          )
          pending.delete(job.id)
          yield* Effect.sleep(pause)
        })
        yield* Effect.forkScoped(Effect.forever(next))
        return AniList.of({
          enabled: true,
          enqueue: Effect.fnUntraced(function* (id: number) {
            if (pending.has(id)) return
            const fetch = yield* Fetch
            if (yield* Queue.offer(jobs, { id, fetch })) pending.add(id)
            else yield* Effect.logWarning('AniList: queue full')
          }),
        })
      }),
    )
}

/** A single anime's cached entries, in map order. Never waits for HTTP. */
export const aniListOf = Effect.fnUntraced(
  function* (title: string) {
    const queue = yield* AniList
    if (!queue.enabled) return []
    const ids = yield* animeIdsOf(title, 'anilist')
    const entries: AniListMedia[] = []
    if (!ids.length) return entries
    const cached = yield* (yield* SourceCache).readMany(
      profile.folder,
      ids.map(String),
      (yield* Run).today,
    )
    const labelOf = keywordLabeller(yield* tagLabels)
    for (const id of ids) {
      const answer = cached.get(String(id))
      if (!answer) {
        yield* queue.enqueue(id)
        continue
      }
      const parsed = Schema.decodeUnknownOption(Media)(answer.body)
      if (Option.isNone(parsed) || parsed.value.id !== id) {
        yield* Effect.logWarning('AniList: invalid cache entry')
        continue
      }
      const { averageScore, tags } = parsed.value
      entries.push({
        id,
        fetchedOn: answer.fetchedOn,
        score: averageScore,
        tags: tags.flatMap(
          ({ name, rank, isGeneralSpoiler, isMediaSpoiler }) => {
            const label = labelOf(name)
            return label
              ? [
                  {
                    tag: name.toLowerCase(),
                    label,
                    rank,
                    spoiler: isGeneralSpoiler || isMediaSpoiler,
                  },
                ]
              : []
          },
        ),
      })
    }
    return entries
  },
  Effect.catch((error) =>
    Effect.as(Effect.logWarning('AniList', error._tag), []),
  ),
)

const namesByEntry = (entries: Iterable<readonly [string, unknown]>) => {
  const names = new Map<number, string[]>()
  let invalid = false
  for (const [key, body] of entries) {
    const answer = Schema.decodeUnknownOption(Media)(body)
    if (Option.isSome(answer) && answer.value.id === Number(key))
      names.set(
        Number(key),
        answer.value.tags.map((tag) => tag.name),
      )
    else invalid = true
  }
  return { names, invalid }
}

const cachedNames = Effect.gen(function* () {
  const { names, invalid } = yield* (yield* SourceCache).index(
    profile.folder,
    (yield* Run).today,
    namesByEntry,
  )
  if (invalid) yield* Effect.logWarning('AniList: invalid cache entry')
  return names
})

/** Only names with Brazilian labels can join the searchable vocabulary. */
export const aniListTags = Effect.gen(function* () {
  if (!(yield* AniList).enabled) return []
  const names = new Set([...(yield* cachedNames).values()].flat())
  if (!names.size) return []
  const labelOf = keywordLabeller(yield* tagLabels)
  return [...names].flatMap((name) => {
    const label = labelOf(name)
    return label ? [{ name: name.toLowerCase(), label }] : []
  })
}).pipe(
  Effect.catch((error) =>
    Effect.as(Effect.logWarning('AniList', error._tag), []),
  ),
)

/** Invert fresh answers only. Browsing cannot enqueue an entry. */
export const cachedAnimeTags = Effect.gen(function* () {
  if (!(yield* AniList).enabled) return []
  const cache = yield* cachedNames
  if (!cache.size) return []
  const titles = yield* animeTitlesOf('anilist', [...cache.keys()])
  const labelOf = keywordLabeller(yield* tagLabels)
  return [...cache].flatMap(([id, names]) => {
    const title = titles?.get(id)
    if (!title) return []
    return names.flatMap((name) => {
      const label = labelOf(name)
      return label ? [{ title, id: name.toLowerCase(), label }] : []
    })
  })
}).pipe(
  Effect.catch((error) =>
    Effect.as(Effect.logWarning('AniList', error._tag), []),
  ),
)
