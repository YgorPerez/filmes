import { labelOfEpisode } from '../catalog/episode-names.ts'
import { Effect, Schema } from 'effect'
import { factId, pyFloat, pyParseFloat, pythonError } from '../compat/text.ts'
import {
  isMapping,
  isPyFloat,
  isPyInt,
  isSequence,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
  type YamlValue,
  yamlToJson,
} from '../data/yaml.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import {
  required,
  savePersonAndSync,
  rewatchStatement,
} from '../people/actions.ts'
import { targetLabel } from '../people/facts.ts'
import {
  addItem,
  items,
  removeItem,
  type Person,
  type Statement,
} from '../people/Person.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { waitingList } from './history.ts'
import { searchKey, displayTitleSql } from '../catalog/title.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import {
  sessionVersions,
  shownFilms,
  readSession,
  isDeleted,
  erasedSessionIds,
  readSessionFile,
  sessionIds,
} from './file.ts'
import type { DataStore } from '../data/DataStore.ts'
import type { PlaceholderServices } from '../catalog/placeholder-seasons.ts'
import { shownEpisodes, type EpisodeJson } from '../episodes/actions.ts'
import type { EpisodesDue } from '../episodes/trakt.ts'
import { currentEpisodes } from '../episodes/move.ts'
import {
  syncEpisodes,
  readHistory,
  writeHistory,
  ratingOnMark,
  withoutWatch,
  type WatchedEpisode,
} from '../episodes/facts.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { Run } from '../runtime/Run.ts'
import type { RuleName } from '../recommendation/preferences.ts'

// The Fatos a Session's Feedback gives, read from its frontmatter (`sessao/fatos.py`):
//
// - each reaction is a Fato, with the Session as its Fonte and the
//   Feedback's date; a Nota (the Dono's, or one he relays) also goes to
//   `notas`, with the same fato_id;
// - each Presente gets the Já visto of the chosen film, reaction or not;
// - a reaction's comment is a specific Declarado of that Pessoa about the
//   chosen film, liking it from 7 to 10 (out of 10), disliking from 1 to 4,
//   neutral between; it gives no Nota;
// - "não vimos nada" (a Feedback with no chosen film) gives no Fato.
//
// The file is English; the database and the fato_ids keep Python's Portuguese values (`nota`, `gostou`, `gosta`),
// so a rebuild by either engine gives the same ids.

/** A reaction's level as the file has it, its database value, and the 0 to
 * 1 value the satisfaction uses. */
export const REPORT_LEVELS = {
  liked: { db: 'gostou', value: 1 },
  neutral: { db: 'neutro', value: 0.5 },
  disliked: { db: 'não gostou', value: 0 },
} as const

export type ReportLevel = keyof typeof REPORT_LEVELS

export interface Reaction {
  readonly factId: string
  readonly session: string
  readonly person: string
  readonly filmId: string
  readonly kind: 'rating' | 'report'
  readonly rating: number | null
  /** "9/10", when the Dono gave the Nota out of 10. */
  readonly originalRating: string | null
  readonly reaction: ReportLevel | null
  readonly relayed: boolean
  readonly value: number
  readonly date: string
  readonly source: string
}

export interface Comment {
  readonly factId: string
  readonly session: string
  readonly person: string
  readonly filmId: string
  /** The database's `gosta` or `nao_gosta`, or null when neutral. */
  readonly reaction: 'gosta' | 'nao_gosta' | null
  readonly text: string
  readonly date: string
  readonly source: string
}

export interface SessionSeen {
  readonly factId: string
  readonly session: string
  readonly person: string
  readonly filmId: string
  /** `declarado` for the Dono himself, `relato` for whom he speaks of. */
  readonly kind: 'declarado' | 'relato'
  readonly date: string
  readonly source: string
}

/** A Nota from 0.5 to 5 as the satisfaction's 0 to 1. */
export const ratingValue = (rating: number): number => (rating - 0.5) / 4.5

/** The Fonte of Já vistos and Declarados recorded on the Cartaz. */
export const billboardSource = (id: string) => `cartaz ${id}`

/** The Fonte of a Session's Fatos. */
export const feedbackSource = (front: YamlMapping, relayed = false): string => {
  const text = `Feedback da Sessão ${pyStrValue(front.get('date') ?? null)}`
  return relayed ? `${text}, repassado pelo Dono` : text
}

/** `item[key]`, or Python's KeyError. */
const field = (item: YamlMapping, key: string): YamlValue => {
  const value = item.get(key)
  if (value === undefined) throw pythonError('KeyError', `'${key}'`)
  return value
}

/** Python's `float(value)`. */
const toFloat = (value: YamlValue): number => {
  if (isPyFloat(value)) return value.float
  if (isPyInt(value)) return Number(value.int)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') return pyParseFloat(value)
  throw pythonError(
    'TypeError',
    `float() argument must be a string or a real number, not ${pyReprValue(value)}`,
  )
}

