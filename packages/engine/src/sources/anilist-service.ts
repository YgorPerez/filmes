import { createHash } from 'node:crypto'
import { Clock, Effect, Schema } from 'effect'
import {
  AccessEnded,
  accessOf,
  asker,
  type Answer,
  type Ask,
} from './anilist-api.ts'
import { readBefore, writeBefore, type Before } from './anilist-before.ts'
import { aniListGate, type AniListGate } from './anilist-gate.ts'
import { mediaWrite, type Current, type Write } from './anilist-writes.ts'
import {
  keptScore,
  ratingOf,
  SCORE_FORMATS,
  type ScoreFormat,
} from './anilist-score.ts'
import type {
  LiveService,
  NumberBase,
  ServiceChange,
  ServiceConnection,
  ServiceRead,
  ServiceState,
  ServiceTitle,
} from './connected-service.ts'
import { field } from './json.ts'
import { SourceFailure } from './Source.ts'

// AniList as a connected service (#4198), by its GraphQL API (https://docs.anilist.co, 2026-12).
//
// - It says of an entry how far she is, never which episodes nor when: the first `progress` ones, with the day she started
//   and the day she finished. What an entry has that no other service does (how many times she saw it again, her notes, her
//   own lists) is never written.
// - Only her whole list says what left it, so every read asks for all of it, 500 entries at a time. Any part that fails,
//   lacks something or comes cut fails the read: nothing missing is ever taken for a removal.
// - A write looks at each entry first, and changes only what differs from it.
// - An adult title is dropped here, before anybody else hears of it.

export const ANILIST_NUMBERS = [
  'anilist',
  'mal',
] as const satisfies readonly NumberBase[]

const PER_CHUNK = 500
/** 50,000 entries: more is a list that does not end. */
const MOST_CHUNKS = 100
/** The changes of a list being read start it again, this many times. */
const MOST_PASSES = 3
/** Entries looked at in a question, and mutations in one. */
const LOOKED = 50
const WRITTEN = 25
/** A write nobody answered is there by then, or never. */
const LANDS_MS = 6 * 60_000
/** No show has more; a larger number is a mistake of hers. */
const MOST_EPISODES = 5000

const Day = Schema.NullOr(
  Schema.Struct({
    year: Schema.NullOr(Schema.Int),
    month: Schema.NullOr(Schema.Int),
    day: Schema.NullOr(Schema.Int),
  }),
)
const Status = Schema.Literals([
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'DROPPED',
  'PAUSED',
  'REPEATING',
])
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Score = Schema.Finite.check(
  Schema.isBetween({ minimum: 0, maximum: 100 }),
)
const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Entry = Schema.Struct({
  id: Positive,
  mediaId: Positive,
  status: Status,
  score: Score,
  progress: Schema.NullOr(Count),
  repeat: Schema.NullOr(Count),
  startedAt: Day,
  completedAt: Day,
  updatedAt: Schema.NullOr(Schema.Int),
  createdAt: Schema.NullOr(Schema.Int),
  media: Schema.Struct({
    idMal: Schema.NullOr(Schema.Int),
    isAdult: Schema.Boolean,
    format: Schema.NullOr(Schema.String),
    episodes: Schema.NullOr(Count),
    startDate: Schema.NullOr(
      Schema.Struct({ year: Schema.NullOr(Schema.Int) }),
    ),
    title: Schema.Struct({
      romaji: Schema.NullOr(Schema.String),
      english: Schema.NullOr(Schema.String),
    }),
  }),
})
type Entry = typeof Entry.Type
const ScoreFormatOf = Schema.Struct({
  mediaListOptions: Schema.Struct({
    scoreFormat: Schema.Literals(SCORE_FORMATS),
  }),
})
const Chunk = Schema.Struct({
  MediaListCollection: Schema.Struct({
    hasNextChunk: Schema.Boolean,
    user: ScoreFormatOf,
    lists: Schema.Array(Schema.Struct({ entries: Schema.Array(Entry) })),
  }),
})
const Looked = Schema.Struct({
  Viewer: ScoreFormatOf,
  Page: Schema.Struct({
    media: Schema.Array(
      Schema.Struct({
        id: Positive,
        isAdult: Schema.Boolean,
        episodes: Schema.NullOr(Count),
        mediaListEntry: Schema.NullOr(
          Schema.Struct({
            id: Positive,
            status: Status,
            score: Score,
            progress: Schema.NullOr(Count),
            repeat: Schema.NullOr(Count),
            notes: Schema.NullOr(Schema.String),
            customLists: Schema.Unknown,
            completedAt: Day,
          }),
        ),
      }),
    ),
  }),
})

