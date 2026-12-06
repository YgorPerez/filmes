// Satisfação [satisfaction] in the default Regra (#176, map #169), which
// replaced the Crédito. After Stratigi et al. (see #170): each Presente's
// satisfaction accumulated over the recent Sessions she shared with someone
// here today, measured as `evaluate` measures it (`sessions/satisfaction.ts`).
// Whoever is below the most satisfied of today weighs more, by the
// difference; the most satisfied loses nothing. The highest minus the lowest
// is the group's Discordância [disagreement].
//
// Her window: the `window` most recent Sessions with Feedback and a chosen
// film, with two or more Presentes, where she reacted and at least one of
// today's other Presentes was there. A Presente with no reaction there has no
// satisfaction and is behind nobody. Vetos cost nothing.
//
// In a Session started from a Casa (#492), the window counts only that
// Casa's Sessions; while the Casa has none with Feedback, every Session, as
// above, so a new Casa does not leave everyone without a satisfaction.

import { Effect } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import { pythonError } from '../compat/python-error.ts'
import { makeEvidence, type Evidence } from '../evidence/Evidence.ts'
import { feedbackStrength, type RatingScale } from '../evidence/ruler.ts'
import { listText, tenScaleText } from '../evidence/wording.ts'
import { sessionOrder } from '../sessions/order.ts'
import { satisfaction } from '../sessions/satisfaction.ts'
import { num, numOrNull, text, textOrNull } from '../sqlite/row.ts'
import type { Connection, Row, SqliteError } from '../sqlite/Sqlite.ts'
import { kindOf } from '../sqlite/vocabulary.ts'
import { displayTitleSql } from '../catalog/title.ts'

export interface PersonSatisfaction {
  readonly satisfaction: number
  /** How many Sessions of her window she reacted in. */
  readonly sessions: number
  /** Her lowest reaction in the window (the most recent of a tie), and its
   * Session: the Fato the satisfaction line cites. */
  readonly lowest: { readonly session: Row; readonly reaction: Row }
}

export interface GroupSatisfaction {
  /** The Presentes with a satisfaction, in the Presentes' order. */
  readonly people: ReadonlyMap<string, PersonSatisfaction>
  /** The highest satisfaction; null with fewer than two. */
  readonly highest: number | null
  /** The highest minus the lowest; null with fewer than two. */
  readonly disagreement: number | null
  /** How far each one below the highest is from it. */
  readonly behind: ReadonlyMap<string, number>
}

/** The Sessions with Feedback and a chosen film, the most recent first,
 * with who was there and each one's reaction. */
interface History {
  readonly sessions: ReadonlyArray<Row>
  /** Session → its Presentes. */
  readonly attendeesOf: ReadonlyMap<string, ReadonlySet<string>>
  /** Session → Pessoa → her reaction. */
  readonly reactionsOf: ReadonlyMap<string, ReadonlyMap<string, Row>>
  /** Session → the slug of the Casa it started from. */
  readonly householdOf: ReadonlyMap<string, string>
}

const readHistory = (db: Connection): Effect.Effect<History, SqliteError> =>
  Effect.gen(function* () {
    const sessions = [
      ...(yield* db.all(
        `SELECT s.id, s.data, s.escolhido, ${displayTitleSql('f')} AS titulo FROM sessoes s LEFT JOIN filmes f ON f.id = s.escolhido
         WHERE s.feedback_em IS NOT NULL AND s.escolhido IS NOT NULL ORDER BY s.id`,
      )),
    ]
      .map((row) => ({
        row,
        key: sessionOrder({ id: text(row, 'id'), date: text(row, 'data') }),
      }))
      // The most recent first; ties keep their order.
      .sort((a, b) => compareTuple([...b.key], [...a.key]))
      .map(({ row }) => row)
    const attendeesOf = new Map<string, Set<string>>()
    for (const row of yield* db.all(
      'SELECT sessao, pessoa FROM sessao_presentes ORDER BY sessao, pessoa',
    )) {
      const session = text(row, 'sessao')
      attendeesOf.set(
        session,
        new Set([...(attendeesOf.get(session) ?? []), text(row, 'pessoa')]),
      )
    }
    const reactionsOf = new Map<string, Map<string, Row>>()
    for (const row of yield* db.all(
      'SELECT * FROM reacoes ORDER BY sessao, pessoa, fato_id',
    )) {
      const session = text(row, 'sessao')
      const reactions = reactionsOf.get(session) ?? new Map<string, Row>()
      reactions.set(text(row, 'pessoa'), row)
      reactionsOf.set(session, reactions)
    }
    const householdOf = new Map(
      (yield* db.all('SELECT sessao, casa FROM sessao_casa')).map(
        (row) => [text(row, 'sessao'), text(row, 'casa')] as const,
      ),
    )
    return { sessions, attendeesOf, reactionsOf, householdOf }
  })