/** The chosen film and the Feedback's date, when the Session has both. */
const given = (
  front: YamlMapping,
): { filmId: string; date: string; reactions: readonly YamlValue[] } | null => {
  const feedback = front.get('feedback')
  const filmId = front.get('chosen')
  if (!pyTruthy(feedback) || !pyTruthy(filmId) || !isMapping(feedback))
    return null
  const reactions = feedback.get('reactions')
  return {
    filmId: pyStrValue(filmId ?? null),
    date: pyStrValue(field(feedback, 'recorded_on')),
    reactions: pyTruthy(reactions) && isSequence(reactions) ? reactions : [],
  }
}

const asMapping = (value: YamlValue): YamlMapping => {
  if (!isMapping(value))
    throw pythonError('TypeError', `${pyReprValue(value)} is not a mapping`)
  return value
}

/** Where a reaction is: the Session, its Feedback and the Pessoa. */
interface ReactionPlace {
  readonly id: string
  readonly front: YamlMapping
  readonly person: string
  readonly filmId: string
  readonly date: string
}

/** A Nota of the Feedback, from its reaction `r`. */
const ratingReaction = (
  place: ReactionPlace & { readonly r: YamlMapping },
): Reaction => {
  const { id, front, r, person, filmId, date } = place
  const rating = toFloat(field(r, 'rating'))
  const relayed = pyTruthy(r.get('relayed') ?? false)
  const source = feedbackSource(front, relayed)
  const original = r.get('original_rating')
  return {
    factId: factId('notas', person, filmId, pyFloat(rating), date, source, id),
    session: id,
    person,
    filmId,
    kind: 'rating',
    rating,
    originalRating:
      original === undefined || original === null ? null : pyStrValue(original),
    reaction: null,
    relayed,
    value: ratingValue(rating),
    date,
    source,
  }
}

/** A Relato of the Feedback, at `reaction`. */
const reportReaction = (
  { id, front, person, filmId, date }: ReactionPlace,
  reaction: ReportLevel,
): Reaction => ({
  factId: factId(
    'reacoes',
    id,
    person,
    filmId,
    REPORT_LEVELS[reaction].db,
    date,
  ),
  session: id,
  person,
  filmId,
  kind: 'report',
  rating: null,
  originalRating: null,
  reaction,
  relayed: false,
  value: REPORT_LEVELS[reaction].value,
  date,
  source: feedbackSource(front),
})

/** One reaction of the Feedback, or `null` for a kind it does not know.
 * A reaction without its fields throws, as Python's did. */
const reactionOf = (
  place: Omit<ReactionPlace, 'person'>,
  value: YamlValue,
): Reaction | null => {
  const r = asMapping(value)
  const person = pyStrValue(field(r, 'person'))
  const kind = field(r, 'kind')
  const level = r.get('reaction')
  if (kind === 'rating') return ratingReaction({ ...place, r, person })
  if (
    kind === 'report' &&
    typeof level === 'string' &&
    Object.hasOwn(REPORT_LEVELS, level)
  )
    return reportReaction({ ...place, person }, level as ReportLevel)
  return null
}

/** The Feedback's reactions (`fatos.reacoes`). */
export const reactions = (
  id: string,
  front: YamlMapping,
): Effect.Effect<ReadonlyArray<Reaction>, EngineError> =>
  Effect.gen(function* () {
    const feedback = given(front)
    if (feedback === null) return []
    const { filmId, date } = feedback
    const list: Reaction[] = []
    for (const value of feedback.reactions) {
      const reaction = reactionOf({ id, front, filmId, date }, value)
      if (reaction === null)
        return yield* engineError(
          'invalid_data',
          `Sessão ${id}: reação inválida ${pyReprValue(value)}`,
        )
      list.push(reaction)
    }
    return list
  })

/** `reactions` for a page that only shows them (the closed Cartaz): what
 * does not parse is left out instead of failing the page. */
export const readableReactions = (
  id: string,
  front: YamlMapping,
): ReadonlyArray<Reaction> => {
  const attempt = <A>(read: () => A): A | null => {
    try {
      return read()
    } catch {
      return null
    }
  }
  const feedback = attempt(() => given(front))
  if (feedback === null) return []
  const { filmId, date } = feedback
  return feedback.reactions.flatMap(
    (value) =>
      attempt(() => reactionOf({ id, front, filmId, date }, value)) ?? [],
  )
}

/** How a comment feels, from its reaction (`fatos.reacao_do_comentario`). */
const commentReaction = (r: YamlMapping): 'gosta' | 'nao_gosta' | null => {
  if (field(r, 'kind') === 'report') {
    const level = field(r, 'reaction')
    return level === 'liked'
      ? 'gosta'
      : level === 'disliked'
        ? 'nao_gosta'
        : null
  }
  const outOf10 = toFloat(field(r, 'rating')) * 2
  return outOf10 >= 7 ? 'gosta' : outOf10 <= 4 ? 'nao_gosta' : null
}

/** The comments of the Feedback (`fatos.comentarios`). `owners` are the
 * Dono slugs: anyone else's comment was relayed by the Dono. */
