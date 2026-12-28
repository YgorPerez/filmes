import { shownNames } from '../catalog/title.ts'
import { Effect } from 'effect'
import {
  isMapping,
  isPyFloat,
  isPyInt,
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlValue,
  type YamlMapping,
  checkPeopleQuota,
  yamlToJson,
} from '../data/yaml.ts'
import {
  type EngineError,
  engineError,
  Environment,
} from '../runtime/EngineError.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { type ReportLevel, syncSession } from './facts.ts'
import {
  isPartial,
  authorFor,
  joinCodeOf,
  newJoinCode,
  attendingOwner,
  type SessionRecommendation,
} from './directory.ts'
import {
  isOpen,
  readSession,
  sessionAttendees,
  writeSession,
  readOpenSession,
  currentVersion,
  shownFilms,
  sessionVersions,
  sessionRelative,
  storedTonight,
} from './file.ts'
import { type Author, DataStore } from '../data/DataStore.ts'
import { syncPerson, readRatingScale, hasFewRatings } from '../people/facts.ts'
import {
  createPerson,
  readPeople,
  keepFor,
  resolvePerson,
} from '../people/people.ts'
import { casefold, pyStrip, pyRound } from '../compat/text.ts'
import { sessionOwner } from './feedback.ts'
import {
  openSessionFront,
  redoWithAttendees,
  recommendSession,
  sessionRedoRequest,
  storedIn,
} from './redo.ts'
import {
  groupSatisfaction,
  householdOfSession,
  satisfactionLine,
} from '../recommendation/header.ts'
import { ownerOf, Run, Owner } from '../runtime/Run.ts'
import { Sqlite, type SqliteError, type Connection } from '../sqlite/Sqlite.ts'
import {
  recordSeenBatch,
  type SeenBatchResult,
  type SeenFilm,
} from '../people/actions.ts'
import {
  sagaFilms,
  sagasOfFilms,
  type SagaFilm,
} from '../catalog/list-filters.ts'
import type { FilmRef } from '../catalog/search.ts'
import {
  inheritConstraints,
  readConstraints,
} from '../recommendation/constraints/index.ts'
import { rankRequest } from '../recommendation/recommend.ts'
import { text } from '../sqlite/row.ts'
import type { GitError } from '../data/git.ts'
import { latestVotes, leaving } from './votes.ts'

// What a told Session's Feedback says, for the form that corrects it (#344): the chosen film and each Presente's
// reaction, on the 1 to 10 of the Já vi.

export interface ToldReaction {
  readonly person: string
  /** Her Nota from 1 to 10; null with a Relato. */
  readonly rating: number | null
  readonly report: ReportLevel | null
  readonly comment: string | null
}

export interface ToldFeedback {
  readonly session: string
  /** The chosen film's IMDb id; null is "não vimos nada". */
  readonly chosen: string | null
  readonly reactions: ReadonlyArray<ToldReaction>
  /** With a Série de TV chosen, the episode they stopped at (#523). */
  readonly upTo?: string
  /** Only Como foi wrote it (#579): every reaction is the Presente's own,
   * and Contar como foi merges into it instead of correcting it (#1074). */
  readonly partial?: true
}

const LEVELS: ReadonlySet<YamlValue> = new Set(['liked', 'neutral', 'disliked'])

/** A stored Nota, 0,5 to 5, as a number; null when it is not one. */
const ratingOf = (value: YamlValue | undefined): number | null => {
  if (value === undefined) return null
  if (isPyFloat(value)) return value.float
  if (isPyInt(value)) return Number(value.int)
  return typeof value === 'number' ? value : null
}

const toldReaction = (value: YamlValue): ToldReaction | null => {
  if (!isMapping(value)) return null
  const rating = ratingOf(value.get('rating'))
  const level = value.get('reaction')
  const comment = value.get('comment')
  return {
    person: pyStrValue(value.get('person') ?? null),
    rating:
      value.get('kind') === 'rating' && rating !== null
        ? Math.round(rating * 2)
        : null,
    report:
      value.get('kind') === 'report' && LEVELS.has(level ?? null)
        ? (level as ReportLevel)
        : null,
    comment: typeof comment === 'string' && comment !== '' ? comment : null,
  }
}

const upToOf = (value: YamlValue | undefined) =>
  typeof value === 'string' && { upTo: value }

