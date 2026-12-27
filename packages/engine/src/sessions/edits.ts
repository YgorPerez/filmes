import { secondNameSql } from '../catalog/title-names.ts'
import { Effect, Schema } from 'effect'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import type { FilmRef } from '../catalog/search.ts'
import { DataStore, authorOf } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  type YamlMapping,
  type YamlValue,
  isMapping,
  isSequence,
  yamlToJson,
} from '../data/yaml.ts'
import { required, savePersonAndSync } from '../people/actions.ts'
import { addItem, type Person, items, removeItem } from '../people/Person.ts'
import { hasFewRatings } from '../people/facts.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { Run } from '../runtime/Run.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type SqliteError,
  type Row,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import { sessionOwner } from './feedback.ts'
import {
  readAttendedSession,
  writeSession,
  readSession,
  eraseSessionFile,
  currentVersion,
  shownFilms,
  checkNominator,
  readOpenSession,
} from './file.ts'
import {
  authorFor,
  attendingOwner,
  seeAttendeeOptions,
  type RecommendSessionRequest,
} from './directory.ts'
import { awaitsOwner, waitingList, type WaitingList } from './history.ts'
import {
  inReaderNames,
  type SecondTitle,
  titlesSql,
  secondOf,
  displayTitleSql,
} from '../catalog/title.ts'
import { resolvePerson, readPeople } from '../people/people.ts'
import {
  gestureList,
  recordGestures,
  settleGestures,
  waitingGestures,
  type GestureReaction,
  clearSession,
  syncSession,
  billboardSource,
} from './facts.ts'
import type { StoredConstraint } from '../recommendation/constraints.ts'
import {
  DEFAULT_SERIES_ORDER,
  SERIES_ORDER_MODES,
  storedFilters,
} from '../recommendation/constraints/index.ts'
import {
  editSession,
  forGroup,
  openSessionFront,
  sessionRedoRequest,
  nominationRefusalsFor,
  redoKeepingScreen,
} from './redo.ts'
import { createHash } from 'node:crypto'
import { leaving } from './votes.ts'

// The fixed groups of films of `config/film_groups.toml` (#415): what the Link da Sessão asks a new Pessoa, "Qual
// destes grupos tem mais a sua cara?". Each group has a name, 3 films and 3 labels, all for display but the films,
// which become the seeds of her Escolha de grupo. The groups came once from clustering the Tag Genome over the
// Candidates (research #405) and were reviewed by hand.

/** How many films and labels each group has. */
const GROUP_SIZE = 3

export interface FilmGroup {
  /** The table's key. */
  readonly id: string
  readonly name: string
  /** Films (tt...), in the order shown. */
  readonly films: ReadonlyArray<string>
  /** Words that describe the group, for display only. */
  readonly labels: ReadonlyArray<string>
}

const FilmGroupsToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    name: Schema.String,
    films: Schema.Array(Schema.String),
    labels: Schema.Array(Schema.String),
  }),
)

/** Every group, in the file's order. A group without exactly 3 films and
 * 3 labels is `invalid_config`. */
export const readFilmGroups: Effect.Effect<
  ReadonlyArray<FilmGroup>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const table = yield* (yield* Environment).readConfig(
    'film_groups',
    FilmGroupsToml,
  )
  const groups = Object.entries(table).map(([id, group]) => ({ id, ...group }))
  const wrong = groups.find(
    (g) => g.films.length !== GROUP_SIZE || g.labels.length !== GROUP_SIZE,
  )
  if (wrong !== undefined)
    return yield* engineError(
      'invalid_config',
      `config/film_groups.toml: o grupo '${wrong.id}' precisa de ${GROUP_SIZE} filmes e ${GROUP_SIZE} rótulos`,
    )
  return groups
})

// Escolha de grupo [group pick] (#415): before the Perguntas par a par, the Link da Sessão asks a Presente with few
// Notas "Qual destes grupos tem mais a sua cara?", with the groups of `config/film_groups.toml`. She picks 1 to
// `MAX_GROUP_PICKS` of them, or none. Research #405 measured it: one pick lifts a newcomer's recall@50 more than
// the 10 pairs, and the two together most. The signal is the group's 3 films, used as seeds of the MovieLens
// neighbourhood (`signals/group-pick.ts`); the labels only name the group.
//
// She is asked once per Session, and not at all once she has an Escolha de grupo of her own. A group with a film
// out of the Catálogo is not shown. The answer waits in the Session's `group_picks:` until the Dono decides,
// together with her pairwise answers (`decidePairwise`):
//
//     group_picks:
//     - {person: teo, groups: [bittersweet, noir], date: '2026-11-20'}
//     - {person: quim, groups: [], date: '2026-11-20'}
//
// An empty list is "nenhum": it waits for nothing. Recorded, each group becomes an Escolha de grupo in her file,
// with the group's films as the config has them then; each answer gets `recorded_on` (or `discarded_on`).

/** The most groups one answer picks. */
export const MAX_GROUP_PICKS = 3

/** The Fonte of the Escolhas de grupo an answer becomes. */
export const groupPickSource = (session: string) =>
  `escolha de grupo ${session}`

/** A group as the Link da Sessão shows it. */
export interface GroupChoice {
  readonly id: string
  readonly name: string
  readonly labels: ReadonlyArray<string>
  readonly films: ReadonlyArray<FilmRef>
}

export interface GroupPickRequest {
  readonly session: string
  /** A slug among the current Presentes. */
  readonly person: string
}

export interface GroupPickAnswer extends GroupPickRequest {
  /** The groups' ids, none for "nenhum". */
  readonly groups: ReadonlyArray<string>
}