export const comments = (
  id: string,
  front: YamlMapping,
  owners: ReadonlySet<string>,
): ReadonlyArray<Comment> => {
  const feedback = given(front)
  if (feedback === null) return []
  const { filmId, date } = feedback
  const list: Comment[] = []
  for (const value of feedback.reactions) {
    const r = asMapping(value)
    const text = r.get('comment')
    if (!pyTruthy(text)) continue
    const person = pyStrValue(field(r, 'person'))
    const reaction = commentReaction(r)
    const comment = pyStrValue(text ?? null)
    list.push({
      factId: factId('feedback', id, person, filmId, reaction, comment, date),
      session: id,
      person,
      filmId,
      reaction,
      text: comment,
      date,
      source: feedbackSource(front, !owners.has(person)),
    })
  }
  return list
}

/** The Já visto of every Presente (`fatos.ja_vistos`). */
export const sessionSeen = (
  id: string,
  front: YamlMapping,
  owners: ReadonlySet<string>,
): ReadonlyArray<SessionSeen> => {
  const feedback = given(front)
  if (feedback === null) return []
  const { filmId, date } = feedback
  const attendees = front.get('attendees')
  return (isSequence(attendees) ? attendees : []).map((value) => {
    const person = pyStrValue(value)
    return {
      factId: factId('ja_visto', id, person, filmId, date),
      session: id,
      person,
      filmId,
      kind: owners.has(person) ? 'declarado' : 'relato',
      date,
      source: feedbackSource(front),
    }
  })
}

// Seen gestures (#378, #2391) record the reaction to a film the Presente
// already saw. They go with the Votos' submission (`castVotes`) but are no Voto.
//
// - The film leaves the group list at once, like the Cartaz's Já vi: the
//   Fora da Sessão Restrição and the redo's `dropped` read every gesture of
//   the Session, waiting or not, as a Já vi of that Presente.
// - Each becomes a Já visto with an optional Nota and a specific Declarado with no
//   number of that Presente about the film, from the
//   Cartaz's Fonte (`cartaz <session>`), so deleting the Session with
//   Apagar tudo takes them too.
// - The Session's Dono's go into her file at once. A guest's wait in the
//   Session's `seen_gestures:` for the Dono's yes, like the Perguntas par a
//   par's answers, and she records or discards them with those:
//
//       seen_gestures:
//       - {person: iara, film: tt9000101, reaction: dislike, date: '2026-11-20'}
//       - {person: dono, film: tt9000203, reaction: like, date: '2026-11-20', recorded_on: '2026-11-20'}
//
// The film sheet's Já vi, mas reveria (`people/rewatch.ts`, #401) waits and is recorded the same way, as `reaction:
// rewatch`; it is no gesture of the swipe and takes no film out.

/** How the Presente felt about the film she saw. */
export type SeenReaction = 'love' | 'like' | 'dislike' | 'hate'

/** A gesture as the swipe sends it. */
export interface SeenGesture {
  readonly film: string
  readonly reaction: SeenReaction
  readonly rated?: boolean
}

/** What the Session keeps: a gesture, or a Já vi, mas reveria. */
export type GestureReaction = SeenReaction | 'rewatch'

/** A gesture or a Reveria, as the Session keeps it. */
export type StoredSeen = Pick<
  StoredGesture,
  'film' | 'reaction' | 'rated' | 'rewatch'
>

const StoredGesture = Schema.Struct({
  person: Schema.String,
  film: Schema.String,
  rewatch: Schema.optionalKey(Schema.Boolean),
  rated: Schema.optionalKey(Schema.Boolean),
  reaction: Schema.Literals(['love', 'like', 'dislike', 'hate', 'rewatch']),
  date: Schema.String,
  recorded_on: Schema.optionalKey(Schema.String),
  discarded_on: Schema.optionalKey(Schema.String),
})
type StoredGesture = typeof StoredGesture.Type
const isStoredGesture = Schema.is(StoredGesture)

/** The gestures and Reverias in `seen_gestures:`. */
export const gestureList = waitingList('seen_gestures', (item) =>
  isStoredGesture(item) ? item : undefined,
)

/** The Session's gestures, oldest first. */
export const storedGestures = (front: YamlMapping): StoredGesture[] =>
  gestureList.entries(front).map(([, g]) => g)

/** Film → who gestured it in the Session, waiting or not: each one is out
 * of the Session as a Já vi. A Reveria takes no film out. */
export const gesturedFilms = (
  front: YamlMapping,
): ReadonlyMap<string, ReadonlyArray<string>> => {
  const out = new Map<string, string[]>()
  for (const { film, person, reaction, rewatch } of storedGestures(front)) {
    if (reaction === 'rewatch' || rewatch) continue
    const people = out.get(film) ?? []
    if (!people.includes(person)) out.set(film, [...people, person])
  }
  return out
}

/** Who sent a gesture or a Reveria in the Session, waiting or not. */
export const gesturers = (front: YamlMapping): ReadonlySet<string> =>
  new Set(storedGestures(front).map((g) => g.person))

/** The gestures that wait for the Dono's yes, with the Presente. */
export const waitingGestures = (front: YamlMapping) =>
  gestureList.waiting(front).map(([, g]) => g)

/** Keeps `person`'s gestures in `front`; `recordedOn` for the ones already
 * in her file. */
