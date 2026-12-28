import { animeOf } from '../catalog/title-kind.ts'
import { Effect } from 'effect'
import { text, num, numOrNull, textOrNull, kindOf } from '../sqlite/row.ts'
import type { Connection, SqliteError, Row } from '../sqlite/Sqlite.ts'
import { compareTuple, pythonError } from '../compat/text.ts'
import {
  makeEvidence,
  type Evidence,
  feedbackStrength,
  type RatingScale,
  type Kind,
  type Strength,
} from '../evidence/ruler.ts'
import { tenScaleText } from '../evidence/wording.ts'
import { sessionOrder } from '../sessions/directory.ts'
import { satisfaction } from '../sessions/shortfall.ts'
import {
  type SecondTitle,
  displayTitleSql,
  filmTitles,
  genreInPortuguese,
} from '../catalog/title.ts'
import { PY_WHITESPACE_CLASS } from '../compat/utf8.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { cardWithPoster } from '../catalog/same-work.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import type { Candidate } from './candidates.ts'
import type { TagRemoval } from './constraints.ts'
import {
  readLine,
  readLink,
  sameReason,
  type FilmReason,
  type ReasonLink,
} from './reason.ts'

// At most `[director_cap] max_films` films by the same director in a Session's list (#1115, map #1070). A film
// whose director is already there that many times waits below the list, and the next film takes its place; a film
// with several directors counts for each. The films already placed (the Mantidos, an Indicação, the Aposta) count
// and never leave by it. It only reorders: a list that cannot fill within the cap fills anyway.

/** Given the films already on the list, whether the next film may join it
 * without passing the cap; each film it admits counts from then on. */
export type DirectorCap = (
  present: ReadonlyArray<string>,
) => Effect.Effect<
  (filmId: string) => Effect.Effect<boolean, SqliteError>,
  SqliteError
>

/** The cap for one Recomendação, with each film's directors read once. */
export const makeDirectorCap = (db: Connection, max: number): DirectorCap => {
  const known = new Map<string, ReadonlyArray<string>>()
  const directorsOf = (filmId: string) =>
    Effect.gen(function* () {
      const cached = known.get(filmId)
      if (cached !== undefined) return cached
      const directors = (yield* db.all(
        "SELECT DISTINCT entidade_id FROM arestas WHERE filme_id = ? AND predicado = 'diretor'",
        filmId,
      )).map((row) => text(row, 'entidade_id'))
      known.set(filmId, directors)
      return directors
    })
  return (present) =>
    Effect.gen(function* () {
      const counts = new Map<string, number>()
      const count = (directors: ReadonlyArray<string>) => {
        for (const d of directors) counts.set(d, (counts.get(d) ?? 0) + 1)
      }
      for (const filmId of present) count(yield* directorsOf(filmId))
      return (filmId) =>
        Effect.gen(function* () {
          const directors = yield* directorsOf(filmId)
          if (directors.some((d) => (counts.get(d) ?? 0) >= max)) return false
          count(directors)
          return true
        })
    })
}

// Satisfação [satisfaction] in the default Regra (#176, map #169), which replaced the Crédito. After Stratigi et
// al. (see #170): each Presente's satisfaction accumulated over the recent Sessions she shared with someone here
// today, measured as `evaluate` measures it (`sessions/satisfaction.ts`). Whoever is below the most satisfied of
// today weighs more, by the difference; the most satisfied loses nothing. The highest minus the lowest is the
// group's Discordância [disagreement].
//
// Her window: the `window` most recent Sessions with Feedback and a chosen film, with two or more Presentes, where
// she reacted and at least one of today's other Presentes was there. A Presente with no reaction there has no
// satisfaction and is behind nobody. Vetos cost nothing.
//
// In a Session started from a Casa (#492), the window counts only that Casa's Sessions; while the Casa has none
// with Feedback, every Session, as above, so a new Casa does not leave everyone without a satisfaction.