/** An answer as `answerGroupPick` wrote it. */
type Stored = {
  person: string
  groups: string[]
  recorded_on?: string
  discarded_on?: string
}

/** The answers in `group_picks:`. One with no groups ("nenhum") waits for
 * nothing. */
const groupPicks = waitingList(
  'group_picks',
  (item) => item as Stored,
  (answer) => awaitsOwner(answer) && answer.groups.length > 0,
)

/** The waiting answers of `person`, each with its place in the list. */
const waitingGroupPicksOf = (
  front: YamlMapping,
  person: string,
): ReadonlyArray<readonly [number, ReadonlyArray<string>]> =>
  groupPicks
    .waiting(front)
    .flatMap(([index, answer]) =>
      answer.person === person ? [[index, answer.groups] as const] : [],
    )

/** The people with waiting answers, in the order each first answered. */
const peopleWithGroupPicks = (front: YamlMapping): string[] => [
  ...new Set(groupPicks.waiting(front).map(([, a]) => a.person)),
]

const FILMS_IN_CATALOG = `
SELECT f.id, ${titlesSql('f')}, f.ano FROM filmes f
WHERE f.id IN (SELECT value FROM json_each(?))`

/** The groups with every film in the Catálogo, each film with its title
 * and year; the others are left out. */
const inCatalog = (
  db: Connection,
  groups: ReadonlyArray<FilmGroup>,
): Effect.Effect<GroupChoice[], SqliteError> =>
  Effect.gen(function* () {
    const ids = [...new Set(groups.flatMap((g) => g.films))]
    const films = new Map<string, FilmRef>(
      (yield* db.all(FILMS_IN_CATALOG, JSON.stringify(ids))).map((row) => [
        text(row, 'id'),
        {
          id: text(row, 'id'),
          title: text(row, 'titulo'),
          ...secondOf(row),
          year: numOrNull(row, 'ano'),
        },
      ]),
    )
    return groups.flatMap((group) => {
      const refs = group.films.flatMap((id) => {
        const film = films.get(id)
        return film === undefined ? [] : [film]
      })
      return refs.length === group.films.length
        ? [
            {
              id: group.id,
              name: group.name,
              labels: group.labels,
              films: refs,
            },
          ]
        : []
    })
  })

/** The groups of `ids` that are still in the config and the Catálogo, in
 * the config's order. */
const groupChoices = (
  db: Connection,
  ids: ReadonlyArray<string>,
): Effect.Effect<GroupChoice[], EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const wanted = new Set(ids)
    return yield* inCatalog(
      db,
      (yield* readFilmGroups).filter((g) => wanted.has(g.id)),
    )
  })

const hasOwnPick = (db: Connection, person: string) =>
  Effect.map(
    db.get('SELECT 1 AS found FROM escolhas_de_grupo WHERE pessoa = ?', person),
    (row) => row !== undefined,
  )

/** The groups to ask `person`, or null when she is not asked: she
 * answered in this Session, has enough Notas of her own or an Escolha de
 * grupo already, or no group is in the Catálogo. */
const questionIn = (
  db: Connection,
  front: YamlMapping,
  person: string,
): Effect.Effect<
  ReadonlyArray<GroupChoice> | null,
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    if (groupPicks.entries(front).some(([, a]) => a.person === person))
      return null
    if (!(yield* hasFewRatings(db, person, weights))) return null
    if (yield* hasOwnPick(db, person)) return null
    const groups = yield* inCatalog(db, yield* readFilmGroups)
    return groups.length === 0 ? null : groups
  })

/** The groups the Link da Sessão asks a Presente of an open Session, or
 * null when it asks none. */
export const groupPickQuestion = (
  request: GroupPickRequest,
): Effect.Effect<
  ReadonlyArray<GroupChoice> | null,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readAttendedSession(
      request.session,
      request.person,
    )
    return yield* (yield* Sqlite).read((db) =>
      questionIn(db, frontmatter, request.person),
    )
  })

const invalid = (message: string) => engineError('invalid_usage', message)

/** Keeps the answer in the Session, waiting for the Dono: up to
 * `MAX_GROUP_PICKS` different groups among those asked, or none. Only
 * while the question is asked, so once per Session. One commit, by the
 * Session's Dono. */
export const answerGroupPick = (
  answer: GroupPickAnswer,
): Effect.Effect<
  { readonly groups: ReadonlyArray<string> },
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { session, person, groups } = answer
    if (new Set(groups).size !== groups.length)
      return yield* invalid('cada grupo só pode ser escolhido uma vez')
    if (groups.length > MAX_GROUP_PICKS)
      return yield* invalid(`escolha até ${MAX_GROUP_PICKS} grupos`)
    const { today } = yield* Run
    const writer = yield* DataStore
    const author = yield* authorFor(yield* sessionOwner(session))
    return yield* writer.transactionFiles(
      { author, message: `group pick ${session} ${person}` },
      (db) =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readAttendedSession(
            session,
            person,
          )
          const front = new Map(frontmatter)
          const asked = yield* questionIn(yield* required(db), front, person)
          if (asked === null)
            return yield* invalid(
              `${person} não tem grupos a escolher na Sessão ${session}`,
            )
          const ids = new Set(asked.map((g) => g.id))
          const unknown = groups.find((g) => !ids.has(g))
          if (unknown !== undefined)
            return yield* invalid(
              `o grupo '${unknown}' não está entre os perguntados`,
            )
          groupPicks.append(front, [
            new Map<string, YamlValue>([
              ['person', person],
              ['groups', [...groups]],
              ['date', today],
            ]),
          ])
          yield* writeSession(session, front, body)
          return { groups }
        }),
    )
  })