export const addGestures = (
  front: Map<string, YamlValue>,
  person: string,
  gestures: ReadonlyArray<StoredSeen>,
  today: string,
  recordedOn: string | null,
): void => {
  gestureList.append(
    front,
    gestures.map(
      ({ film, reaction, rewatch, rated }) =>
        new Map<string, YamlValue>([
          ['person', person],
          ['film', film],
          ['reaction', reaction],
          ...(rewatch ? [['rewatch', true] as const] : []),
          ...(rated ? ([['rated', true]] as const) : []),
          ['date', today],
          ...(recordedOn === null
            ? []
            : ([['recorded_on', recordedOn]] as const)),
        ]),
    ),
  )
}

/** Marks the waiting gestures recorded or discarded on `today`: only
 * `person`'s, or everyone's without one. */
export const settleGestures = (
  front: Map<string, YamlValue>,
  decision: 'record' | 'discard',
  today: string,
  person?: string,
): void => {
  gestureList.settle(
    front,
    gestureList
      .waiting(front)
      .flatMap(([index, g]) =>
        person === undefined || g.person === person ? [index] : [],
      ),
    decision === 'record' ? 'recorded_on' : 'discarded_on',
    today,
  )
}

/** What a gesture says, as the Declarado's text. */
const SAID: Readonly<Record<SeenReaction, string>> = {
  love: 'vi e gostei muito',
  hate: 'vi e odiei',
  like: 'vi e gostei',
  dislike: 'vi e não gostei',
}

/** The Declarado of a gesture or a Reveria about `film`. */
const statementOf = (
  { film, reaction }: StoredSeen,
  label: string,
  source: string,
  today: string,
): Statement =>
  reaction === 'rewatch'
    ? rewatchStatement(film, label, source, today)
    : {
        date: today,
        source,
        specific: true,
        text: SAID[reaction],
        // A love/hate Statement implies a numeric rating. Keep intensity
        // in the gesture and its wording, never in a second rating.
        reaction:
          reaction === 'love' || reaction === 'like' ? 'like' : 'dislike',
        target: film,
        label,
      }

const gestureRatings = { love: 9, like: 7, dislike: 4, hate: 2 } as const

/** Only new rated gestures propose a Nota. Check all sources inside the
 * write transaction, including when a guest's gesture is approved later. */
const proposedRating = Effect.fnUntraced(function* (
  db: Connection,
  person: string,
  gesture: StoredSeen,
) {
  if (!gesture.rated || gesture.reaction === 'rewatch') return null
  const prior = yield* db.get(
    "SELECT 1 FROM notas WHERE pessoa = ? AND filme_id = shown_title(?) AND tipo = 'nota' AND NOT par_a_par LIMIT 1",
    person,
    gesture.film,
  )
  return prior ? null : gestureRatings[gesture.reaction] / 2
})

export const recordGestures = (
  db: Connection | null,
  input: {
    readonly person: Person
    readonly gestures: ReadonlyArray<StoredSeen>
    readonly session: string
    readonly today: string
  },
) =>
  Effect.gen(function* () {
    const { gestures, session, today } = input
    let person = input.person
    if (gestures.length === 0) return person
    const connection = yield* required(db)
    const { same } = connection.releases()
    const source = billboardSource(session)
    for (const gesture of gestures) {
      const { film } = gesture
      const label = yield* targetLabel(connection, film)
      const seen = yield* items(person, 'seen')
      const rating = yield* proposedRating(connection, person.slug, gesture)
      if (
        rating !== null ||
        !seen.some((s) => s.source === source && same(s.target, film))
      )
        person = (yield* addItem(person, 'seen', {
          date: today,
          source,
          target: film,
          label,
          rating,
        })).person
      for (const s of yield* items(person, 'stated'))
        if (s.source === source && same(s.target, film))
          person = yield* removeItem(person, 'stated', s)
      person = (yield* addItem(
        person,
        'stated',
        statementOf(gesture, label, source, today),
      )).person
      if (gesture.rewatch)
        person = (yield* addItem(
          person,
          'stated',
          rewatchStatement(film, label, source, today),
        )).person
    }
    yield* savePersonAndSync(db, person)
    return person
  })

// What a Session went through on the Cartaz (#272), for the pages around it: the acrescentares, the stars, and the
// films that left the shelf. The request (`context.request`) keeps the words the Dono opened with; the
// acrescentares say what came after ("chegou a Rosa").

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && pyTruthy(value) && isSequence(value) ? value : []

const mappings = (value: YamlValue | undefined): YamlMapping[] =>
  listOf(value).filter(isMapping)

/** Every reply of the Session: the earlier versions in order, then the
 * current one. */
const repliesOf = (front: YamlMapping): YamlMapping[] => [
  ...mappings(front.get('versions')).flatMap((version) =>
    mappings(version.get('replies')),
  ),
  ...mappings(front.get('replies')),
]

/** The acrescentar names her: its words hold her slug's name ("chegou o
 * Fasubi" names `fasubi`; `ana-2` is "ana", `ana-maria` "ana maria"). */
const names = (text: string, slug: string): boolean => {
  const name = searchKey(slug.replace(/-\d+$/u, ''))
  return name !== '' && ` ${searchKey(text)} `.includes(` ${name} `)
}

/** Every acrescentar of the Session's replies, each once, in order, as the
 * request is now (#1092): one that names a Presente who has since left
 * ("chegou o Fasubi", and Editar Presentes took him out) goes. */
