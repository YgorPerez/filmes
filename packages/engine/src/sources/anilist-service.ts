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
import {
  confirmed,
  emptied,
  isOut,
  mediaTakeBack,
  mediaWrite,
  undated,
  type Agreed,
  type Current,
  type Write,
} from './anilist-writes.ts'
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
import { knownThere } from '../imports/service-known.ts'
import { field } from './json.ts'
import { logServiceFailure, SourceFailure } from './Source.ts'

// AniList as a connected service (#4198), by its GraphQL API (https://docs.anilist.co, 2026-12).
//
// - It says of an entry how far she is, never which episodes nor when: the first `progress` ones, with the day she started
//   and the day she finished. What an entry has that no other service does (how many times she saw it again, her notes, her
//   own lists) is never written.
// - Only her whole list says what left it, so every read asks for all of it, 500 entries at a time. Any part that fails,
//   lacks something or comes cut fails the read: nothing missing is ever taken for a removal.
// - A write looks at its entries right before it goes, and changes only what differs from them. What she changed there since
//   the read stays, and the Finder's change waits for the next run.
// - An adult title, or one that does not say whether it is, is dropped here before anybody else hears of it. The read names
//   it only as withheld, so that one AniList calls adult later is not taken for one she took out.

export const ANILIST_NUMBERS = [
  'anilist',
  'mal',
] as const satisfies readonly NumberBase[]

const PER_CHUNK = 500
/** 50,000 entries: more is a list that does not end. */
const MOST_CHUNKS = 100
/** The changes of a list being read start it again, this many times. */
const MOST_PASSES = 3
/** Titles in a question of what became of them; a page has no more. */
const FOUND = 50
/** Entries in a write. Each write looks at its own right before it goes: a
 * long send lasts minutes, and she may be there meanwhile. */
const AT_ONCE = 25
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
  media: Schema.NullOr(
    Schema.Struct({
      idMal: Schema.NullOr(Schema.Int),
      isAdult: Schema.NullOr(Schema.Boolean),
      format: Schema.NullOr(Schema.String),
      episodes: Schema.NullOr(Count),
      startDate: Schema.NullOr(
        Schema.Struct({ year: Schema.NullOr(Schema.Int) }),
      ),
      title: Schema.NullOr(
        Schema.Struct({
          romaji: Schema.NullOr(Schema.String),
          english: Schema.NullOr(Schema.String),
        }),
      ),
    }),
  ),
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
        isAdult: Schema.NullOr(Schema.Boolean),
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
            private: Schema.NullOr(Schema.Boolean),
            hiddenFromStatusLists: Schema.NullOr(Schema.Boolean),
            startedAt: Day,
            completedAt: Day,
          }),
        ),
      }),
    ),
  }),
})