/** Adds an Escolha de grupo to `person` for each group of the waiting
 * answers still in the config and the Catálogo. */
const addGroupPicks = (
  db: Connection,
  input: {
    readonly person: Person
    readonly groups: ReadonlyArray<string>
    readonly session: string
    readonly today: string
  },
) =>
  Effect.gen(function* () {
    let person = input.person
    let added = 0
    for (const group of yield* groupChoices(db, input.groups)) {
      const result = yield* addItem(person, 'group_picks', {
        date: input.today,
        source: groupPickSource(input.session),
        group: group.id,
        label: group.name,
        films: group.films.map((f) => f.id),
      })
      person = result.person
      added += Number(result.added)
    }
    return { person, added }
  })

// Perguntas par a par [pairwise questions] (#181): "which of the two did you like more?", asked of a Presente
// through the Link da Sessão.
//
// The films are the ones she has no Já visto for, by the entropy of their MovieLens ratings times the log of how
// many there are (Rashid et al. 2002, `entropia_movielens`): a film many people saw and that splits them says more
// about whoever answers. Past those, by IMDb votes. Adult films are never asked. Pairs go in that order, two films
// at a time, up to `[pairwise] pairs` per Presente and Session, answered or skipped. Only a Presente with fewer
// Notas than `[rating_percentile] min_ratings` (a guest, someone new) is asked: whoever has her own scale has said
// enough.
//
// The answers wait in the Session's `pairwise:` until the Dono decides, since gosto permanente is written only
// after her yes:
//
//     pairwise:
//     - {person: teo, films: [tt9000201, tt9000101], choice: tt9000101, date: '2026-11-20'}
//     - {person: teo, films: [tt9000702, tt9000105], choice: null, date: '2026-11-20'}
//
// Recorded, the chosen film becomes a Nota of `PAIRWISE_RATING` (weak on the ruler) and the other a Já visto with
// no Nota; then each answer gets `recorded_on` (or `discarded_on`) and no longer waits.
//
// A guest's Vi e gostei / Vi e não gostei of the swipe (#378, `seen-gestures.ts`) waits in the same place and goes
// with the same decision.

/** The chosen film's Nota: 3,5 of 5, weak on the ruler. */
export const PAIRWISE_RATING = 3.5

/** The Fonte of what the answers become. The Nota says it came from an
 * answer by its own mark (`Seen.pairwise`), not by this text. */
export const pairwiseSource = (session: string) =>
  `perguntas par a par ${session}`

export interface PairwiseRequest {
  readonly session: string
  /** A slug among the current Presentes. */
  readonly person: string
}

export interface PairwiseQuestions {
  /** Pairs she answered or skipped in this Session. */
  readonly answered: number
  /** The pairs left, in the order to ask. */
  readonly pairs: ReadonlyArray<readonly [FilmRef, FilmRef]>
}

export interface PairwiseAnswer extends PairwiseRequest {
  /** The pair as asked. */
  readonly films: readonly [string, string]
  /** One of `films`; null is "não vi os dois". */
  readonly choice: string | null
}

export interface WaitingAnswer {
  readonly chosen: FilmRef
  readonly other: FilmRef
}

/** A guest's Vi e gostei / Vi e não gostei (#378) or Já vi, mas reveria
 * (#401) that waits. */
export interface WaitingGesture {
  readonly film: FilmRef
  readonly reaction: GestureReaction
}

export interface WaitingAnswers {
  readonly person: string
  readonly name: string
  /** The groups she picked (#415), before the pairs. */
  readonly groups: ReadonlyArray<GroupChoice>
  readonly answers: ReadonlyArray<WaitingAnswer>
  readonly seen: ReadonlyArray<WaitingGesture>
}

export interface PairwiseDecision {
  readonly session: string
  readonly person: string
  /** true is the Dono's yes; false discards the answers. */
  readonly record: boolean
}

type PairwiseStored = {
  person?: unknown
  films?: unknown
  choice?: unknown
  recorded_on?: unknown
  discarded_on?: unknown
}

/** The answers in `pairwise:`. */
const pairwiseList = waitingList('pairwise', (item) => item as PairwiseStored)

const filmsOf = (answer: PairwiseStored): string[] =>
  Array.isArray(answer.films) ? answer.films.map(String) : []

/** Every kind of answer that waits for the Dono in a Session. */
const WAITING: ReadonlyArray<Pick<WaitingList<object>, 'discardAll'>> = [
  groupPicks,
  gestureList,
  pairwiseList,
]

/** Discard the answers, gestures and groups picked that have not become
 * taste yet. */
function discardWaitingAnswers(front: Map<string, YamlValue>, today: string) {
  for (const list of WAITING) list.discardAll(front, today)
}

const pairwiseInvalid = (message: string) =>
  engineError('invalid_usage', message)

/** The open Session, with `person` among its Presentes. */
const sessionFor = (request: PairwiseRequest) =>
  readAttendedSession(request.session, request.person)

const QUESTION_FILMS = `
SELECT f.id, ${titlesSql('f')}, f.ano
FROM entropia_movielens e
JOIN filmes f ON f.id = e.filme_id
WHERE f.kind = 'film' AND ${isShownSql('f.id')}
  AND f.id NOT IN (SELECT filme_id FROM ja_vistos WHERE pessoa = ?1)
  AND f.id NOT IN (SELECT filme_id FROM adultos)
  AND f.id NOT IN (SELECT value FROM json_each(?2))
ORDER BY e.entropia * ln(e.avaliacoes) DESC, f.votos DESC, f.id
LIMIT ?3`