interface PersonSatisfaction {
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
interface SatisfactionScope {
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
 * the history up to that Session. The oldest first. With `household`, the
 * history is that Casa's Sessions only (#626), as a Session of the Casa
 * reads it right after one of them (#492). */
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

/** The line of who is behind the most satisfied, citing her lowest
 * reaction in the window, in plain words (#1358): "Nas últimas noites,
 * Teo gostou menos (deu 3 de 10 a Quermesse). A escolha puxa para o lado
 * de Teo." The `viewer`, the Dono who looks on Contar, is "você" ("para o
 * seu lado"); `nameOf` says the others' names. Before #1358 it said the
 * percentages: "Teo: 22% nas últimas Sessões (...); Iara, 100%" (#346).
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
  const you = person === viewer
  const who = you ? 'você' : nameOf(person)
  return makeEvidence({
    person,
    filmId,
    text: `Nas últimas noites, ${who} gostou menos (${reacted}). A escolha puxa para ${you ? 'o seu lado' : `o lado de ${who}`}.`,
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

// The card header of each recommended film: the IMDb link, the genres, the poster, the titles and the synopsis
// (`recomendacao/cabecalho.py`).
//
// Presentation fields, outside the Evidence: not a Motivo, no strength, and the verifier does not look at them.
// Poster, title and synopsis come from one TMDB lookup in pt-BR, only for the films returned; without a key or on a
// failure they are null and the source warns once. The title follows the display rule of `catalog/title.ts` (#470).

export interface FilmHeader extends SecondTitle {
  /** Only on an anime (#3188). */
  readonly anime?: true
  readonly imdbUrl: string
  /** The IMDb genres in Portuguese, in the IMDb's order. */
  readonly genres: ReadonlyArray<string>
  readonly poster: string | null
  /** The Brazilian title, else TMDB's pt-BR one, else the original. */
  readonly title: string
  /** The original title when it differs from `title`. */
  readonly originalTitle: string | null
  /** The first sentence of the TMDB overview. */
  readonly synopsis: string | null
  readonly imdbRating: number | null
  readonly imdbVotes: number
}

/** Abbreviations that end in a period without ending the sentence ("o Dr.
 * Lemos"). */
const ABBREVIATIONS = new Set([
  'sr',
  'sra',
  'srta',
  'dr',
  'dra',
  'prof',
  'profa',
  'st',
  'sto',
  'sta',
  'jr',
  'mr',
  'mrs',
  'ms',
])

/** The initials of a name before their last period ("J. Robert", "J.R.R.
 * Tolkien"): no sentence ends there. */
const INITIALS = /^["'“‘«(]*(?:\p{Lu}\.)*\p{Lu}$/u

const SPACE = PY_WHITESPACE_CLASS

const SENTENCE_END = new RegExp(`[.!?…]+["'”»)]*(?=${SPACE}|$)`, 'gu')

/** The last whitespace-separated word, as Python's `rsplit(None, 1)[-1]`;
 * `undefined` when there is none. */
const lastWord = (before: string): string | undefined => {
  const words = before.split(new RegExp(`${SPACE}+`, 'u')).filter(Boolean)
  return words.at(-1)
}

/** The text up to the end of its first sentence; the whole text when no
 * sentence ends; `null` for no text. */
export const firstSentence = (overview: string | null): string | null => {
  if (!overview) return null
  for (const end of overview.matchAll(SENTENCE_END)) {
    const word = lastWord(overview.slice(0, end.index))
    if (
      end[0] === '.' &&
      word !== undefined &&
      (ABBREVIATIONS.has(word.toLowerCase()) || INITIALS.test(word))
    )
      continue
    return overview.slice(0, end.index + end[0].length)
  }
  return overview
}

export const headerGenres = (db: Connection, ids: readonly string[]) =>
  Effect.map(
    db.all(
      'SELECT filme_id, genero FROM generos_imdb WHERE filme_id IN (SELECT value FROM json_each(?)) ORDER BY filme_id, ordem',
      JSON.stringify(ids),
    ),
    (rows) => Map.groupBy(rows, (row) => text(row, 'filme_id')),
  )

export const filmHeader = (
  db: Connection,
  film: Candidate,
  loaded?: Effect.Success<ReturnType<typeof headerGenres>>,
): Effect.Effect<FilmHeader, EngineError | SqliteError, Tmdb | Run> =>
  Effect.gen(function* () {
    const genres = loaded
      ? (loaded.get(film.id) ?? [])
      : yield* db.all(
          'SELECT genero FROM generos_imdb WHERE filme_id = ? ORDER BY ordem',
          film.id,
        )
    const card = yield* cardWithPoster(db, film.id)
    return {
      ...animeOf(film),
      imdbUrl: `https://www.imdb.com/title/${film.id}/`,
      genres: genres.map((row) => genreInPortuguese(text(row, 'genero'))),
      poster: card.poster,
      ...filmTitles(film, yield* db.titleNames, card.titlePt),
      synopsis: firstSentence(card.overview),
      imdbRating: film.imdbRating,
      imdbVotes: film.votes,
    }
  })

// What the tag Restrições removed (#537): the films a tag Restrição or a Veto by tag group took out, among those
// that would otherwise reach the first `[constraints] on_demand_reach` places, each with the tag that took it. The
// version stores them, so the Cartaz can bring one back.

/** A film a tag Restrição removed from the top. */
export interface RemovedFilm extends TagRemoval {
  readonly filmId: string
}

/** The removed films that would reach the first `reach` places: `ordered`
 * (the films that passed) and `removed` (the same order over the films
 * taken out) merged by `compare`. */
export const removedInReach = <A extends { readonly id: string }>(
  ordered: ReadonlyArray<A>,
  removed: ReadonlyArray<A>,
  reach: number,
  by: ReadonlyMap<string, TagRemoval>,
  compare: (a: A, b: A) => number,
): ReadonlyArray<RemovedFilm> => {
  const out = new Set(removed)
  return [...ordered, ...removed]
    .toSorted(compare)
    .slice(0, reach)
    .filter((item) => out.has(item))
    .flatMap((item) => {
      const removal = by.get(item.id)
      return removal === undefined ? [] : [{ filmId: item.id, ...removal }]
    })
}

// The words of a Motivo's title (#1088, #1220, #1348): whether a line lets it say she "gosta de" what the Motivo is
// about, and the link alone when no line does. The Cartaz's sections and the Dica say it the same.

/** What a title reads of a line. */
interface TitleLine {
  readonly text: string
  readonly kind: Kind
  readonly strength: Strength | 'guess'
  readonly against: boolean
}

/** A Wikidata label in a title, lower-cased as the rest (#1088): "Filme
 * carcerário" is "filme carcerário"; "LGBT" stays. */
export const lowerLabel = (label: string): string =>
  /^\p{Lu}\p{Ll}/u.test(label)
    ? label.charAt(0).toLocaleLowerCase('pt-BR') + label.slice(1)
    : label

/** "Corra! (2017)" is "Corra!". */
export const withoutYear = (film: string): string =>
  film.replace(/ \(\d{4}\)$/u, '')

/** An entity Motivo's link as its title says it, when no one it shows
 * likes it through a Declarado or a link capped at strong (#1088): the
 * link alone, the one every line under it shows (#1220). */
export const NEUTRAL: Partial<Record<ReasonLink, (name: string) => string>> = {
  director: (name) => `Dirigido por ${name}`,
  series: (name) => `Da série ${name}`,
  tmdbCollection: (name) => `Da coleção ${name}`,
  creator: (name) => `Criada por ${name}`,
  writer: (name) => `Escrito por ${name}`,
  cast: (name) => `Com ${name}`,
  cinematography: (name) => `Com fotografia de ${name}`,
  producer: (name) => `Produzido por ${name}`,
  genre: (name) => `Do gênero ${lowerLabel(name)}`,
}

/** The links whose line may say she "gosta de" the entity (Teto do elo). */
const LIKED_LINKS: ReadonlySet<ReasonLink> = new Set<ReasonLink>([
  'stated',
  'director',
  'series',
  'tmdbCollection',
  'creator',
])

/** The link an entity section's lines show: the one link they all show
 * (`only`, null when they differ or none reads as one) and, for a cast
 * link, the film every line starts from. */
export interface EntityLink {
  readonly only: ReasonLink | null
  readonly seed?: string
}

export const runLink = (lines: ReadonlyArray<TitleLine>): EntityLink => {
  const links = lines.map((line) => readLink(line.text))
  const kinds = new Set(links.map((l) => l?.link ?? null))
  const [only] = kinds
  if (kinds.size !== 1 || only === undefined) return { only: null }
  const seeds = new Set(links.map((l) => l?.seed))
  const [seed] = seeds
  return only === 'cast' && seeds.size === 1 && seed !== undefined
    ? { only, seed }
    : { only }
}

/** A seed Nota's value on 1 to 10: "deu 9 de 10 a", or "deu 4,5 a" of a
 * Session from before #272, on 0,5 to 5. */
const SEED_RATING = /^deu ([\d,]+)( de 10)? a /u

/** The line says she liked what the Motivo is about (#272): a seed Nota
 * the ruler read as moderate or strong, or of 8 or more of 10 (a link's
 * cap may hold its Força down), or any other line for it (her "ama", the
 * "como 3 filmes a que deu nota alta", her Declarado about it). */
export const likedLine = (line: TitleLine): boolean => {
  if (line.against || line.kind === 'guess') return false
  const seed = SEED_RATING.exec(line.text)
  if (seed === null) return true
  const value = Number((seed[1] ?? '').replace(',', '.'))
  const onTen = seed[2] === undefined ? value * 2 : value
  return line.strength !== 'weak' || onTen >= 8
}

/** Whether a Presente's shown lines through an entity Motivo let its
 * title say she "gosta de" it (#1220): one she liked, through a Declarado,
 * a strong link or a line that names none. */
export const likesThrough = (lines: ReadonlyArray<TitleLine>): boolean =>
  lines.some((line) => {
    const link = readLink(line.text)?.link
    return likedLine(line) && (link === undefined || LIKED_LINKS.has(link))
  })

/** The Motivo's title said for her alone, through her strongest line for
 * it that is for the film (the Dica, #1348): "Porque você gosta de X" only
 * when that line lets it, else the link alone ("Dirigido por X",
 * "Parecidos com X"). */
export const soloReasonTitle = (
  reason: FilmReason,
  lines: ReadonlyArray<TitleLine>,
): string | null => {
  if (reason.kind === 'taste') return 'Gente de gosto parecido com o seu gostou'
  const name = reason.name
  if (name === undefined) return null
  const line = lines.find((l) => {
    if (l.against || l.kind === 'guess') return false
    const read = readLine(l.text)
    return read !== null && sameReason(read, reason)
  })
  if (reason.kind === 'film')
    return line !== undefined && likedLine(line)
      ? `Porque você gostou de ${name}`
      : `Parecidos com ${name}`
  if (line !== undefined && likesThrough([line]))
    return `Porque você gosta de ${runLink([line]).only === 'genre' ? lowerLabel(name) : name}`
  const { only, seed } = runLink(line === undefined ? [] : [line])
  const neutral = only === null ? undefined : NEUTRAL[only]
  if (neutral === undefined) return `Ligados a ${name}`
  return seed === undefined
    ? neutral(name)
    : `${neutral(name)}, de ${withoutYear(seed)}`
}