export const additionsOf = (front: YamlMapping): string[] => {
  const now = new Set(listOf(front.get('attendees')).map(pyStrValue))
  const gone = [...everyAttendee(front)].filter((slug) => !now.has(slug))
  const additions: string[] = []
  for (const reply of repliesOf(front)) {
    const addition = reply.get('addition')
    if (addition === undefined || !pyTruthy(addition)) continue
    const text = pyStrValue(addition).trim()
    if (text === '' || additions.includes(text)) continue
    if (!gone.some((slug) => names(text, slug))) additions.push(text)
  }
  return additions
}

/** The stars each film got on the Cartaz, the last ones given, by IMDb
 * id. */
export const starsOf = (front: YamlMapping): Record<string, number> => {
  const stars: Record<string, number> = {}
  for (const reply of repliesOf(front))
    for (const film of mappings(reply.get('films'))) {
      const given = yamlToJson(film.get('stars') ?? null)
      if (typeof given === 'number')
        stars[pyStrValue(film.get('id') ?? null)] = given
    }
  return stars
}

/** A film of an earlier version. */
export interface EarlierFilm {
  readonly id: string
  readonly title: string
}

/** The films of the earlier versions that the current one no longer has,
 * each once, in the order they first showed. */
export const earlierFilmsOf = (front: YamlMapping): EarlierFilm[] => {
  const current = new Set(
    mappings(front.get('recommendation')).map((item) =>
      pyStrValue(item.get('id') ?? null),
    ),
  )
  const earlier = new Map<string, string>()
  for (const version of mappings(front.get('versions')))
    for (const item of mappings(version.get('recommendation'))) {
      const id = pyStrValue(item.get('id') ?? null)
      if (current.has(id) || earlier.has(id)) continue
      earlier.set(id, pyStrValue(item.get('title') ?? id))
    }
  return [...earlier].map(([id, title]) => ({ id, title }))
}

/** The Session's Presentes, of every version. */
export const everyAttendee = (front: YamlMapping): Set<string> =>
  new Set(
    sessionVersions(front).flatMap((version) =>
      listOf(version.get('attendees')).map(pyStrValue),
    ),
  )

/** The films the Session Trocou by choice (#522): each version's
 * `swapped` (the Cartaz's Trocar and Nunca mais, a Voto não, `--trocar`),
 * but not a version's whole screen at once ("Outras opções") nor a film a
 * Presente said she saw by a swipe gesture. A Já vi of the Cartaz
 * (`trocar: já vi`) is a Já visto, which the caller reads. */
export const explicitSwapsOf = (front: YamlMapping): Set<string> => {
  const gestured = gesturedFilms(front)
  const swaps = new Set<string>()
  for (const version of sessionVersions(front)) {
    const swapped = new Set(listOf(version.get('swapped')).map(pyStrValue))
    const screen = shownFilms(version)
    if (screen.length > 1 && screen.every((film) => swapped.has(film.id)))
      continue
    for (const id of swapped) if (!gestured.has(id)) swaps.add(id)
  }
  return swaps
}

// The episodes of a Sessão of Séries de TV (#523): when the chosen title is a show, the Feedback marks the episodes
// watched that night in every Presente's episode history, with the Sessão as their Fonte. They go from the episode
// after the furthest one all Presentes share (the first one, when they share none) up to the one the Dono says they
// stopped at (that start one, when he says none). The night's reaction of each Presente, when it is a Nota, becomes
// her rating of that last episode.
//
// The Sessão's lines are the ones with its Fonte: recording the Feedback again (a correction) takes them out of
// every history, the old Presentes' too, before marking anew. An episode she had already marked keeps its line,
// date and rating.

/** The Fonte of the episodes a Sessão marks. */
const sessionEpisodeSource = (id: string) => `Sessão ${id}`

/** Whether the title is a Série de TV of the Catalog. */
export const isShow = (db: Connection, id: string) =>
  Effect.map(
    db.get("SELECT 1 AS found FROM filmes WHERE id = ? AND kind = 'show'", id),
    (row) => row !== undefined,
  )

/** Her history without the Sessão's own lines. */
const historyBesides = (person: string, source: string) =>
  Effect.map(readHistory(person), (lines) =>
    lines.filter((line) => line.source !== source),
  )

/** The episode after the furthest one every history has, under any id of the work (#3377); the last one
 * when they all finished; null for a show with no episodes. */
const startOf = (
  { shownEpisode }: OtherReleases,
  ordered: readonly EpisodeJson[],
  histories: readonly (readonly WatchedEpisode[])[],
): EpisodeJson | null => {
  const seen = histories.map(
    (h) =>
      new Set(
        h
          .filter((line) => !line.ratingOnly)
          .map((line) => shownEpisode(line.episode)),
      ),
  )
  const at = ordered.findLastIndex((e) =>
    seen.every((episodes) => episodes.has(shownEpisode(e.episode))),
  )
  return ordered[at + 1] ?? ordered.at(-1) ?? null
}

/** The episodes a Contar of the Sessão offers for each show, and the one
 * it starts at for these Presentes. */