const BY_VOTES = `
SELECT f.id, ${titlesSql('f')}, f.ano
FROM filmes f
WHERE f.kind = 'film' AND ${isShownSql('f.id')}
  AND f.id NOT IN (SELECT filme_id FROM ja_vistos WHERE pessoa = ?1)
  AND f.id NOT IN (SELECT filme_id FROM adultos)
  AND f.id NOT IN (SELECT value FROM json_each(?2))
  AND f.id NOT IN (SELECT filme_id FROM entropia_movielens)
ORDER BY f.votos DESC, f.id
LIMIT ?3`

/** Each id, with its title and year; an id out of the Catálogo is its own
 * title. */
const FILMS_BY_ID = `
SELECT j.value AS id, COALESCE(${displayTitleSql('f')}, j.value) AS titulo,
       ${secondNameSql('f')} AS segundo_titulo, f.ano
FROM json_each(?) j LEFT JOIN filmes f ON f.id = j.value`

const filmOf = (row: Row): FilmRef => ({
  id: text(row, 'id'),
  title: text(row, 'titulo'),
  ...secondOf(row),
  year: numOrNull(row, 'ano'),
})

/** The pairs left for `person`, given the films already asked of her. */
const pairsLeft = (
  db: Connection,
  person: string,
  asked: ReadonlyArray<string>,
  pairs: number,
): Effect.Effect<Array<readonly [FilmRef, FilmRef]>, SqliteError> =>
  Effect.gen(function* () {
    const wanted = pairs * 2
    const params = [person, JSON.stringify(asked), wanted] as const
    const films = (yield* db.all(QUESTION_FILMS, ...params)).map(filmOf)
    if (films.length < wanted)
      films.push(
        ...(yield* db.all(
          BY_VOTES,
          person,
          JSON.stringify(asked),
          wanted - films.length,
        )).map(filmOf),
      )
    const out: Array<readonly [FilmRef, FilmRef]> = []
    for (let i = 0; i + 1 < films.length; i += 2)
      out.push([films[i]!, films[i + 1]!])
    return out
  })

/** Hers in this Session: how many, and every film they asked about. */
const askedOf = (front: YamlMapping, person: string) => {
  const hers = pairwiseList
    .entries(front)
    .map(([, a]) => a)
    .filter((a) => a.person === person)
  return { answered: hers.length, films: hers.flatMap(filmsOf) }
}

const questionsIn = (
  db: Connection,
  front: YamlMapping,
  person: string,
): Effect.Effect<PairwiseQuestions, SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { answered, films } = askedOf(front, person)
    if (!(yield* hasFewRatings(db, person, weights)))
      return { answered, pairs: [] }
    const pairs = yield* pairsLeft(
      db,
      person,
      films,
      Math.max(0, weights.pairwise.pairs - answered),
    )
    return { answered, pairs }
  })

/** The pairs left for a Presente of an open Session. */
export const pairwiseQuestions = (
  request: PairwiseRequest,
): Effect.Effect<
  PairwiseQuestions,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* sessionFor(request)
    return yield* (yield* Sqlite).read((db) =>
      questionsIn(db, frontmatter, request.person),
    )
  })

/** Keeps an answer in the Session, waiting for the Dono. Only the next
 * pairs left are answerable, each once; the choice is one of the pair or
 * null. One commit, by the Session's Dono. */
export const answerPairwise = (
  answer: PairwiseAnswer,
): Effect.Effect<
  { readonly answered: number },
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { session, person, films, choice } = answer
    if (choice !== null && !films.includes(choice))
      return yield* pairwiseInvalid(
        'a escolha precisa ser um dos dois filmes do par',
      )
    const { today } = yield* Run
    const writer = yield* DataStore
    const author = yield* authorFor(yield* sessionOwner(session))
    return yield* writer.transactionFiles(
      { author, message: `pairwise ${session} ${person}` },
      (db) =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* sessionFor(answer)
          const front = new Map(frontmatter)
          const { pairs } = yield* questionsIn(
            yield* required(db),
            front,
            person,
          )
          const asked = pairs.some(
            (pair) =>
              pair.every((film) => films.includes(film.id)) &&
              films[0] !== films[1],
          )
          if (!asked)
            return yield* pairwiseInvalid(
              `o par ${films.join(', ')} não está entre as perguntas de ${person}`,
            )
          pairwiseList.append(front, [
            new Map<string, YamlValue>([
              ['person', person],
              ['films', [...films]],
              ['choice', choice],
              ['date', today],
            ]),
          ])
          yield* writeSession(session, front, body)
          return { answered: askedOf(front, person).answered }
        }),
    )
  })

/** What waits for the Dono's yes, by Presente in the order each first
 * answered, picked or gestured: the groups she picked, each answer with a
 * choice, as chosen and other, and each Vi e gostei / Vi e não gostei. */