/** Only the Sessions of Casa `household`; null when it has none. */
const ofHousehold = (history: History, household: string): History | null => {
  const sessions = history.sessions.filter(
    (s) => history.householdOf.get(text(s, 'id')) === household,
  )
  return sessions.length === 0 ? null : { ...history, sessions }
}

/** The Casa a Session started from (#489), or null. */
export const householdOfSession = (
  db: Connection,
  session: string,
): Effect.Effect<string | null, SqliteError> =>
  Effect.map(
    db.all('SELECT casa FROM sessao_casa WHERE sessao = ?', session),
    (rows) => (rows[0] === undefined ? null : text(rows[0], 'casa')),
  )

/** The Pessoa's window: her most recent reactions in Sessions she shared
 * with another of today's Presentes. */
const windowOf = (
  history: History,
  person: string,
  attendees: ReadonlyArray<string>,
  window: number,
): Array<PersonSatisfaction['lowest']> => {
  const othersToday = new Set(attendees.filter((p) => p !== person))
  const shared: Array<PersonSatisfaction['lowest']> = []
  for (const session of history.sessions) {
    const id = text(session, 'id')
    const there = history.attendeesOf.get(id) ?? new Set<string>()
    const reaction = history.reactionsOf.get(id)?.get(person)
    if (
      reaction === undefined ||
      there.size < 2 ||
      ![...there].some((p) => p !== person && othersToday.has(p))
    )
      continue
    shared.push({ session, reaction })
    if (shared.length === window) break
  }
  return shared
}

/** How a satisfaction reads the Sessions of a Casa: `household`, the
 * Casa's slug (none, every Session); `strict`, no fallback to every
 * Session while the Casa has none (the Casa's page). */
export interface SatisfactionScope {
  readonly household?: string | null
  readonly strict?: boolean
}

/** The satisfaction of the Presentes over `history`. */
const measure = (
  db: Connection,
  history: History,
  attendees: ReadonlyArray<string>,
  window: number,
): Effect.Effect<GroupSatisfaction, SqliteError> =>
  Effect.gen(function* () {
    const people = new Map<string, PersonSatisfaction>()
    for (const person of attendees) {
      const shared = windowOf(history, person, attendees, window)
      if (shared.length === 0) continue
      const measured = yield* satisfaction(
        db,
        shared.map(({ session }) => text(session, 'id')),
      )
      const own = measured.people[person]
      if (own === undefined) throw pythonError('KeyError', `'${person}'`)
      people.set(person, {
        satisfaction: own.satisfaction,
        sessions: shared.length,
        lowest: shared.reduce((low, s) =>
          num(s.reaction, 'valor') < num(low.reaction, 'valor') ? s : low,
        ),
      })
    }
    const values = [...people.values()].map((p) => p.satisfaction)
    const highest = values.length > 1 ? Math.max(...values) : null
    return {
      people,
      highest,
      disagreement: highest === null ? null : highest - Math.min(...values),
      behind: new Map(
        highest === null
          ? []
          : [...people]
              .filter(([, p]) => p.satisfaction < highest)
              .map(([person, p]) => [person, highest - p.satisfaction]),
      ),
    }
  })

/** The satisfaction of today's Presentes (slugs, in the request's order). */
export const groupSatisfaction = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  window: number,
  scope: SatisfactionScope = {},
): Effect.Effect<GroupSatisfaction, SqliteError> =>
  Effect.flatMap(readHistory(db), (all) => {
    const scoped = scope.household ? ofHousehold(all, scope.household) : all
    const history = scoped ?? (scope.strict ? { ...all, sessions: [] } : all)
    return measure(db, history, attendees, window)
  })

interface SatisfactionAfter {
  /** The Session's row: `id`, `data`. */
  readonly session: Row
  readonly group: GroupSatisfaction
}