/** The Feedback a Session's file keeps, or null while it is open. */
const feedbackIn = (id: string, front: YamlMapping): ToldFeedback | null => {
  if (isOpen(front)) return null
  const chosen = front.get('chosen')
  const feedback = front.get('feedback')
  const list = isMapping(feedback) ? feedback.get('reactions') : null
  return {
    session: id,
    chosen: pyTruthy(chosen) ? pyStrValue(chosen ?? null) : null,
    reactions: isSequence(list)
      ? list.flatMap((r) => toldReaction(r) ?? [])
      : [],
    ...(isMapping(feedback) && upToOf(feedback.get('up_to'))),
    ...(isPartial(front) && { partial: true as const }),
  }
}

/** The Feedback of Session `id`, or null while it is open. */
export const recordedFeedback = (
  id: string,
): Effect.Effect<ToldFeedback | null, EngineError, EngineServices> =>
  Effect.map(readSession(id), ({ frontmatter }) => feedbackIn(id, frontmatter))

/** What each Presente gave the film of each told Session of `sessions`, by
 * id, in one run whatever their number: Início and the Sessões list
 * (#2981). An open one, one that saw nothing and one the request may not
 * read are left out. */
export const toldReactions = Effect.fnUntraced(function* (
  sessions: ReadonlyArray<string>,
) {
  const told: Record<string, ReadonlyArray<ToldReaction>> = {}
  for (const id of sessions) {
    const feedback = yield* recordedFeedback(id).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (feedback?.chosen) told[id] = feedback.reactions
  }
  return told
})

// A guest on the Link da Sessão becomes a Pessoa (#399, map #395). Someone whose name is not on the link taps "Não
// estou na lista" and gives her name: she becomes a Pessoa in filmes-dados, the Session keeps her slug in
// `guests:`, and the Session is redone with her among the Presentes, each film of the screen that still passes kept
// at its own number, as when a Dono edits the Presentes (#371).
//
//     guests: [marina]
//
// `guests:` is what lets her import her own Letterboxd or Trakt from the link or from Como foi, with no Dono's yes:
// only a guest of this Session, still among its Presentes, open or counted (Como foi asks her after the night,
// #1356). Every write is signed by the Session's Dono, as the link's other writes are. Nobody is logged in on the
// link, so no one else is ever added through it: a name that already finds a Pessoa is refused, unless she is this
// Session's guest (a second tap, or a redo that failed halfway).

/** The longest name the link takes. */
const MAX_NAME = 40

export interface JoinSessionRequest {
  /** The Session's id. */
  readonly session: string
  /** Her name, as she typed it. */
  readonly name: string
}

const slugsOf = (value: YamlValue | undefined): string[] =>
  value !== undefined && pyTruthy(value) && isSequence(value)
    ? value.map((v) => pyStrValue(v))
    : []

/** The Session's guests: the Pessoas who joined by its link. */
export const sessionGuests = (front: YamlMapping): ReadonlyArray<string> =>
  slugsOf(front.get('guests'))