export const pairwiseAnswers = (
  session: string,
): Effect.Effect<
  ReadonlyArray<WaitingAnswers>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(session)
    const waiting = pairwiseList
      .waiting(frontmatter)
      .map(([, a]) => a)
      .filter((a) => typeof a.choice === 'string')
    const gestures = waitingGestures(frontmatter)
    const people = [
      ...new Set([
        ...peopleWithGroupPicks(frontmatter),
        ...waiting.map((a) => String(a.person)),
        ...gestures.map((g) => g.person),
      ]),
    ]
    if (people.length === 0) return []
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const ids = [
          ...new Set([
            ...waiting.flatMap(filmsOf),
            ...gestures.map((g) => g.film),
          ]),
        ]
        const { films, names } = yield* waitingDetails(db, people, ids)
        const out: WaitingAnswers[] = []
        for (const person of people) {
          const groups = yield* groupChoices(
            db,
            waitingGroupPicksOf(frontmatter, person).flatMap(([, g]) => g),
          )
          const answers = waiting
            .filter((a) => a.person === person)
            .map((answer) => {
              const chosen = String(answer.choice)
              const other = filmsOf(answer).find((f) => f !== chosen)!
              return { chosen: films.get(chosen)!, other: films.get(other)! }
            })
          const seen = gestures
            .filter((g) => g.person === person)
            .map(({ film, reaction }) => ({ film: films.get(film)!, reaction }))
          if (groups.length > 0 || answers.length > 0 || seen.length > 0)
            out.push({
              person,
              name: names.get(person)!,
              groups,
              answers,
              seen,
            })
        }
        return out
      }),
    )
  })

const waitingDetails = Effect.fnUntraced(function* (
  db: Connection,
  people: readonly string[],
  ids: readonly string[],
) {
  const films = new Map(
    (yield* db.all(FILMS_BY_ID, JSON.stringify(ids))).map((row) => [
      text(row, 'id'),
      filmOf(row),
    ]),
  )
  const names = new Map(
    (yield* db.all(
      `SELECT j.value AS slug, COALESCE(p.nome, j.value) AS nome
             FROM json_each(?) j LEFT JOIN pessoas p ON p.slug = j.value`,
      JSON.stringify(people),
    )).map((row) => [text(row, 'slug'), text(row, 'nome')]),
  )
  return { films, names }
})

/** Records a Presente's waiting answers: the chosen films become Notas
 * of `PAIRWISE_RATING` and the others Já vistos with no Nota, skipping a
 * film she already has a Já visto for. */
const recordAnswers = (
  db: Connection | null,
  input: {
    readonly person: Person
    readonly mine: ReadonlyArray<readonly [number, PairwiseStored]>
    readonly session: string
    readonly today: string
  },
) =>
  Effect.gen(function* () {
    const { mine, session, today } = input
    let person = input.person
    let added = 0
    const connection = yield* required(db)
    const seen = new Set(
      (yield* connection.all(
        'SELECT filme_id FROM ja_vistos WHERE pessoa = ?',
        person.slug,
      )).map((row) => text(row, 'filme_id')),
    )
    const labels = new Map(
      (yield* connection.all(
        FILMS_BY_ID,
        JSON.stringify(mine.flatMap(([, a]) => filmsOf(a))),
      )).map((row) => [text(row, 'id'), text(row, 'titulo')]),
    )
    for (const [, answer] of mine) {
      if (typeof answer.choice !== 'string') continue
      for (const film of filmsOf(answer)) {
        if (seen.has(film)) continue
        seen.add(film)
        const result = yield* addItem(person, 'seen', {
          date: today,
          source: pairwiseSource(session),
          target: film,
          label: labels.get(film)!,
          rating: film === answer.choice ? PAIRWISE_RATING : null,
          pairwise: film === answer.choice,
        })
        person = result.person
        added += Number(result.added)
      }
    }
    return { person, added }
  })

/** The Dono's decision on a Presente's waiting answers, groups and
 * gestures. Recorded, the chosen films become Notas of `PAIRWISE_RATING`
 * and the others Já vistos with no Nota, skipping a film she already has a
 * Já visto for, each group she picked an Escolha de grupo (#415), and each
 * Vi e gostei / Vi e não gostei a Já visto and a Declarado; either way they
 * stop waiting. One commit. Works on a closed Session too: the answers are
 * still there. */
export const decidePairwise = (
  decision: PairwiseDecision,
): Effect.Effect<
  { readonly person: string; readonly added: number },
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { session, record } = decision
    const { today } = yield* Run
    const writer = yield* DataStore
    const author = yield* authorFor(yield* sessionOwner(session))
    return yield* writer.transactionFiles(
      {
        author,
        message: `pairwise ${record ? 'record' : 'discard'} ${session} ${decision.person}`,
      },
      (db) => settlePairwise(db, decision, today),
    )
  })

const settlePairwise = Effect.fnUntraced(function* (
  db: Connection | null,
  decision: PairwiseDecision,
  today: string,
) {
  const { session, record } = decision
  const read = yield* readSession(session)
  const front = new Map(read.frontmatter)
  let person = yield* resolvePerson(decision.person)
  const slug = person.slug
  const mine = pairwiseList.waiting(front).filter(([, a]) => a.person === slug)
  const picks = waitingGroupPicksOf(front, slug)
  let added = 0
  if (record) {
    const recorded = yield* recordAnswers(db, {
      person,
      mine,
      session,
      today,
    })
    const picked = yield* addGroupPicks(yield* required(db), {
      person: recorded.person,
      groups: picks.flatMap(([, groups]) => groups),
      session,
      today,
    })
    person = picked.person
    added = recorded.added + picked.added
    if (added > 0) yield* savePersonAndSync(db, person)
  }
  const mark = record ? 'recorded_on' : 'discarded_on'
  const gestures = waitingGestures(front).filter((g) => g.person === slug)
  if (record && gestures.length > 0) {
    person = yield* recordGestures(db, {
      person,
      gestures,
      session,
      today,
    })
    added += gestures.length
  }
  settleGestures(front, record ? 'record' : 'discard', today, slug)
  pairwiseList.settle(
    front,
    mine.map(([index]) => index),
    mark,
    today,
  )
  groupPicks.settle(
    front,
    picks.map(([index]) => index),
    mark,
    today,
  )
  if (mine.length > 0 || picks.length > 0 || gestures.length > 0)
    yield* writeSession(session, front, read.body)
  return { person: slug, added }
})