const episodesToTell = (
  db: Connection,
  id: string,
  shows: readonly string[],
  attendees: readonly string[],
) =>
  Effect.gen(function* () {
    const source = sessionEpisodeSource(id)
    const histories = yield* Effect.forEach(attendees, (p) =>
      historyBesides(p, source),
    )
    const out: Record<string, ShowEpisodes> = {}
    for (const show of new Set(shows)) {
      if (!(yield* isShow(db, show))) continue
      const episodes = yield* shownEpisodes(db, show, attendees)
      out[show] = {
        episodes,
        start: startOf(db.releases(), episodes, histories)?.episode ?? null,
      }
    }
    return out
  })

/** A show's episodes in the Contar of a Sessão. */
export interface ShowEpisodes {
  /** In watching order, specials left out. */
  readonly episodes: readonly EpisodeJson[]
  /** The episode the night starts at, for these Presentes. */
  readonly start: string | null
}

/** What the night marks: the show, the episode they stopped at, and each
 * Presente's rating of it, 1 to 10. */
export interface NightEpisodes {
  readonly show: { readonly id: string; readonly title: string }
  readonly upTo: string | undefined
  readonly ratings: ReadonlyMap<string, number>
}

/** The night's episodes, from the shared start to `upTo`. */
const nightRange = (
  ordered: readonly EpisodeJson[],
  start: EpisodeJson | null,
  upTo: string | undefined,
) =>
  Effect.gen(function* () {
    const from = start === null ? -1 : ordered.indexOf(start)
    if (upTo === undefined) return start === null ? [] : [start]
    const to = ordered.findIndex((e) => e.episode === upTo)
    if (to === -1)
      return yield* engineError(
        'invalid_usage',
        `'${upTo}' não é um episódio numerado da série`,
      )
    return to < from ? [ordered[to]!] : ordered.slice(from, to + 1)
  })

const lineOf = (
  night: NightEpisodes,
  e: EpisodeJson,
  date: string,
  source: string,
  prior: WatchedEpisode | undefined,
  rating: number | null,
): WatchedEpisode => ({
  date,
  undated: false,
  source,
  show: night.show.id,
  showLabel: night.show.title,
  episode: e.episode,
  episodeLabel: labelOfEpisode(e),
  rating,
  ...(prior && ratingOnMark(prior, rating)),
})

/** Rewrites the Sessão's episodes: out of the histories of `people` (the
 * Presentes before and after a correction), then the `night`'s into the
 * `attendees`' (none without a show). Returns the episodes marked and what
 * each Presente has to send to her Trakt: only what she did not have. */
export const writeNightEpisodes = (
  db: Connection,
  input: {
    readonly id: string
    readonly people: readonly string[]
    readonly attendees: readonly string[]
    readonly night: NightEpisodes | null
    readonly date: string
  },
): Effect.Effect<
  {
    readonly marked: readonly EpisodeJson[]
    readonly due: ReadonlyMap<string, EpisodesDue>
  },
  EngineError | SqliteError,
  DataStore | PlaceholderServices
> =>
  Effect.gen(function* () {
    const { id, night, date } = input
    const source = sessionEpisodeSource(id)
    const people = [...new Set([...input.people, ...input.attendees])]
    const before = new Map<string, readonly WatchedEpisode[]>()
    for (const person of people) before.set(person, yield* readHistory(person))
    const kept = new Map(
      [...before].map(([person, lines]) => [
        person,
        lines.flatMap((line) =>
          line.source === source ? withoutWatch(line) : [line],
        ),
      ]),
    )
    const { shownEpisode } = db.releases()
    let marked: readonly EpisodeJson[] = []
    if (night !== null) {
      const ordered = yield* shownEpisodes(db, night.show.id, input.attendees)
      const start = startOf(
        db.releases(),
        ordered,
        input.attendees.map((p) => kept.get(p) ?? []),
      )
      const { upTo } = night
      const current = yield* currentEpisodes(db, upTo ? [upTo] : [])
      marked = yield* nightRange(ordered, start, upTo && current(upTo))
    }
    const due = new Map<string, EpisodesDue>()
    for (const person of people) {
      const old = before.get(person) ?? []
      const lines = [...(kept.get(person) ?? [])]
      const added: WatchedEpisode[] = []
      if (night !== null && input.attendees.includes(person))
        for (const e of marked) {
          const episode = shownEpisode(e.episode)
          const index = lines.findIndex(
            (line) => shownEpisode(line.episode) === episode,
          )
          const prior = lines[index]
          if (prior && !prior.ratingOnly) continue
          const rating =
            e === marked.at(-1) ? (night.ratings.get(person) ?? null) : null
          const line = lineOf(night, e, date, source, prior, rating)
          if (prior) lines[index] = line
          else lines.push(line)
          added.push(line)
        }
      if (
        added.length === 0 &&
        lines.length === old.length &&
        lines.every((line, i) => line === old[i])
      )
        continue
      yield* writeHistory(person, lines)
      yield* syncEpisodes(db, person)
      const had = new Map(old.map((line) => [shownEpisode(line.episode), line]))
      due.set(person, {
        history: added.filter((line) => {
          const previous = had.get(shownEpisode(line.episode))
          return !previous || previous.ratingOnly
        }),
        ratings: added.filter(
          (line) =>
            line.rating !== null &&
            had.get(shownEpisode(line.episode))?.rating !== line.rating,
        ),
      })
    }
    return { marked, due }
  })