const DAY = '{ year month day }'
const VIEWER = 'query { Viewer { id } }'
const LIST = `query ($user: Int!, $chunk: Int!) {
  MediaListCollection(userId: $user, type: ANIME, chunk: $chunk, perChunk: ${PER_CHUNK}, forceSingleCompletedList: true) {
    hasNextChunk
    user { mediaListOptions { scoreFormat } }
    lists { entries {
      id mediaId status score(format: POINT_100) progress repeat updatedAt createdAt
      startedAt ${DAY} completedAt ${DAY}
      media { idMal isAdult format episodes startDate { year } title { romaji english } }
    } }
  }
}`
const LOOK = `query ($ids: [Int]) {
  Viewer { mediaListOptions { scoreFormat } }
  Page(perPage: ${LOOKED}) { media(id_in: $ids, type: ANIME) {
    id isAdult episodes
    mediaListEntry {
      id status score(format: POINT_100) progress repeat notes customLists(asArray: true) completedAt ${DAY}
    }
  } }
}`

const badAnswer = () =>
  new SourceFailure({ reason: 'HTTP 200 invalid_response', transient: false })

/** The whole answer, or a failure: `errors` may come beside a part of it. */
const all = <S extends Schema.Top & { readonly DecodingServices: never }>(
  schema: S,
  { data, errors }: Answer,
): Effect.Effect<S['Type'], SourceFailure> =>
  errors.length > 0
    ? Effect.fail(badAnswer())
    : Effect.mapError(Schema.decodeUnknownEffect(schema)(data), badAnswer)

// Reading

const two = (n: number) => String(n).padStart(2, '0')

/** A day known whole; she may give only a year. */
const dayIn = (date: typeof Day.Type) => {
  if (!date?.year || !date.month || !date.day) return null
  const day = `${String(date.year).padStart(4, '0')}-${two(date.month)}-${two(date.day)}`
  const time = Date.parse(day)
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day
    ? null
    : day
}

const instantOf = (seconds: number | null) =>
  seconds === null || seconds <= 0
    ? null
    : new Date(seconds * 1000).toISOString()

const STATES: Readonly<Record<typeof Status.Type, ServiceState>> = {
  CURRENT: 'watching',
  PLANNING: 'planned',
  COMPLETED: 'completed',
  DROPPED: 'left',
  PAUSED: 'paused',
  REPEATING: 'watching',
}

interface Seen {
  readonly status: string
  readonly progress: number | null
  readonly repeat: number | null
}

/** Seeing it again, or having done so, she has seen it all: `progress` is of
 * this time. */
const isSeen = ({ status, repeat }: Omit<Seen, 'progress'>) =>
  status === 'COMPLETED' || status === 'REPEATING' || (repeat ?? 0) > 0

/** How many episodes she has seen of an entry. */
export const seenOf = (entry: Seen, episodes: number | null) =>
  Math.min(
    isSeen(entry)
      ? Math.max(entry.progress ?? 0, episodes ?? 0)
      : (entry.progress ?? 0),
    episodes || MOST_EPISODES,
  )