export type DeleteSessionRequest = {
  readonly session: string
  /** Omit the choice when confirming deletion of a Session without Fatos. */
  readonly mode?: 'keep_taste' | 'erase'
}

/** The Session to delete and the Dono deleting it, who was there. */
const deletableSession = (id: string) =>
  Effect.gen(function* () {
    const file = yield* readSession(id)
    return { file, owner: yield* attendingOwner(file.frontmatter, 'excluir') }
  })

const hasFacts = (db: Connection, id: string) =>
  Effect.map(
    db.get(
      `SELECT 1 FROM ja_visto WHERE sessao = ?1 OR fonte = ?2
       UNION ALL SELECT 1 FROM notas WHERE sessao = ?1 OR fonte = ?2
       UNION ALL SELECT 1 FROM declarados WHERE sessao = ?1 OR fonte = ?2
       UNION ALL SELECT 1 FROM reacoes WHERE sessao = ?1
       LIMIT 1`,
      id,
      billboardSource(id),
    ),
    (row) => row !== undefined,
  )

/** What the Dono needs to confirm before deleting the Session. */
export const sessionDeletion = (id: string) =>
  Effect.gen(function* () {
    yield* deletableSession(id)
    return {
      hasFacts: yield* (yield* Sqlite).read((db) => hasFacts(db, id)),
    }
  })

/** The Cartaz writes its Já vistos and Declarados into the Pessoas' files,
 * unlike the Feedback. Erasing removes those too. Recorded pairwise
 * answers have a different Fonte and stay. */
const eraseBillboardFacts = (db: Connection, id: string) =>
  Effect.gen(function* () {
    const source = billboardSource(id)
    const rows = yield* db.all(
      `SELECT pessoa FROM ja_vistos WHERE fonte = ?1
       UNION SELECT pessoa FROM declarados WHERE fonte = ?1`,
      source,
    )
    if (rows.length === 0) return
    const slugs = new Set(rows.map((row) => String(row['pessoa'])))
    for (const person of yield* readPeople) {
      if (!slugs.has(person.slug)) continue
      let updated = person
      for (const seen of yield* items(person, 'seen'))
        if (seen.source === source)
          updated = yield* removeItem(updated, 'seen', seen)
      for (const stated of yield* items(person, 'stated'))
        if (stated.source === source)
          updated = yield* removeItem(updated, 'stated', stated)
      if (updated !== person) yield* savePersonAndSync(db, updated)
    }
  })

/** Deletes a Session, by a Dono who was there. All file changes and the
 * derived rows go through the same write as the Dono's commit. */
export const deleteSession = ({ session: id, mode }: DeleteSessionRequest) =>
  Effect.gen(function* () {
    const { owner } = yield* deletableSession(id)
    const { today } = yield* Run
    const writer = yield* DataStore
    return yield* writer.transaction(
      { author: authorOf(owner), message: `delete session ${id}` },
      (db) =>
        Effect.gen(function* () {
          // Read again under the write: the Session or the Dono may have
          // changed since.
          const { file } = yield* deletableSession(id)
          const { frontmatter, body } = file
          const anyFacts = yield* hasFacts(db, id)
          if (anyFacts && mode !== 'keep_taste' && mode !== 'erase')
            return yield* engineError(
              'invalid_usage',
              'Escolha se quer manter ou apagar os Fatos da Sessão.',
            )
          if (anyFacts && mode === 'keep_taste') {
            const front = new Map(frontmatter)
            discardWaitingAnswers(front, today)
            front.set('deleted_on', today)
            yield* syncSession(db, id, front)
            yield* writeSession(id, front, body)
          } else {
            yield* clearSession(db, id)
            if (anyFacts) yield* eraseBillboardFacts(db, id)
            yield* eraseSessionFile(id)
          }
          return { session: id }
        }),
    )
  })

// Editing an open Session's request and Restrições (#372, map #369): the app's form gives the whole request again,
// and saving is a refazer with Mantidos. Every film on the current screen is kept: the ones a new Veto or Restrição
// breaks drop and their places refill, and a new Clima or a new similar replaces the list (#179, #68). No Python
// twin.
//
// The edit replaces the request: a field it leaves out is a Restrição removed, the inherited ones too (the similar
// goes with `noSimilar`, Com fulano with `noWithPeople`, the Série na ordem back to its default); the Exceções
// (#537) only add up, as on any refazer; the list filters (#988) go when the edit leaves them out. The Painel is
// the exception: left out, the version's stays, as on any redo (#503). The Presentes stay the current version's
// unless the edit gives them (#548: a new Session continued in today's open one), and the Regra stays, but "de
// fulano" with fulano gone falls back to the default; the size (`count`) is the form's, or the current one when it
// leaves it out. Each film that stays keeps its number. A told Session refuses (`closed_session`), and so do a Dono
// who is not among the Presentes and an edit of a version that is no longer the current one.

/** What the edit form asks: the request and the Restrições, everything
 * the Session keeps in its context. */
export type SessionRequestEdit = Pick<
  RecommendSessionRequest,
  | 'request'
  | 'count'
  | 'maxDuration'
  | 'minDuration'
  | 'since'
  | 'until'
  | 'language'
  | 'child'
  | 'triggers'
  | 'similar'
  | 'unseen'
  | 'noSlow'
  | 'noViolence'
  | 'noSad'
  | 'noMoods'
  | 'onlyMoods'
  | 'tags'
  | 'onlyTags'
  | 'minRating'
  | 'minVotes'
  | 'withPeople'
  | 'watchlistOnly'
  | 'seriesOrder'
  | 'onlyOurs'
  | 'filters'
  | 'panel'
  | 'exceptions'
  | 'anime'