/** The name as the Pessoa will have it; refused when empty or too long. */
const nameOf = (typed: string) => {
  const name = pyStrip(typed).replace(/\s+/gu, ' ')
  if (name === '')
    return Effect.fail(
      engineError('invalid_usage', 'diga o seu nome', 'name_required'),
    )
  if (name.length > MAX_NAME)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o nome tem mais de ${MAX_NAME} letras`,
        'name_too_long',
      ),
    )
  return Effect.succeed(name)
}

/** This Session's guest the name finds (slug, name or alias), if any. */
const guestNamed = (front: YamlMapping, name: string) =>
  Effect.map(readPeople, (people) => {
    const guests = new Set(sessionGuests(front))
    const wanted = casefold(name)
    return people.find(
      (p) =>
        guests.has(p.slug) &&
        [p.slug, p.name, ...p.aliases].some((n) => casefold(n) === wanted),
    )
  })

/** Creates the Pessoa and adds her to the Session's `guests:`, in one
 * commit by the Session's Dono. */
const createGuest = (session: string, name: string, author: Author) =>
  Effect.flatMap(DataStore, (writer) =>
    writer.transaction(
      { author, message: `guest ${name} joins session ${session}` },
      (db) =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSession(session)
          if (!isOpen(frontmatter))
            return yield* engineError(
              'closed_session',
              `a Sessão ${session} já tem Feedback`,
            )
          const person = yield* createPerson({ name })
          yield* syncPerson(db, person)
          const front = new Map(frontmatter)
          front.set('guests', [...sessionGuests(frontmatter), person.slug])
          yield* syncSession(db, session, front)
          yield* writeSession(session, front, body)
          return person.slug
        }),
    ),
  )

/** "Não estou na lista": she becomes a Pessoa and a Presente of the open
 * Session, which is redone with her. Returns her slug and the redo. */
export const joinSession = (request: JoinSessionRequest) =>
  Effect.gen(function* () {
    const { session } = request
    const name = yield* nameOf(request.name)
    const front = yield* openSessionFront(session)
    const author = yield* authorFor(yield* sessionOwner(session))
    const again = yield* guestNamed(front, name)
    let person = again?.slug
    if (person === undefined) {
      // The Session Dono's Conta keeps her (#516), within its quota (#527).
      const owner = front.get('owner')
      const keeper = typeof owner === 'string' ? owner : null
      yield* checkPeopleQuota(keeper)
      person = yield* createGuest(session, name, author)
      yield* keepFor(keeper, person)
    }
    const current = yield* openSessionFront(session)
    const attendees = sessionAttendees(current)
    if (attendees.includes(person)) return { person, redone: null }
    const redone = yield* redoWithAttendees(session, current, [
      ...attendees,
      person,
    ])
    return { person, redone }
  })

/** Refused unless `person` is a guest of Session `session`, open or
 * counted, and still among its Presentes: the reason is `not_guest`. A
 * deleted Session is `deleted_session`. */
const sessionGuest = (session: string, person: string) =>
  Effect.gen(function* () {
    const { frontmatter: front } = yield* readSession(session)
    if (
      !sessionGuests(front).includes(person) ||
      !sessionAttendees(front).includes(person)
    )
      return yield* engineError(
        'invalid_usage',
        `${person} não entrou pelo link da Sessão ${session}`,
        'not_guest',
      )
    return front
  })

export interface GuestRequest {
  readonly session: string
  /** Her slug. */
  readonly person: string
}

/** Who signs a guest's own import from the link or Como foi: the
 * Session's Dono. Only for a guest of the Session who is still a Presente;
 * after the night is counted too (#1356), since Como foi asks her then. */
export const guestImportAuthor = (request: GuestRequest) =>
  Effect.gen(function* () {
    yield* sessionGuest(request.session, request.person)
    return yield* authorFor(yield* sessionOwner(request.session))
  })

/** After a guest's import, the open Session is redone with her new taste:
 * the same Presentes, each film that still passes kept at its number. A
 * counted Session has no list to redo: null (#1356). */
export const redoForGuest = (request: GuestRequest) =>
  Effect.gen(function* () {
    const front = yield* sessionGuest(request.session, request.person)
    if (!isOpen(front)) return null
    return yield* redoWithAttendees(
      request.session,
      front,
      sessionAttendees(front),
    )
  })

// The join code of an open Session from before #646, given on demand: the Cartaz asks for it when it shows the QR.

/** The open Session's code, given one now when it has none (a Session
 * opened before #646); null for a told Session. */
export const sessionJoinCode = (id: string) =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(id)
    if (!isOpen(frontmatter)) return null
    const kept = joinCodeOf(frontmatter)
    if (kept !== null) return kept
    const store = yield* DataStore
    return yield* store.transaction(
      {
        author: yield* authorFor(yield* sessionOwner(id)),
        message: `join code for session ${id}`,
      },
      () =>
        Effect.gen(function* () {
          // Read again under the write: another request may have given it.
          const { session, front } = yield* readOpenSession(
            id,
            'não tem código',
          )
          const again = joinCodeOf(front)
          if (again !== null) return again
          const code = yield* newJoinCode
          front.set('join_code', code)
          yield* writeSession(id, front, session.body)
          return code
        }),
    )
  })

// The satisfaction as it stands today for a group of Presentes: what the next Recomendação of that group would
// weigh (the default Regra), with the line of each one who is behind the most satisfied. The Feedback screen shows
// it, so the Dono sees what a Feedback just changed.

export interface PersonSatisfactionNow {
  readonly person: string
  /** Rounded to 4 places, as the Recomendação's `satisfaction`; null with
   * no reaction in her recent shared Sessions. */
  readonly satisfaction: number | null
  /** "Nas últimas noites, <nome> gostou menos (deu 2 de 10 a <filme>).
   * A escolha puxa para o lado de <nome>.", with "você" for the Dono who
   * looks (#346, #1358); null when she is behind nobody. */
  readonly line: string | null
}

export interface SatisfactionNow {
  /** In the Presentes' order. */
  readonly people: ReadonlyArray<PersonSatisfactionNow>
  /** Rounded to 4 places; null with fewer than two satisfactions. */
  readonly disagreement: number | null
}

/** The satisfaction of each Presente now (slugs). Alone, nobody is behind
 * anybody, as in the Recomendação. With `session`, the one whose Feedback
 * is told: a Session of a Casa reads the Casa's Sessions (#492). */
export const satisfactionNow = (
  attendees: ReadonlyArray<string>,
  session?: string,
): Effect.Effect<
  SatisfactionNow,
  EngineError | SqliteError,
  Environment | Sqlite | Run | DataStore
> =>
  Effect.gen(function* () {
    if (attendees.length < 2)
      return {
        people: attendees.map((person) => ({
          person,
          satisfaction: null,
          line: null,
        })),
        disagreement: null,
      }
    const { weights } = yield* Environment
    const { today } = yield* Run
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const sqlite = yield* Sqlite
    const [group, scales, owner] = yield* sqlite.read((db) =>
      Effect.all([
        Effect.flatMap(
          session === undefined
            ? Effect.succeed(null)
            : householdOfSession(db, session),
          (household) =>
            groupSatisfaction(db, attendees, weights.satisfaction.window, {
              household,
            }),
        ),
        Effect.forEach(attendees, (p) => readRatingScale(db, p, weights)),
        ownerOf(db),
      ]),
    )
    const nameOf = (slug: string) =>
      slug === owner ? 'Você' : (names.get(slug) ?? slug)
    return {
      people: attendees.map((person, i) => {
        const own = group.people.get(person)
        const scale = scales[i]
        return {
          person,
          satisfaction: own === undefined ? null : pyRound(own.satisfaction, 4),
          line:
            group.behind.has(person) && scale
              ? satisfactionLine(person, nameOf, group, scale, '', today, owner)
                  .text
              : null,
        }
      }),
      disagreement:
        group.disagreement === null ? null : pyRound(group.disagreement, 4),
    }
  })

// Quem já viu? answered (#543): what a Presente marked on the Session's grid (`seen-check.ts`) is recorded in one
// commit (`recordSeenBatch`) and the Session is redone keeping the Mantidos, the films on the screen she did not
// mark. A Dono among the Presentes answers for any of them in the app; on the Link da Sessão, with no one logged
// in, the Presente answers for herself, like her Nunca mais, and the commit is signed by the Session's Dono. The
// Fora da Sessão keeps every marked film out of the next version, on the screen or not.

export interface SeenCheckAnswer {
  readonly session: string
  /** Slug, name or alias of the Presente who saw them. */
  readonly person: string
  readonly films: ReadonlyArray<SeenFilm>
}

export interface SeenCheckAnswered extends SeenBatchResult {
  /** The Session redone; null when nothing she marked was new. */
  readonly redone: SessionRecommendation | null
}

/** Records the films Presente `person` marked on Session `session`'s Quem
 * já viu? and redoes it keeping the films she did not mark; no redo when
 * nothing was new and none of them is on the screen. */
export const answerSeenCheck = (answer: SeenCheckAnswer) =>
  Effect.gen(function* () {
    const { session } = answer
    const front = yield* openSessionFront(session)
    if ((yield* Owner) !== null) yield* attendingOwner(front, 'marcar')
    const { slug } = yield* resolvePerson(answer.person)
    if (!sessionAttendees(front).includes(slug))
      return yield* engineError(
        'invalid_usage',
        `${slug} não está entre os Presentes da Sessão ${session}`,
      )
    const author = yield* authorFor(yield* sessionOwner(session))
    const recorded = yield* recordSeenBatch({
      person: slug,
      films: answer.films,
      author,
    })
    const marked = new Set(answer.films.map((f) => f.film))
    const shown = shownFilms(currentVersion(front)).map((f) => f.id)
    const keep = shown.filter((id) => !marked.has(id))
    // A film on the screen she had already seen leaves too.
    if (recorded.added === 0 && keep.length === shown.length)
      return { ...recorded, redone: null } satisfies SeenCheckAnswered
    const redone = yield* recommendSession({
      ...(yield* sessionRedoRequest(session)),
      keep: [keep.join(',')],
    })
    return { ...recorded, redone } satisfies SeenCheckAnswered
  })

// Quem já viu? (#542): the Candidates most likely to reach a Session's list, for each Presente with fewer Notas
// than `[rating_percentile] min_ratings`, so she says at once what she has seen (`recordSeenBatch`) instead of one
// Já visto at a time. The films are the top of the Regra for the current version's request before the cut,
// `SEEN_CHECK_FILMS` of them, with her Já vistos left out. No Aposta: it is a draw, not a likely film. A Session
// with Feedback lists nobody.

/** How many of the top of the Regra the list has. */
export const SEEN_CHECK_FILMS = 30

export interface SeenCheckFilm extends FilmRef {
  readonly poster: string | null
}

/** Two or more of her films that belong to one Saga (#1491): the grid
 * shows them as one cover that opens the whole saga. */
export interface SeenCheckSaga {
  /** The saga's Wikidata id (Q...). */
  readonly id: string
  readonly label: string
  /** Her films of the saga, in the order of `films`: 2 or more. */
  readonly listed: ReadonlyArray<string>
  /** All the saga's films, in release order, with what she has seen. */
  readonly films: ReadonlyArray<SagaFilm>
}

export interface SeenCheckPerson {
  readonly person: string
  readonly name: string
  /** The top of the Regra she has no Já visto for, in its order. */
  readonly films: ReadonlyArray<SeenCheckFilm>
  /** The sagas 2 or more of `films` belong to; a film in two sagas goes
   * to the one with more of them. */
  readonly sagas: ReadonlyArray<SeenCheckSaga>
}

export interface SeenCheck {
  readonly session: string
  /** Only the Presentes below the Nota minimum; empty when none is. */
  readonly people: ReadonlyArray<SeenCheckPerson>
}

interface Asked {
  readonly person: string
  readonly name: string
  readonly seen: ReadonlySet<string>
}

/** The Presentes below the minimum, with their name and Já vistos. */
const askedIn = (
  db: Connection,
  attendees: ReadonlyArray<string>,
): Effect.Effect<Asked[], SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const asked: Asked[] = []
    for (const person of attendees) {
      if (!(yield* hasFewRatings(db, person, weights))) continue
      const [row] = yield* db.all(
        'SELECT nome FROM pessoas WHERE slug = ?',
        person,
      )
      const seen = yield* db.all(
        'SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?',
        person,
      )
      asked.push({
        person,
        name: row === undefined ? person : text(row, 'nome'),
        seen: new Set(seen.map((r) => text(r, 'filme_id'))),
      })
    }
    return asked
  })

/** The top of the Regra for the Session's current request. */
const topOf = (
  session: string,
): Effect.Effect<
  ReadonlyArray<SeenCheckFilm>,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(session)
    const asking = inheritConstraints(
      yield* sessionRedoRequest(session),
      storedIn(frontmatter),
    )
    const asked = [
      ...(yield* readConstraints(asking)),
      ...(asking.constraints ?? []),
    ]
    const ranked = yield* rankRequest(asking, SEEN_CHECK_FILMS, asked)
    return ranked.films.map((film) => ({
      id: film.id,
      ...shownNames(film),
      year: film.year,
      poster: film.poster,
    }))
  })

/** Which saga each of `films` goes to: of its sagas, the one with more of
 * `films` (a tie, the lower id); only sagas left with 2 or more. */
const groupBySaga = (
  films: ReadonlyArray<string>,
  sagasOf: ReadonlyMap<string, ReadonlyArray<string>>,
): Map<string, string[]> => {
  const count = new Map<string, number>()
  for (const film of films)
    for (const saga of sagasOf.get(film) ?? [])
      count.set(saga, (count.get(saga) ?? 0) + 1)
  const grouped = new Map<string, string[]>()
  for (const film of films) {
    const [best] = [...(sagasOf.get(film) ?? [])].sort(
      (a, b) => count.get(b)! - count.get(a)! || (a < b ? -1 : 1),
    )
    if (best !== undefined)
      grouped.set(best, [...(grouped.get(best) ?? []), film])
  }
  for (const [saga, listed] of grouped)
    if (listed.length < 2) grouped.delete(saga)
  return grouped
}

/** Her sagas among `films`, each with all its films and what she saw. */
const sagasFor = (
  person: string,
  films: ReadonlyArray<SeenCheckFilm>,
  sagasOf: ReadonlyMap<string, ReadonlyArray<string>>,
) =>
  Effect.forEach(
    groupBySaga(
      films.map((f) => f.id),
      sagasOf,
    ),
    ([saga, listed]) =>
      Effect.map(sagaFilms({ saga, person }), (whole) => ({
        id: whole.id,
        label: whole.label,
        listed,
        films: whole.films,
      })),
  )

/** The Quem já viu? list of Session `session`. */
export const seenCheck = (
  session: string,
): Effect.Effect<
  SeenCheck,
  EngineError | SqliteError,
  EngineServices | Run | Environment | DataStore
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(session)
    if (!isOpen(frontmatter)) return { session, people: [] }
    const attendees = sessionAttendees(frontmatter)
    const asked = yield* (yield* Sqlite).read((db) => askedIn(db, attendees))
    if (asked.length === 0) return { session, people: [] }
    const top = yield* topOf(session)
    const sagasOf = yield* sagasOfFilms(top.map((f) => f.id))
    const people = yield* Effect.forEach(asked, ({ person, name, seen }) => {
      const films = top.filter((film) => !seen.has(film.id))
      return Effect.map(sagasFor(person, films, sagasOf), (sagas) => ({
        person,
        name,
        films,
        sagas,
      }))
    })
    return { session, people }
  })

// Desfazer a saved não (#1586, map #1503). On the swipe, each não is saved the moment it is tapped (`castVotes`
// with that one Voto): it is her Trocado at once, and the Session is redone with the films that stay. Her Desfazer
// on that card takes it back on the server:
//
// - her Votos on the film go, in whichever version holds them, so she has
//   no Voto on it and is dealt it again;
// - the film leaves `swapped` of each version her não went to, unless
//   another Presente's standing Voto on it is a não too (Um não basta: his
//   still takes it out);
// - a film still on the current screen (the redo did not run yet) just
//   stays; one a redo already took out comes back after the screen's films
//   (`bringBack`, #538), a place more, and whoever asked redoes the Session
//   with it.
//
// Only a não: a sim, a Vi or a Nunca mais (her Veto is written at once, #400) is no saved não, and `invalid_usage`
// with `not_a_no` says so.

export interface UndoNoRequest {
  /** The Session's id. */
  readonly session: string
  /** The Presente whose não it was (a slug). */
  readonly person: string
  /** The film she said não to. */
  readonly film: string
}

export interface UndoNo {
  readonly session: { readonly id: string; readonly file: string }
  readonly currentVersion: number
  /** The film left the screen with her não: redo the Session with
   * `keep` and `bringBack`. */
  readonly regenerate: boolean
  /** The ids that stay, in the current screen's order. */
  readonly keep: ReadonlyArray<string>
  /** The film, when a redo already took it out; else empty. */
  readonly bringBack: ReadonlyArray<string>
  /** The films of the current screen the redo after her não brought in,
   * in its place: the swipe drops the cards of them she has not reached.
   * Empty when the film never left. */
  readonly replacements: ReadonlyArray<string>
}

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && value !== null && isSequence(value) ? value : []

const voteOf = (value: YamlValue) => {
  const json = yamlToJson(value) as Record<string, unknown> | null
  return {
    person: typeof json?.person === 'string' ? json.person : '',
    film: typeof json?.film === 'string' ? json.film : '',
  }
}

/** `version` without `person`'s Votos on `film`, and without the film in
 * its `swapped` when her não put it there and `others` don't keep it. */
const withoutHerNo = (
  version: YamlMapping,
  person: string,
  film: string,
  others: boolean,
): Map<string, YamlValue> => {
  const next = new Map<string, YamlValue>(version)
  const votes = listOf(version.get('votes'))
  const kept = votes.filter((v) => {
    const { person: who, film: on } = voteOf(v)
    return !(who === person && on === film)
  })
  if (kept.length < votes.length) next.set('votes', kept)
  if (others) return next
  return withoutHerSwap(next, film, kept.length < votes.length)
}

/** `next` without `film` among the Trocados her não made: where her não
 * went (`voted`), the film leaves `swapped`; a redo after it recorded it in
 * `dropped` as swapped, which Fora da Sessão reads too. */
const withoutHerSwap = (
  next: Map<string, YamlValue>,
  film: string,
  voted: boolean,
): Map<string, YamlValue> => {
  const swapped = listOf(next.get('swapped')).map(pyStrValue)
  if (voted && swapped.includes(film))
    next.set(
      'swapped',
      swapped.filter((id) => id !== film),
    )
  const dropped = listOf(next.get('dropped'))
  const stays = dropped.filter(
    (item) =>
      !(
        isMapping(item) &&
        pyStrValue(item.get('id') ?? null) === film &&
        item.get('cause') === 'swapped'
      ),
  )
  if (stays.length < dropped.length) next.set('dropped', stays)
  return next
}

/** The films the version after the one holding `person`'s não on `film`
 * brought in that are still on the current screen; none when her não is
 * in the current version. */
const replacementsOf = (front: YamlMapping, person: string, film: string) => {
  const versions = sessionVersions(front)
  const at = versions.findLastIndex((version) =>
    listOf(version.get('votes')).some((v) => {
      const vote = voteOf(v)
      return vote.person === person && vote.film === film
    }),
  )
  const before = versions[at]
  const after = versions[at + 1]
  if (at < 0 || before === undefined || after === undefined) return []
  const was = new Set(shownFilms(before).map((f) => f.id))
  const now = new Set(shownFilms(currentVersion(front)).map((f) => f.id))
  return shownFilms(after)
    .map((f) => f.id)
    .filter((id) => !was.has(id) && now.has(id))
}

/** Whether some other Presente's standing Voto on `film` is a não. */
const noFromOthers = (front: YamlMapping, person: string, film: string) =>
  sessionAttendees(front).some(
    (other) => other !== person && latestVotes(front, other).get(film) === 'no',
  )

/** Refuses unless `person`, a Presente of open Session `id`, has a
 * standing não on `film` and the Votos are still open. */
const checkHerNo = (
  id: string,
  front: YamlMapping,
  person: string,
  film: string,
) =>
  Effect.gen(function* () {
    const confirmed = storedTonight(front)
    if (confirmed !== null)
      return yield* engineError(
        'closed_session',
        `os Votos da Sessão ${id} fecharam: hoje é ${confirmed.title}`,
        'votes_closed',
      )
    if (!sessionAttendees(front).includes(person))
      return yield* engineError(
        'invalid_usage',
        `${person} não está entre os Presentes da Sessão ${id}`,
      )
    if (latestVotes(front, person).get(film) !== 'no')
      return yield* engineError(
        'invalid_usage',
        `${person} não disse não a ${film} na Sessão ${id}`,
        'not_a_no',
      )
  })

const undo = (request: UndoNoRequest) =>
  Effect.gen(function* () {
    const { session: id, person, film } = request
    const { session, front } = yield* readOpenSession(
      id,
      'o Voto não vale mais',
    )
    yield* checkHerNo(id, front, person, film)
    const others = noFromOthers(front, person, film)
    const replacements = replacementsOf(front, person, film)
    const top = withoutHerNo(front, person, film, others)
    const versions = listOf(front.get('versions'))
    if (versions.length > 0)
      top.set(
        'versions',
        versions.map((v) =>
          isMapping(v) ? withoutHerNo(v, person, film, others) : v,
        ),
      )
    yield* writeSession(id, top, session.body)
    return undoneOf(id, top, film, others, replacements)
  })

/** What undoing the não on `film` in Session `id`, now `top`, asks of the
 * screen: the film back by a redo unless `others` keep it out or it never
 * left. */
const undoneOf = (
  id: string,
  top: YamlMapping,
  film: string,
  others: boolean,
  replacements: ReadonlyArray<string>,
): UndoNo => {
  const screen = shownFilms(currentVersion(top))
  const { keep } = leaving(top, screen)
  const back = others || screen.some((f) => f.id === film) ? [] : [film]
  return {
    session: { id, file: sessionRelative(id) },
    currentVersion: listOf(top.get('versions')).length + 1,
    regenerate: back.length > 0,
    keep,
    bringBack: back,
    replacements: back.length > 0 ? replacements : [],
  }
}

/** Takes back `person`'s saved não on `film` (#1586). One commit. */
export const undoNo = (
  request: UndoNoRequest,
): Effect.Effect<
  UndoNo,
  EngineError | SqliteError | GitError,
  EngineServices
> =>
  Effect.gen(function* () {
    const owner = yield* sessionOwner(request.session)
    const author = yield* authorFor(owner)
    return yield* (yield* DataStore).transactionFiles(
      { author, message: `undo no session ${request.session}` },
      () => undo(request),
    )
  })