const changesOf = (entry: Entry, format: ScoreFormat): ServiceChange[] => {
  const { media, status } = entry
  const film = media.format === 'MOVIE'
  const name = media.title.romaji ?? media.title.english
  const year = media.startDate?.year
  const title: ServiceTitle = {
    kind: film ? 'film' : 'show',
    ids: {
      anilist: String(entry.mediaId),
      ...(media.idMal && { mal: String(media.idMal) }),
    },
    anime: true,
    ...(name && { name }),
    ...(year && { year }),
  }
  const started = dayIn(entry.startedAt)
  const finished = dayIn(entry.completedAt)
  const updated = instantOf(entry.updatedAt)
  const seen = seenOf(entry, media.episodes)
  const watched = film
    ? isSeen(entry)
      ? [{ change: 'watched' as const, title, at: finished }]
      : []
    : Array.from({ length: seen }, (_, i) => ({
        change: 'watched' as const,
        title: { ...title, number: i + 1 },
        at:
          i === seen - 1 && isSeen(entry) && finished
            ? finished
            : i === 0
              ? started
              : null,
      }))
  const rating = ratingOf(entry.score, format)
  const state = film && status === 'REPEATING' ? 'completed' : STATES[status]
  return [
    ...watched,
    ...(rating === null
      ? []
      : [{ change: 'rated' as const, title, rating, at: updated }]),
    {
      change: 'state',
      title,
      state,
      // Any edit moves `updatedAt`. She put it in Quero ver as she added it.
      at:
        state === 'planned' ? (instantOf(entry.createdAt) ?? updated) : updated,
    },
  ]
}

/** Her list as it is now, in one word. */
const cursorOf = (entries: ReadonlyMap<number, Entry>, format: ScoreFormat) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        format,
        [...entries.values()].toSorted((a, b) => a.id - b.id),
      ]),
    )
    .digest('hex')

const readPass = Effect.fnUntraced(function* (ask: Ask, user: number) {
  const entries = new Map<number, Entry>()
  let format: ScoreFormat | null = null
  for (let chunk = 1; chunk <= MOST_CHUNKS; chunk++) {
    const { MediaListCollection: list } = yield* all(
      Chunk,
      yield* ask(LIST, { user, chunk }),
    )
    // An entry of a list of her own is in that of its status too.
    for (const { entries: own } of list.lists)
      for (const entry of own) entries.set(entry.id, entry)
    format = list.user.mediaListOptions.scoreFormat
    if (!list.hasNextChunk)
      return {
        chunks: chunk,
        entries,
        format,
        cursor: cursorOf(entries, format),
      }
  }
  return yield* badAnswer()
})

/** Her whole list. One she takes out while the parts come moves the others,
 * and one may be in no part: a list of several is read until two say the same. */
const readAll = Effect.fnUntraced(function* (
  ask: Ask,
  user: number,
  before: string | null,
) {
  let last = yield* readPass(ask, user)
  if (last.chunks === 1 || last.cursor === before) return last
  for (let pass = 1; pass < MOST_PASSES; pass++) {
    const next = yield* readPass(ask, user)
    if (next.cursor === last.cursor) return next
    last = next
  }
  return yield* new SourceFailure({
    reason: 'the list kept changing',
    transient: true,
  })
})

// Writing

const isOwnList = (lists: unknown) =>
  Array.isArray(lists)
    ? lists.some((one) => field(one, 'enabled') === true)
    : typeof lists === 'object' &&
      lists !== null &&
      Object.values(lists).some((is) => is === true)

const TYPES: Readonly<Record<string, string>> = {
  id: 'Int',
  mediaId: 'Int',
  status: 'MediaListStatus',
  scoreRaw: 'Int',
  progress: 'Int',
  startedAt: 'FuzzyDateInput',
  completedAt: 'FuzzyDateInput',
}