/** The episodes the Contar of a Sessão offers (#523), for each Série de TV
 * of `shows` (by default, its Recomendação's and the chosen one), with the
 * episode the night starts at for `attendees` (by default, its
 * Presentes'). The Sessão's own marks do not count, so a correction starts
 * where the first Contar did. */
export const feedbackEpisodes = (input: {
  readonly session: string
  readonly shows?: readonly string[]
  readonly attendees?: readonly string[]
}): Effect.Effect<
  { readonly shows: Readonly<Record<string, ShowEpisodes>> },
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(input.session)
    const listed = (key: string, field: string) => {
      const value = frontmatter.get(key)
      return isSequence(value)
        ? value.map((v) =>
            pyStrValue(isMapping(v) ? (v.get(field) ?? null) : v),
          )
        : []
    }
    const chosen = frontmatter.get('chosen')
    const shows = input.shows ?? [
      ...listed('recommendation', 'id'),
      ...(pyTruthy(chosen) ? [pyStrValue(chosen ?? null)] : []),
    ]
    const attendees = input.attendees ?? listed('attendees', '')
    const sqlite = yield* Sqlite
    return {
      shows: yield* sqlite.read((db) =>
        episodesToTell(db, input.session, shows, attendees),
      ),
    }
  })

// The database's copy of the Sessions, derived from their files (`sessao/banco.py`). A rebuild loads them all
// (`reloadSessions`, the loading step `40_sessoes`); a write of one Session file syncs that one (`syncSession`) in
// the same transaction, so the next Recomendação sees its Fatos without a rebuild. The rows keep Python's
// Portuguese values (`padrao`, `nota`, `gostou`).

/** A Regra's name as `sessoes.regra` keeps it. */
export const DB_RULES: Readonly<Record<RuleName, string>> = {
  default: 'padrao',
  average: 'media',
  by: 'de',
}

const SESSION_TABLES = [
  'notas',
  'ja_visto',
  'reacoes',
  'declarados',
  'sessao_presentes',
  'sessao_recomendacao',
  'sessao_casa',
] as const

/** A frontmatter scalar as sqlite3 binds it: an int as an integer, text
 * as text, None as NULL. */
const bind = (
  value: YamlValue | undefined,
): string | number | bigint | null => {
  if (value === undefined || value === null) return null
  if (isPyInt(value)) return value.int
  if (typeof value === 'boolean') return value ? 1 : 0
  return pyStrValue(value)
}

/** The Dono slugs a Session's Fatos are told by: the Session's `owner`,
 * or, in a file without one (the #10 prototype), every Pessoa with
 * `dono = 1`, as Python. */
export const ownersOf = (db: Connection, front: YamlMapping) =>
  Effect.gen(function* () {
    const owner = front.get('owner')
    if (pyTruthy(owner)) return new Set([pyStrValue(owner ?? null)])
    const rows = yield* db.all(
      'SELECT slug FROM pessoas WHERE dono = 1 ORDER BY slug',
    )
    return new Set(rows.map((row) => String(row['slug'])))
  })

/** The `sessoes` row of a Session, with its Presentes and its
 * Recomendação. */
const insertSession = (
  db: Connection,
  id: string,
  front: YamlMapping,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const rule = front.get('rule')
    const ruleOf = isMapping(rule) ? rule : new Map<string, YamlValue>()
    const ruleName = ruleOf.get('name')
    const feedback = front.get('feedback')
    const context = front.get('context')
    yield* db.run(
      `INSERT INTO sessoes (id, data, regra, regra_pessoa, pedido, escolhido, escolhido_na_recomendacao, feedback_em)
       VALUES (?, ?, ?, ?, ?, shown_title(?), ?, ?)`,
      id,
      pyStrValue(front.get('date') ?? null),
      ruleName === undefined
        ? 'padrao'
        : (DB_RULES[ruleName as RuleName] ?? bind(ruleName)),
      bind(ruleOf.get('person')),
      isMapping(context) ? bind(context.get('request')) : null,
      bind(front.get('chosen')),
      bind(front.get('chosen_in_recommendation')),
      pyTruthy(feedback) && isMapping(feedback)
        ? pyStrValue(feedback.get('recorded_on') ?? null)
        : null,
    )
    const household = front.get('household')
    if (typeof household === 'string' && household !== '')
      yield* db.run(
        'INSERT INTO sessao_casa (sessao, casa) VALUES (?, ?)',
        id,
        household,
      )
    const attendees = front.get('attendees')
    for (const person of isSequence(attendees) ? attendees : [])
      yield* db.run(
        'INSERT INTO sessao_presentes (sessao, pessoa) VALUES (?, ?)',
        id,
        bind(person),
      )
    const recommendation = front.get('recommendation')
    for (const item of isSequence(recommendation) ? recommendation : [])
      if (isMapping(item))
        yield* db.run(
          'INSERT INTO sessao_recomendacao (sessao, posicao, filme_id) VALUES (?, ?, shown_title(?))',
          id,
          bind(item.get('position')),
          bind(item.get('id')),
        )
  })

/** Whether the chosen title is a Série de TV: its Feedback gives no Nota
 * nor Já visto of the show, whose episodes do (#523). */