/** The satisfaction of the Presentes right after each of `sessions` that
 * has Feedback and a chosen film, as the Regra would have weighed it then:
 * the history up to that Session. The oldest first. With `household`,
 * the history is only that Casa's Sessions, as a Session of the Casa reads
 * it (#492): each of them is one, so the Casa always has one there. */
export const satisfactionHistory = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  window: number,
  sessions: ReadonlySet<string>,
  household: string | null = null,
): Effect.Effect<ReadonlyArray<SatisfactionAfter>, SqliteError> =>
  Effect.gen(function* () {
    const all = yield* readHistory(db)
    const history =
      household === null
        ? all
        : (ofHousehold(all, household) ?? { ...all, sessions: [] })
    const after: SatisfactionAfter[] = []
    for (const [index, session] of history.sessions.entries()) {
      if (!sessions.has(text(session, 'id'))) continue
      const until = { ...history, sessions: history.sessions.slice(index) }
      after.push({
        session,
        group: yield* measure(db, until, attendees, window),
      })
    }
    return after.toReversed()
  })

/** How a Relato cites the film: "gostou de F", "achou F neutro". */
const REPORTED: Readonly<Record<string, (film: string) => string>> = {
  gostou: (film) => `gostou de ${film}`,
  neutro: (film) => `achou ${film} neutro`,
  'não gostou': (film) => `não gostou de ${film}`,
}

const percent = (value: number): string => `${Math.round(value * 100)}%`

/** Who has the highest satisfaction, in the Presentes' order: "Iara",
 * "Iara e Rosa", "você" (the `viewer`); null when nobody holds it. */
const highestNames = (
  group: GroupSatisfaction,
  nameOf: (person: string) => string,
  viewer: string | null,
): string | null => {
  const names = [...group.people]
    .filter(([, p]) => p.satisfaction === group.highest)
    .map(([person]) => (person === viewer ? 'você' : nameOf(person)))
  return names.length === 0 ? null : listText(names)
}

/** The line of who is behind the most satisfied, citing her lowest
 * reaction in the window and naming the highest: "Teo: 22% nas últimas
 * Sessões (deu 3 de 10 a Quermesse); Iara, 100%" (#346). It opens with her
 * name: it is a line of the film, with no name before it on the Cartaz.
 * `nameOf` says each Pessoa's name ("Você" for the `viewer`, the Dono who
 * looks on Contar, who is "você" after the semicolon). With nobody at the
 * highest, the line ends at the reaction.
 * It adds nothing to the utility (base 0): the satisfaction acts on the
 * Regra, not on the Evidence. A cited Nota is read on her scale (#172), and
 * written on 1–10 (#272). */
export const satisfactionLine = (
  person: string,
  nameOf: (person: string) => string,
  group: GroupSatisfaction,
  scale: RatingScale,
  filmId: string,
  today: string,
  viewer: string | null = null,
): Evidence => {
  const own = group.people.get(person)
  if (own === undefined || group.highest === null)
    throw pythonError('KeyError', `'${person}'`)
  const { session, reaction } = own.lowest
  const film = textOrNull(session, 'titulo') || text(session, 'escolhido')
  const kind = kindOf(text(reaction, 'tipo')) as 'rating' | 'report'
  const rating = numOrNull(reaction, 'nota')
  const reported = REPORTED[String(reaction['reacao'])]
  if (kind === 'report' && reported === undefined)
    throw pythonError('KeyError', `'${String(reaction['reacao'])}'`)
  const reacted =
    kind === 'rating'
      ? `deu ${tenScaleText(rating ?? Number.NaN)} a ${film}`
      : (reported?.(film) ?? '')
  const highest = highestNames(group, nameOf, viewer)
  return makeEvidence({
    person,
    filmId,
    text:
      `${nameOf(person)}: ${percent(own.satisfaction)} nas últimas Sessões (${reacted})` +
      (highest === null ? '' : `; ${highest}, ${percent(group.highest)}`),
    source: text(reaction, 'fonte'),
    date: text(reaction, 'data'),
    strength: feedbackStrength(
      kind,
      scale,
      rating ?? 0,
      text(reaction, 'data'),
      today,
    ),
    kind,
    factId: text(reaction, 'fato_id'),
    base: 0.0,
  })
}