const Found = Schema.Struct({
  Page: Schema.Struct({
    media: Schema.Array(
      Schema.Struct({
        id: Positive,
        isAdult: Schema.NullOr(Schema.Boolean),
        mediaListEntry: Schema.NullOr(Schema.Struct({ id: Positive })),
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
  Page(perPage: ${AT_ONCE}) { media(id_in: $ids, type: ANIME) {
    id isAdult episodes
    mediaListEntry {
      id status score(format: POINT_100) progress repeat notes customLists(asArray: true)
      private hiddenFromStatusLists startedAt ${DAY} completedAt ${DAY}
    }
  } }
}`
const FIND = `query ($ids: [Int]) {
  Page(perPage: ${FOUND}) { media(id_in: $ids, type: ANIME) { id isAdult mediaListEntry { id } } }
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

/** The same, when it only has to be told from others: a part of one too. */
const dayOrPart = (date: typeof Day.Type) =>
  dayIn(date) ??
  (date && (date.year || date.month || date.day)
    ? `${date.year ?? ''}/${date.month ?? ''}/${date.day ?? ''}`
    : null)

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

/** What the Finder may know of: a title that AniList says is not adult. */
const mediaOf = ({ media }: Entry) => (media?.isAdult === false ? media : null)

const changesOf = (entry: Entry, format: ScoreFormat): ServiceChange[] => {
  const { status } = entry
  const media = mediaOf(entry)
  if (media === null) return []
  const film = media.format === 'MOVIE'
  const name = media.title?.romaji ?? media.title?.english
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

const agreedIn = (entries: ReadonlyMap<number, Entry>) =>
  new Map(
    [...entries.values()].map(({ mediaId, progress, status, score }) => [
      mediaId,
      {
        progress: progress ?? 0,
        status: status as string,
        score: Math.round(score),
      },
    ]),
  )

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

/** Of the titles that her list no longer has, the ones that she did not take
 * out: a setting of her account may hide them, and AniList may have taken the
 * title away or joined it to another. She did where AniList has the title, says
 * it is not adult, and has no entry of hers. */
const hiddenOf = Effect.fnUntraced(function* (
  ask: Ask,
  missing: readonly string[],
) {
  const hidden: string[] = []
  for (const ids of chunksOf(missing, FOUND)) {
    const { Page } = yield* all(
      Found,
      yield* ask(FIND, { ids: ids.map(Number) }),
    )
    const there = new Map(Page.media.map((one) => [String(one.id), one]))
    for (const id of ids) {
      const media = there.get(id)
      if (media?.isAdult !== false || media.mediaListEntry !== null)
        hidden.push(id)
    }
  }
  return hidden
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
  private: 'Boolean',
  hiddenFromStatusLists: 'Boolean',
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
      ? `m${i}: SaveMediaListEntry(${args.join(', ')}) { id mediaId status progress score(format: POINT_100) startedAt ${DAY} completedAt ${DAY} }`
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

const send = Effect.fnUntraced(function* (ask: Ask, writes: readonly Write[]) {
  const { query, variables } = mutationOf(writes)
  const answer = yield* ask(query, variables)
  const refused = yield* refusedOf(writes, answer)
  return writes.map((one, i) => ({
    one,
    saved: field(answer.data, `m${i}`),
    isRefused: refused.includes(one),
  }))
})

/** Sends the writes. An empty date may be what AniList does not take
 * (`emptied`): then the rest goes without it, once, and the day stays. */
const sendAll = Effect.fnUntraced(function* (
  ask: Ask,
  writes: readonly Write[],
) {
  const again = Effect.fnUntraced(function* (ones: readonly Write[]) {
    yield* Effect.logWarning(
      `connected service anilist: HTTP 400 to ${ones.length} with an empty date, sent again without it`,
    )
    const sent = yield* send(ask, ones.map(undated))
    return sent.map((is, i) => ({ ...is, one: ones[i]! }))
  })
  const isBare = (one: Write) => emptied(one).length > 0
  const sent = yield* send(ask, writes).pipe(
    Effect.catchIf(
      (error): error is SourceFailure =>
        error instanceof SourceFailure &&
        /^HTTP 400(?! invalid)/.test(error.reason) &&
        writes.some(isBare),
      () => again(writes),
    ),
  )
  const bare = sent.filter(({ one, isRefused }) => isRefused && isBare(one))
  if (bare.length === 0) return sent
  const second = yield* again(bare.map(({ one }) => one))
  return [...sent.filter((one) => !bare.includes(one)), ...second]
})

const hasDay = (saved: unknown, name: string) =>
  field(field(saved, name), 'year') != null

/** The entry as AniList says it is after a write. What it does not say is taken
 * for a change of hers, and stays. */
const savedIn = (saved: unknown): Agreed => ({
  status: String(field(saved, 'status')),
  progress: Number(field(saved, 'progress') ?? 0),
  score: Math.round(Number(field(saved, 'score'))),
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
  /** Each entry as a run first read it, and as the run has left it since: what
   * its agreement goes by. Only the last run of each Pessoa. */
  const firsts = new Map<
    string,
    { lease: string; entries: Map<number, Agreed> }
  >()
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
  /** An entry the Finder took out and she has added again is hers from then
   * on: taken out once more, it is by her. */
  const forgetOut = Effect.fnUntraced(function* (
    person: string,
    lease: string | undefined,
    entries: readonly Entry[],
  ) {
    const book = yield* readBefore(person)
    const size = book.size
    for (const { id, mediaId } of size > 0 ? entries : []) {
      const known = book.get(String(mediaId))
      if (known?.removed && known.id !== undefined && known.id !== id)
        book.delete(String(mediaId))
    }
    if (book.size < size && (yield* isHeld(person, lease)))
      yield* writeBefore(person, book)
  })
  const writing =
    (isUndo: boolean) =>
    (person: string, changes: readonly ServiceChange[], lease?: string) =>
      asking(person, lease, (ask) =>
        Effect.gen(function* () {
          const leftOut: ServiceChange[] = []
          let stayed = 0
          const first = firsts.get(person)
          const run =
            lease !== undefined && first?.lease === lease
              ? first.entries
              : undefined
          const byMedia = Map.groupBy(changes, ({ title }) => title.ids.anilist)
          leftOut.push(...(byMedia.get(undefined) ?? []))
          byMedia.delete(undefined)
          for (const batch of chunksOf([...byMedia], AT_ONCE)) {
            const { Viewer, Page } = yield* all(
              Looked,
              yield* ask(LOOK, { ids: batch.map(([id]) => Number(id)) }),
            )
            const { scoreFormat } = Viewer.mediaListOptions
            const there = new Map(Page.media.map((one) => [one.id, one]))
            const before = yield* readBefore(person)
            const book = new Map(before)
            const time = yield* Clock.currentTimeMillis
            const writes: Write[] = []
            const noted = new Map<string, Before>()
            for (const [id, own] of batch) {
              const media = there.get(Number(id))
              if (media?.isAdult !== false) {
                leftOut.push(...own)
                continue
              }
              const { mediaListEntry: entry } = media
              const current: Current = {
                media: media.id,
                agreed: run && (run.get(media.id) ?? null),
                episodes: media.episodes || null,
                entry: entry && {
                  ...entry,
                  score: Math.round(entry.score),
                  progress: entry.progress ?? 0,
                  repeat: entry.repeat ?? 0,
                  started: dayOrPart(entry.startedAt),
                  finished: dayOrPart(entry.completedAt),
                  private: entry.private === true,
                  hiddenFromStatusLists: entry.hiddenFromStatusLists === true,
                  hers:
                    !!entry.notes?.trim() ||
                    (entry.repeat ?? 0) > 0 ||
                    isOwnList(entry.customLists),
                },
              }
              const known = before.get(id!)
              const done = isUndo
                ? mediaTakeBack(current, own, known, time)
                : mediaWrite(current, own, known, scoreFormat, time)
              leftOut.push(...done.leftOut)
              stayed += done.stayed ?? 0
              if (!done.write) continue
              writes.push(done.write)
              if (done.before) noted.set(id!, done.before)
              // Before the write: its answer may be lost. An undo that fails is
              // tried again, by what was known.
              if (done.before && !isUndo) book.set(id!, done.before)
            }
            if (noted.size > 0 && !isUndo) {
              if (!(yield* isHeld(person, lease))) return null
              yield* writeBefore(person, book)
            }
            if (writes.length === 0) continue
            for (const { one, saved, isRefused } of yield* sendAll(
              ask,
              writes,
            )) {
              const id = String(one.media)
              const next = noted.get(id)
              if (isRefused) leftOut.push(...one.changes)
              else
                stayed += emptied(one).filter((name) =>
                  hasDay(saved, name),
                ).length
              const is = isRefused
                ? before.get(id)
                : next &&
                  (one.remove === undefined
                    ? confirmed(next, Number(field(saved, 'id')))
                    : // She took it out herself in between.
                      field(saved, 'deleted') === true
                      ? isOut(next)
                      : null)
              if (is) book.set(id, is)
              else book.delete(id)
              if (isRefused) continue
              if (one.save) run?.set(one.media, savedIn(saved))
              else run?.delete(one.media)
            }
            if (!(yield* isHeld(person, lease))) return null
            yield* writeBefore(person, book)
          }
          return { leftOut, ...(stayed > 0 && { stayed }) }
        }),
      )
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
        const known = yield* knownThere(person, 'anilist', 'anilist')
        const list = yield* asking(person, lease, (ask, viewer) =>
          Effect.gen(function* () {
            const now = yield* readAll(ask, yield* viewer, cursor)
            for (const { mediaId } of now.entries.values())
              known.delete(String(mediaId))
            let isAsked = true
            const hidden = yield* hiddenOf(ask, [...known]).pipe(
              // Nobody knows what became of them, so none has left in this run.
              Effect.catchTag('SourceFailure', (failure) => {
                isAsked = false
                return Effect.as(
                  logServiceFailure('anilist', 'read', failure),
                  [...known],
                )
              }),
            )
            return { ...now, hidden, isAsked }
          }),
        )
        if (list === null || typeof list === 'symbol') return list
        if (lease !== undefined && firsts.get(person)?.lease !== lease)
          firsts.set(person, { lease, entries: agreedIn(list.entries) })
        const entries = [...list.entries.values()]
        yield* forgetOut(person, lease, entries)
        const unread = entries.filter(({ media }) => media?.isAdult == null)
        if (unread.length > 0)
          yield* Effect.logWarning(
            `connected service anilist: read withheld ${unread.length} with no usable media`,
          )
        return {
          changes: entries.flatMap((entry) => changesOf(entry, list.format)),
          withheld: [
            ...entries.flatMap((entry) =>
              mediaOf(entry) ? [] : [String(entry.mediaId)],
            ),
            ...list.hidden,
          ].map((id) => `anilist:${id}`),
          ...(!list.isAsked && { unanswered: true as const }),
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
    write: writing(false),
    takeBack: writing(true),
  }
}