> & {
  readonly moods: ReadonlyArray<string>
  /** The new group (#548); the current Presentes when left out. */
  readonly attendees?: ReadonlyArray<string>
  /** The version the edit was made on; the current one when left out. */
  readonly version?: number
}

/** The fields of the current request the form shows again, as they were;
 * the similar, the Série na ordem and Só o que temos come from the stored
 * Restrições. */
const EDIT_FIELDS = [
  'request',
  'count',
  'maxDuration',
  'minDuration',
  'since',
  'until',
  'language',
  'child',
  'triggers',
  'unseen',
  'noSlow',
  'noViolence',
  'noSad',
  'noMoods',
  'onlyMoods',
  'tags',
  'onlyTags',
  'minRating',
  'minVotes',
  'watchlistOnly',
  'panel',
  'anime',
] as const satisfies ReadonlyArray<keyof SessionRequestEdit>

/** What the edit form starts with: the current version's request and
 * Restrições, the inherited ones too (the similar's references, Com
 * fulano's people, a Série na ordem other than the default), and who the
 * Presentes are. */
export const sessionRequestEditDraft = (id: string) =>
  Effect.gen(function* () {
    const front = yield* openSessionFront(id)
    const asked = yield* sessionRedoRequest(id)

    const household = front.get('household')
    const draft: SessionRequestEdit & {
      readonly attendees: ReadonlyArray<string>
      /** The Casa the Session started from (#489), whose services Só o
       * que temos sends (#500). */
      readonly household?: string
      /** The list's kind (#512), which a redo keeps: the form shows it
       * read-only (#933). */
      readonly kind?: 'show'
    } = {
      ...(Object.fromEntries(
        EDIT_FIELDS.filter((key) => asked[key] !== undefined).map((key) => [
          key,
          asked[key],
        ]),
      ) as Pick<SessionRequestEdit, (typeof EDIT_FIELDS)[number]>),
      attendees: asked.attendees ?? [],
      moods: asked.moods ?? [],
      ...draftConstraints(front),
      ...(typeof household === 'string' && household !== '' && { household }),
      ...(asked.kind === 'show' && { kind: 'show' as const }),
    }
    return draft
  })

function draftConstraints(front: YamlMapping) {
  const context = front.get('context')
  const list = isMapping(context) ? context.get('constraints') : undefined
  const stored = (isSequence(list) ? list : [])
    .filter(isMapping)
    .map((item) => yamlToJson(item) as StoredConstraint)
  const films = stored.find((c) => c['name'] === 'similar')?.['films']
  const people = stored.find((c) => c['name'] === 'with_person')?.['people']
  const exceptions = stored.find((c) => c['name'] === 'exceptions')?.['films']
  const ours = stored.find((c) => c['name'] === 'only_ours')
  const lists = stored.find((c) => c['name'] === 'list_filters')
  const services = ours?.['services']
  const collectionOf = ours?.['household']
  const mode = SERIES_ORDER_MODES.find(
    (m) => m === stored.find((c) => c['name'] === 'series_order')?.['mode'],
  )
  return {
    ...(Array.isArray(films) &&
      films.length > 0 && { similar: films.map(String) }),
    ...(Array.isArray(people) &&
      people.length > 0 && { withPeople: people.map(String) }),
    ...(Array.isArray(exceptions) &&
      exceptions.length > 0 && { exceptions: exceptions.map(String) }),
    ...(mode !== undefined &&
      mode !== DEFAULT_SERIES_ORDER && { seriesOrder: mode }),
    ...(ours !== undefined && {
      onlyOurs: {
        services: Array.isArray(services) ? services.map(Number) : [],
        // The Casa whose Coleção counts too (#656).
        ...(typeof collectionOf === 'string' && { household: collectionOf }),
      },
    }),
    // The list filters (#988), without the labels the version kept.
    ...(lists !== undefined && { filters: storedFilters(lists) }),
  }
}

/** The redo's warning about a keep it ignored speaks of `--manter`, which
 * the edit never asked. */
const aboutKeep = (warning: string) => warning.startsWith('--manter ')

/** Redoes open Session `id` with `edit` as its request, keeping the films
 * that still pass. */
export const editSessionRequest = (
  id: string,
  { version, attendees, ...asked }: SessionRequestEdit,
) =>
  Effect.gen(function* () {
    // The draft's Casa (#500) only names the Casa's services: a redo
    // opens no Casa.
    const {
      household: _casa,
      kind: _kind,
      ...edit
    }: Omit<SessionRequestEdit, 'version' | 'attendees'> & {
      readonly household?: string
      readonly kind?: 'show'
    } = asked
    yield* seeAttendeeOptions
    const front = yield* openSessionFront(id)
    const current = yield* sessionRedoRequest(id)
    const keep = shownFilms(currentVersion(front)).map((film) => film.id)
    const group =
      attendees === undefined || attendees.length === 0
        ? { attendees: current.attendees, rule: current.rule, by: current.by }
        : yield* forGroup(current, attendees)
    const redone = yield* editSession(
      front,
      {
        ...edit,
        ...group,
        session: id,
        count: edit.count ?? current.count,
        // Empty words clear the ones the Session kept.
        request: edit.request ?? '',
        noSimilar: !edit.similar?.length,
        noWithPeople: !edit.withPeople?.length,
        seriesOrder: edit.seriesOrder ?? DEFAULT_SERIES_ORDER,
        // Left out is the default, on (#996).
        unseen: edit.unseen ?? true,
        onlyOurs: edit.onlyOurs ?? { services: [] },
        filters: edit.filters ?? {},
        keep: keep.length > 0 ? [keep.join(',')] : undefined,
      },
      version,
    )
    return {
      ...redone,
      warnings: redone.warnings.filter((warning) => !aboutKeep(warning)),
    }
  })