const choseShow = (db: Connection, front: YamlMapping) => {
  const chosen = front.get('chosen')
  return pyTruthy(chosen)
    ? isShow(db, pyStrValue(chosen ?? null))
    : Effect.succeed(false)
}

/** The Session's reactions, and the Notas among them; none of a show. */
const insertReactions = (
  db: Connection,
  id: string,
  front: YamlMapping,
  show: boolean,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    for (const r of yield* reactions(id, front)) {
      if (!isDeleted(front)) {
        const level = r.reaction === null ? null : REPORT_LEVELS[r.reaction].db
        yield* db.run(
          `INSERT INTO reacoes (fato_id, sessao, pessoa, filme_id, tipo, nota, reacao, repassada, valor, data, fonte)
         VALUES (?, ?, ?, shown_title(?), ?, ?, ?, ?, ?, ?, ?)`,
          r.factId,
          r.session,
          r.person,
          r.filmId,
          r.kind === 'rating' ? 'nota' : 'relato',
          r.rating,
          level,
          r.relayed ? 1 : 0,
          r.value,
          r.date,
          r.source,
        )
      }
      if (r.kind === 'rating' && !show)
        yield* db.run(
          'INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, sessao) VALUES (?, ?, shown_title(?), ?, ?, ?, ?)',
          r.factId,
          r.person,
          r.filmId,
          r.rating,
          r.date,
          r.source,
          r.session,
        )
    }
  })

/** The Declarados and Já vistos the Session's Fatos give. */
const insertOwnerFacts = (
  db: Connection,
  id: string,
  front: YamlMapping,
  show: boolean,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const owners = yield* ownersOf(db, front)
    for (const c of comments(id, front, owners))
      yield* db.run(
        `INSERT INTO declarados (fato_id, pessoa, data, fonte, especifico, reacao, alvo, rotulo, texto, sessao)
         VALUES (?, ?, ?, ?, 1, ?, shown_title(?), (SELECT ${displayTitleSql('filmes')} FROM filmes WHERE id = ?), ?, ?)`,
        c.factId,
        c.person,
        c.date,
        c.source,
        c.reaction,
        c.filmId,
        c.filmId,
        c.text,
        c.session,
      )
    // The Filme escolhido is an Assistida on the Session's date (#609).
    const night = pyStrValue(front.get('date') ?? null)
    for (const v of show ? [] : sessionSeen(id, front, owners))
      yield* db.run(
        'INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte, sessao, assistida) VALUES (?, ?, shown_title(?), ?, ?, ?, ?, ?)',
        v.factId,
        v.person,
        v.filmId,
        v.kind,
        v.date,
        v.source,
        v.session,
        night,
      )
  })

/** Drops all derived rows of this Session before erasing or reloading it. */
export const clearSession = (db: Connection, id: string) =>
  Effect.gen(function* () {
    for (const table of SESSION_TABLES)
      yield* db.run(`DELETE FROM ${table} WHERE sessao = ?`, id)
    yield* db.run('DELETE FROM sessoes WHERE id = ?', id)
  })

/** Clears the rows of every Session the database has and `ids` lacks
 * (#606): one erased with its Dono's Conta leaves no file nor marker. */
export const dropAbsentSessions = (db: Connection, ids: readonly string[]) =>
  Effect.gen(function* () {
    const keep = new Set(ids)
    const found = new Set<string>()
    for (const table of [...SESSION_TABLES, 'sessoes'])
      for (const row of yield* db.all(
        table === 'sessoes'
          ? 'SELECT id AS sessao FROM sessoes'
          : `SELECT DISTINCT sessao FROM ${table} WHERE sessao IS NOT NULL`,
      ))
        found.add(String(row['sessao']))
    for (const id of found) if (!keep.has(id)) yield* clearSession(db, id)
  })

/** Replaces one Session's rows with its frontmatter's. Deleted Sessions
 * contribute taste without a Session row or Satisfação reactions. */
export const syncSession = (
  db: Connection,
  id: string,
  front: YamlMapping,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    yield* clearSession(db, id)
    if (!isDeleted(front)) yield* insertSession(db, id, front)
    const show = yield* choseShow(db, front)
    yield* insertReactions(db, id, front, show)
    yield* insertOwnerFacts(db, id, front, show)
  })

/** Loads every Session file into `db` (`carregar_todas`, the rebuild's
 * step `40_sessoes`). Returns the ids, in file order. */
export const loadSessions = (
  db: Connection,
): Effect.Effect<
  ReadonlyArray<string>,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const erased = new Set(yield* erasedSessionIds)
    for (const id of erased) yield* clearSession(db, id)
    const ids = (yield* sessionIds).filter((id) => !erased.has(id))
    for (const id of ids) {
      const { frontmatter } = yield* readSessionFile(id)
      yield* syncSession(db, id, frontmatter)
    }
    return ids
  })

/** Reloads every Session's rows from filmes-dados (`banco.carregar_todas`):
 * the start of a server whose database was built before the latest
 * writes. Returns the ids loaded. Deletion markers also clear older rows of erased Sessions. */
export const reloadSessions: Effect.Effect<
  ReadonlyArray<string>,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadSessions))