/** Several entries in one question. What is not said of one stays as it is. */
const mutationOf = (writes: readonly Write[]) => {
  const names: string[] = []
  const variables: Record<string, unknown> = {}
  const parts = writes.map(({ media, remove, save }, i) => {
    const args = Object.entries(
      remove === undefined ? { mediaId: media, ...save } : { id: remove },
    ).map(([name, value]) => {
      names.push(`$${name}${i}: ${TYPES[name]}`)
      variables[`${name}${i}`] = value
      return `${name}: $${name}${i}`
    })
    return remove === undefined
      ? `m${i}: SaveMediaListEntry(${args.join(', ')}) { id mediaId }`
      : `m${i}: DeleteMediaListEntry(${args.join(', ')}) { deleted }`
  })
  return {
    query: `mutation (${names.join(', ')}) { ${parts.join(' ')} }`,
    variables,
  }
}

/** The writes AniList refused; a failure when it does not say what became of
 * one. */
const refusedOf = Effect.fnUntraced(function* (
  writes: readonly Write[],
  { data, errors }: Answer,
) {
  const refused: Write[] = []
  for (const [i, one] of writes.entries()) {
    const done = field(data, `m${i}`)
    if (
      one.remove === undefined
        ? field(done, 'mediaId') === one.media
        : field(done, 'deleted') === true
    )
      continue
    const error = errors.find((error) => {
      const path = field(error, 'path')
      return Array.isArray(path) && path[0] === `m${i}`
    })
    const status = field(error, 'status')
    // One that is no longer there needs no removal.
    if (status === 404 && one.remove !== undefined) continue
    if (status === 404 || (status === 400 && field(error, 'validation')))
      refused.push(one)
    else return yield* badAnswer()
  }
  return refused
})