// Indicação [nomination] (#506, map #456): any Presente nominates a film for the open Session, the Dono on the
// Cartaz, the others on the Link da Sessão. The Session keeps one open nomination per Presente, outside the
// versions, so every redo carries it; a new one replaces hers:
//
//     nominations:
//     - {person: teo, film: tt9000101, date: '2026-11-20'}
//
// Nominating redoes the Session with every film of the screen kept, each at its number, and the nominated film
// after them (`recommendation/ nomination.ts`). One that a Veto, a Restrição or the IMDb minimum keeps out is
// refused with the reason, and nothing is written; a stored one that a later redo keeps out leaves `nominations`.
// It records no taste.

/** What a Presente nominates. */
export interface NominateRequest {
  /** The Session's id. */
  readonly session: string
  /** Her slug. */
  readonly person: string
  /** The film's IMDb id. */
  readonly film: string
}

/** A Presente nominates a film: the Session is redone with it after the
 * films of the screen, or the nomination is refused with the reason. */
export const nominateFilm = (request: NominateRequest) =>
  Effect.gen(function* () {
    const front = yield* openSessionFront(request.session)
    yield* checkNominator(front, request.person)
    return yield* redoKeepingScreen(request.session, front, {
      nominate: { person: request.person, film: request.film },
    })
  })

/** What a Presente asks before nominating (#1077): which films of a
 * search would not enter. */
export interface NominationCheckRequest {
  readonly session: string
  readonly person: string
  /** The films' IMDb ids. */
  readonly films: ReadonlyArray<string>
}

/** Each film of the request that would not enter the open Session if she
 * nominated it, with why ("Veto de Iara a terror", "Teo já viu"); one
 * pass for all of them, and nothing written. */
export const nominationCheck = (request: NominationCheckRequest) =>
  Effect.gen(function* () {
    const front = yield* openSessionFront(request.session)
    yield* checkNominator(front, request.person)
    const films = [...new Set(request.films)].filter((id) => /^tt\d+$/.test(id))
    const refused = yield* nominationRefusalsFor(
      request.session,
      front,
      request.person,
      films,
    )
    return {
      refusals: refused.map(({ id, why, reason }) => ({ id, why, reason })),
    }
  })

// Surpreenda-me [surprise] (#652, map #461): on an open Session, a Dono among the Presentes gets one film drawn
// from the current version's list, the films no Voto, Trocar or Já vi took out (Hoje é este's list), in its order.
// The film at position k of that list weighs 1/k, so the top of the list comes up more often and the whole list
// stays possible.
//
// The draw is seeded by the Session's id, its version and the films already drawn (`after`, which the client sends
// back), never by the clock: the same question gives the same film, nothing is stored, and "Outro" (with the drawn
// film added to `after`) never repeats one. Accepting the film is Hoje é este's confirm (`confirmTonight`);
// refusing records nothing.

export interface SurpriseDrawRequest {
  /** The Session's id. */
  readonly session: string
  /** The films already drawn in this Session, in any order. */
  readonly after: ReadonlyArray<string>
}

/** The drawn film. */
export interface SurpriseDraw extends SecondTitle {
  readonly film: string
  /** As the screen keeps it; its IMDb id when it has none. */
  readonly title: string
  /** How many films "Outro" may still draw after this one. */
  readonly left: number
}

/** A uniform in [0, 1) from 48 bits of the key's SHA-256. */
const uniform = (key: string): number =>
  createHash('sha256').update(key).digest().readUIntBE(0, 6) / 2 ** 48

/** Draws from `pool` (each film with its weight) at `u` in [0, 1). */
const pick = <T extends { readonly weight: number }>(
  pool: ReadonlyArray<T>,
  u: number,
): T => {
  const total = pool.reduce((sum, item) => sum + item.weight, 0)
  let edge = u * total
  for (const item of pool) {
    edge -= item.weight
    if (edge < 0) return item
  }
  return pool.at(-1)!
}

/** One film drawn from the open Session's current list, without the films
 * of `after`; null when "Outro" has drawn them all. Only a Dono among the
 * Presentes (the logged-in `Owner`) draws. */
export const surpriseDraw = (
  request: SurpriseDrawRequest,
): Effect.Effect<
  SurpriseDraw | null,
  EngineError | SqliteError,
  EngineServices
> =>
  Effect.gen(function* () {
    const { front } = yield* readOpenSession(
      request.session,
      'o sorteio é só numa Sessão aberta',
    )
    yield* attendingOwner(front, 'sortear um filme de')
    const current = currentVersion(front)
    const screen = shownFilms(current)
    const drawn = new Set(request.after)
    const pool = leaving(front, screen)
      .keep.map((film, index) => ({ film, weight: 1 / (index + 1) }))
      .filter(({ film }) => !drawn.has(film))
    if (pool.length === 0) return null
    const version = String(yamlToJson(current.get('version') ?? null))
    const seed = [request.session, version, ...[...drawn].sort()].join('\u0000')
    const { film } = pick(pool, uniform(seed))
    const shown = screen.find((f) => f.id === film)
    const [drawnFilm] = yield* inReaderNames(
      [{ film, title: shown?.title ?? film, left: pool.length - 1 }],
      (draw) => draw.film,
    )
    return drawnFilm!
  })