const chunksOf = <A>(items: readonly A[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  )

/** AniList, over the connection the app keeps. */
export const aniListService = (
  connection: ServiceConnection,
  gate: AniListGate = aniListGate,
): LiveService => {
  /** Who each access is, so that it is asked once. */
  const viewers = new Map<string, { token: string; id: number }>()
  const asking = <A, E, R>(
    person: string,
    lease: string | undefined,
    work: (
      ask: Ask,
      viewer: Effect.Effect<number, SourceFailure | AccessEnded>,
    ) => Effect.Effect<A, E | AccessEnded, R>,
  ) => {
    const ask = asker(gate, connection, person, lease)
    const viewer = Effect.gen(function* () {
      const known = viewers.get(person)
      const token = yield* accessOf(connection, person, lease)
      if (known?.token === token) return known.id
      const { Viewer } = yield* all(
        Schema.Struct({ Viewer: Schema.Struct({ id: Positive }) }),
        yield* ask(VIEWER),
      )
      viewers.set(person, { token, id: Viewer.id })
      return Viewer.id
    })
    return work(ask, viewer).pipe(
      Effect.catchIf(
        (error): error is AccessEnded => error instanceof AccessEnded,
        ({ access }) => Effect.succeed(access),
      ),
    )
  }
  const readNow = (
    person: string,
    lease: string | undefined,
    before: string | null,
  ) =>
    asking(person, lease, (ask, viewer) =>
      Effect.gen(function* () {
        return yield* readAll(ask, yield* viewer, before)
      }),
    )
  /** Not once she disconnected: nothing of hers is written then. */
  const isHeld = Effect.fnUntraced(function* (
    person: string,
    lease: string | undefined,
  ) {
    const { lastSync } = connection
    if (!lease || !lastSync) return true
    const record = yield* Effect.tryPromise({
      try: () => lastSync(person, lease),
      catch: () => new SourceFailure({ reason: 'failed', transient: false }),
    })
    return record !== null
  })
  /** She moved an entry on or back since the Finder did: its progress is hers
   * from here on, even when it comes to the same number again. */
  const giveBack = Effect.fnUntraced(function* (
    person: string,
    lease: string | undefined,
    entries: ReadonlyMap<number, Entry>,
  ) {
    const before = yield* readBefore(person)
    if (before.size === 0) return
    const now = yield* Clock.currentTimeMillis
    const progress = new Map(
      [...entries.values()].map((one) => [
        String(one.mediaId),
        one.progress ?? 0,
      ]),
    )
    const kept = new Map(
      [...before].map(([id, note]) => {
        const has = progress.get(id) ?? 0
        const isOurs =
          note.progress === undefined ||
          has === note.progress.to ||
          // The write may still land.
          (has === note.progress.from && now < note.time + LANDS_MS)
        if (isOurs) return [id, note]
        const { progress: _progress, status: _status, ...rest } = note
        return [id, rest]
      }),
    )
    if ([...kept].every(([id, note]) => before.get(id) === note)) return
    if (yield* isHeld(person, lease)) yield* writeBefore(person, kept)
  })
  return {
    id: 'anilist',
    name: 'AniList',
    numbers: ANILIST_NUMBERS,
    scale: { max: 100, step: 1 },
    connection,
    oneEntry: true,
    account: (person, lease) =>
      asking(person, lease, (_ask, viewer) =>
        Effect.map(viewer, (id) => ({ id: String(id) })),
      ),
    page: ({ ids }) =>
      ids.anilist === undefined
        ? null
        : `https://anilist.co/anime/${ids.anilist}`,
    read: (person, cursor, lease) =>
      Effect.gen(function* () {
        const list = yield* readNow(person, lease, cursor)
        if (list === null || typeof list === 'symbol') return list
        yield* giveBack(person, lease, list.entries)
        return {
          changes: [...list.entries.values()]
            .filter(({ media }) => !media.isAdult)
            .flatMap((entry) => changesOf(entry, list.format)),
          cursor: list.cursor,
          whole: true,
          kept: (rating) => keptScore(rating, list.format),
        } satisfies ServiceRead
      }),
    cursor: (person, lease) =>
      Effect.map(readNow(person, lease, null), (list) =>
        list === null || typeof list === 'symbol'
          ? list
          : { cursor: list.cursor },
      ),
    write: (person, changes, lease) =>
      asking(person, lease, (ask) =>
        Effect.gen(function* () {
          const leftOut: ServiceChange[] = []
          const byMedia = Map.groupBy(changes, ({ title }) => title.ids.anilist)
          leftOut.push(...(byMedia.get(undefined) ?? []))
          byMedia.delete(undefined)
          for (const batch of chunksOf([...byMedia], LOOKED)) {
            const { Viewer, Page } = yield* all(
              Looked,
              yield* ask(LOOK, { ids: batch.map(([id]) => Number(id)) }),
            )
            const { scoreFormat } = Viewer.mediaListOptions
            const there = new Map(Page.media.map((one) => [one.id, one]))
            const before = yield* readBefore(person)
            const time = yield* Clock.currentTimeMillis
            const writes: Write[] = []
            const noted = new Map<string, Before>()
            for (const [id, own] of batch) {
              const media = there.get(Number(id))
              if (!media || media.isAdult) {
                leftOut.push(...own)
                continue
              }
              const { mediaListEntry: entry } = media
              const current: Current = {
                media: media.id,
                episodes: media.episodes || null,
                entry: entry && {
                  ...entry,
                  progress: entry.progress ?? 0,
                  repeat: entry.repeat ?? 0,
                  finished: dayIn(entry.completedAt),
                  hers:
                    !!entry.notes?.trim() ||
                    (entry.repeat ?? 0) > 0 ||
                    isOwnList(entry.customLists),
                },
              }
              const done = mediaWrite(
                current,
                own,
                before.get(id!),
                scoreFormat,
                time,
              )
              leftOut.push(...done.leftOut)
              if (done.write) writes.push(done.write)
              if (done.before) noted.set(id!, done.before)
            }
            // Before the write: its answer may be lost.
            if (noted.size > 0) {
              if (!(yield* isHeld(person, lease))) return null
              yield* writeBefore(person, new Map([...before, ...noted]))
            }
            for (const some of chunksOf(writes, WRITTEN)) {
              const { query, variables } = mutationOf(some)
              const refused = yield* refusedOf(
                some,
                yield* ask(query, variables),
              )
              leftOut.push(...refused.flatMap(({ changes }) => changes))
            }
          }
          return { leftOut }
        }),
      ),
  }
}
