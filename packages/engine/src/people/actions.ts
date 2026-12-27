import { existsSync } from 'node:fs'
import { Effect } from 'effect'
import {
  authorOf,
  DataStore,
  ENGINE_AUTHOR,
  type Author,
} from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  pyIsoDate,
  pyJoinWords,
  pyReprStr,
  casefold,
  pyStrip,
} from '../compat/text.ts'
import { readRating, yamlToJson, checkPeopleQuota } from '../data/yaml.ts'
import { statedStrength, type Kind, type Strength } from '../evidence/ruler.ts'
import {
  personPredictionError,
  type PersonPredictionError,
} from '../recommendation/similarity.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import {
  Owner,
  requestToday,
  Run,
  AccountAccess,
  accountBehind,
  ownSignIn,
} from '../runtime/Run.ts'
import {
  missingDatabase,
  releasesIn,
  Sqlite,
  type Connection,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import {
  onlyGenre,
  questionId,
  ratingKindFromDb,
  reactionFromDb,
  seenElsewhereOf,
  seenId,
  statedRating,
  statementId,
  syncPerson,
  targetLabel,
  vetoId,
  type StatementTable,
  ownRatingCount,
} from './facts.ts'
import {
  favoritesOf,
  type FavoriteJson,
  keepCreated,
  checkBirthYear,
  createPerson,
  readPersonBySlug,
  resolvePerson,
  savePerson,
  type NewPerson,
  readPeople,
  FILMES_SOURCE,
  WATCHLIST_SERVICES,
  watchlistId,
  type WatchlistEntry,
} from './people.ts'
import { seenCounts, type SeenCounts } from '../social/history.ts'
import { personTasteAnalysis, type TasteAnalysis } from './taste-analysis.ts'
import { watchParts, type WatchFields } from './watch.ts'
import {
  addItem,
  childAgeOn,
  items,
  type OpenQuestion,
  type Person,
  type Seen,
  type Statement,
  type StatementReaction,
  type Veto,
  SETUP_STEPS,
  type SetupStep,
} from './Person.ts'
import {
  type SecondTitle,
  namesOf,
  withNames,
  titleColumnsSql,
  titlesOfRow,
  imdbGenresOf,
} from '../catalog/title.ts'
import { entitiesOf } from '../catalog/tmdb-choices.ts'
import { sagaLabel } from '../catalog/list-filters.ts'
import type { FilmRef } from '../catalog/search.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { loadLetterboxd } from '../imports/letterboxd.ts'
import { reloadPersonImdb } from '../imports/ratings.ts'
import { reloadPersonSimkl } from '../imports/backups.ts'
import { reloadPersonTrakt, requireImportTables } from '../imports/trakt.ts'

// The `pessoa` actions (`filmes/comandos/pessoa.py`): create a Pessoa, show what is known of her, and record a
// Declarado, a Relato or a Já visto. A write goes through `DataStore`: her file, the sync of her rows in the
// database and one commit to filmes-dados, under the write lock, so two requests on the same Pessoa never lose each
// other's change (#76 §6.3). She is read again inside the lock. Without a database the file is written alone, as in
// Python. The commit is by `author`, the logged-in Pessoa who asked (the edge passes her); without one, by
// `ENGINE_AUTHOR`.
//
// The results are the Python JSON in English names (ADR 0002; `pessoa ver` → `person view`); messages are Python's,
// word for word.

/** What a `pessoa` action needs. */
export type PersonServices = Environment | Sqlite | Run | DataStore

/** How a `pessoa` write can fail. */
export type PersonWriteError = EngineError | SqliteError | GitError

/** Who asked for a write: the commit's author. */
export interface WrittenBy {
  /** The logged-in Pessoa; `ENGINE_AUTHOR` when none (the command line). */
  readonly author?: Author
}

// --- results -----------------------------------------------------------------

export interface PersonSummary {
  readonly person: string
  readonly name: string
  readonly aliases: readonly string[]
  readonly owner: boolean
}

export interface VetoJson extends SecondTitle {
  readonly text: string
  readonly target: string
  readonly label: string
  readonly date: string
  /** The day of the last edit (#330), absent when never edited. */
  readonly edited?: string
  readonly factId: string
}

export interface OpenQuestionJson {
  readonly text: string
  readonly subject: string | null
  readonly label: string | null
  readonly date: string
  readonly skips: number
  readonly factId: string
}

/** A Declarado or a Relato. */
export interface StatementJson extends SecondTitle {
  readonly text: string
  readonly source: string
  readonly date: string
  readonly specific: boolean
  readonly reaction: StatementReaction | null
  readonly target: string | null
  readonly label: string | null
  readonly kind: 'stated' | 'report'
  readonly strength: Strength
  /** The Nota it stands for: 5 for "ama" a film, 1 for "odeia". */
  readonly rating: number | null
  /** The day of the last edit (#330), absent when never edited. */
  readonly edited?: string
  readonly factId: string
}

export interface SeenJson extends SecondTitle {
  readonly film: string
  readonly title: string
  readonly rating: number | null
  readonly date: string
  readonly source: string
  /** The day she watched it (#1742), absent when she does not remember. */
  readonly watched?: string
  /** "Já tinha visto antes" (#1742). */
  readonly rewatch?: true
  /** "Só eu" (#1742). */
  readonly private?: true
  readonly spoiler?: true
  /** "O que achou" (#1742). */
  readonly text?: string
  /** The day of the last edit (#330), absent when never edited. */
  readonly edited?: string
  readonly factId: string
}

/** A Nota in force (view `notas_vigentes`). */
export interface RatingJson extends SecondTitle {
  readonly filmId: string
  /** The display title (`catalog/title.ts`); null out of the Catálogo. */
  readonly title: string | null
  /** The original title when it differs from `title`. */
  readonly originalTitle: string | null
  readonly rating: number
  readonly date: string
  readonly source: string
  readonly kind: Kind | null
  readonly factId: string
}

export interface PersonView extends PersonSummary {
  readonly vetoes: readonly VetoJson[]
  /** From her file, then the imported ones and the Feedback comments. */
  readonly stated: readonly StatementJson[]
  readonly reports: readonly StatementJson[]
  /** The Já vistos written in her file: not all she saw, which `watched`
   * counts. */
  readonly seen: readonly SeenJson[]
  /** What she saw, as every screen counts it (#2959); null without a
   * database. */
  readonly watched: SeenCounts | null
  readonly openQuestions: readonly OpenQuestionJson[]
  readonly imports: readonly unknown[]
  /** Her Favoritos (#660), in her order; none without a database. */
  readonly favorites: readonly FavoriteJson[]
  /** A child's birth year (#1116), for who has Acesso to her; absent on
   * everyone else. */
  readonly birthYear?: number
  /** Her age today as the `child` Restrição reads it (`childAgeOn`); null
   * from 18 on. */
  readonly childAge?: number | null
  /** Null without a database, with the `warning`. */
  readonly ratings: readonly RatingJson[] | null
  /** Only when requested and enough films have a leave-one-out prediction. */
  readonly predictionError?: PersonPredictionError
  /** Only when requested and her own Escala has enough Notas (#404). */
  readonly tasteAnalysis?: TasteAnalysis
  readonly warning?: string
}

/** `edited` when the item has one. */
const editedOf = (item: { readonly edited?: string }) =>
  item.edited === undefined ? {} : { edited: item.edited }

const summary = (person: Person): PersonSummary => ({
  person: person.slug,
  name: person.name,
  aliases: person.aliases,
  owner: person.owner,
})

export const vetoJson = (slug: string, veto: Veto): VetoJson => ({
  text: veto.text,
  target: veto.target,
  label: veto.label,
  date: veto.date,
  ...editedOf(veto),
  factId: vetoId(slug, veto),
})

export const openQuestionJson = (
  slug: string,
  question: OpenQuestion,
): OpenQuestionJson => ({
  text: question.text,
  subject: question.subject,
  label: question.label,
  date: question.date,
  skips: question.skips,
  factId: questionId(slug, question),
})

export const statementJson = (
  table: StatementTable,
  slug: string,
  statement: Statement,
  today: string,
): StatementJson => {
  const kind = table === 'declarados' ? 'stated' : 'report'
  return {
    text: statement.text,
    source: statement.source,
    date: statement.date,
    specific: statement.specific,
    reaction: statement.reaction,
    target: statement.target,
    label: statement.label,
    kind,
    strength: statedStrength(kind, statement.specific, statement.date, today),
    rating: statedRating(statement),
    ...editedOf(statement),
    factId: statementId(table, slug, statement),
  }
}

export const seenJson = (slug: string, seen: Seen): SeenJson => ({
  film: seen.target,
  title: seen.label,
  rating: seen.rating,
  date: seen.date,
  source: seen.source,
  ...(seen.watched === undefined ? {} : { watched: seen.watched }),
  ...(seen.rewatch === true ? { rewatch: true as const } : {}),
  ...(seen.private === true ? { private: true as const } : {}),
  ...(seen.spoiler === true ? { spoiler: true as const } : {}),
  ...(seen.text === undefined ? {} : { text: seen.text }),
  ...editedOf(seen),
  factId: seenId(slug, seen),
})

// --- the write step ----------------------------------------------------------

/** Runs a Pessoa write through `DataStore`: one commit with `message`,
 * the database's write connection, or null when there is no database
 * file. */
export const writePerson = <A, E, R>(
  by: WrittenBy,
  message: string,
  use: (db: Connection | null) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | PersonWriteError, R | DataStore> =>
  Effect.flatMap(DataStore, (writer) =>
    writer.transactionFiles(
      { author: by.author ?? ENGINE_AUTHOR, message },
      use,
    ),
  )

/** The database for a Catalog lookup; without one, `missing_database`. */
export const required = (
  db: Connection | null,
): Effect.Effect<Connection, EngineError, Environment> =>
  db !== null
    ? Effect.succeed(db)
    : Effect.flatMap(
        Effect.flatMap(Environment, (env) => env.path('database')),
        (path) => Effect.fail(missingDatabase(path)),
      )

/** Saves the Pessoa's file and syncs her rows (`_salvar`). */
export const savePersonAndSync = (
  db: Connection | null,
  person: Person,
): Effect.Effect<void, EngineError, Environment | DataStore> =>
  Effect.andThen(savePerson(person), () =>
    db === null ? Effect.void : syncPerson(db, person),
  )

// --- arguments ---------------------------------------------------------------

export const invalidUsage = (message: string) =>
  engineError('invalid_usage', message)

/** The text as said, one space between words; never empty. */
export const textOf = (text: string) => {
  const words = pyJoinWords(text)
  return words === ''
    ? Effect.fail(invalidUsage('o texto não pode ser vazio'))
    : Effect.succeed(words)
}

/** Where it came from: never empty, never with the body's separator. */
export const sourceOf = (source: string) => {
  const words = pyJoinWords(source)
  return words === '' || words.includes(' · ')
    ? Effect.fail(invalidUsage("a fonte não pode ser vazia nem ter ' · '"))
    : Effect.succeed(words)
}

/** The date given (anything `date.fromisoformat` takes), or today. */
export const dateOf = (date: string | undefined) =>
  Effect.gen(function* () {
    if (date === undefined) return (yield* Run).today
    const iso = pyIsoDate(date)
    if (iso === null)
      return yield* invalidUsage(
        `data inválida: ${pyReprStr(date)} (use AAAA-MM-DD)`,
      )
    return iso
  })

// --- actions -----------------------------------------------------------------

export interface NewPersonInput extends WrittenBy, NewPerson {}

/** The new Pessoa's birth year, when given, as `childBirthYearSet` takes
 * it (#1222). */
const newBirthYear = ({ birthYear, name, owner }: NewPerson) =>
  birthYear === undefined
    ? Effect.void
    : Effect.flatMap(Run, ({ today }) =>
        checkBirthYear(birthYear, { name, owner: owner ?? false }, today),
      )

/** Creates the Pessoa's file (`pessoa criar`). */
export const personCreate = (
  input: NewPersonInput,
): Effect.Effect<PersonSummary, PersonWriteError, PersonServices> =>
  Effect.andThen(
    // Past the Conta's quota, nothing is written (#527); nor with a birth
    // year that is no child's (#1222), nor in an opened profile with no
    // Conta, where no one would keep her (#3676).
    Effect.andThen(
      Effect.flatMap(accountBehind, (access) =>
        access === null ? ownSignIn : checkPeopleQuota(),
      ),
      () => newBirthYear(input),
    ),
    writePerson(
      input,
      `pessoa criar ${input.name}`,
      (db) =>
        Effect.gen(function* () {
          const person = yield* createPerson(input)
          if (db !== null) yield* syncPerson(db, person)
          return summary(person)
        }),
      // The Conta that created her keeps her (#516).
    ).pipe(Effect.tap(({ person }) => keepCreated(person))),
  )

const NO_DATABASE_WARNING =
  'banco não encontrado: as Notas aparecem depois de `reconstruir`'

/** Her Declarados that live outside her file: from a Letterboxd import or
 * a Feedback comment. */
export const importedStated = (db: Connection, slug: string, today: string) =>
  Effect.map(
    db.all(
      `SELECT fato_id, texto, fonte, data, especifico, reacao, alvo, rotulo FROM declarados
       WHERE pessoa = ? AND (fato_id LIKE 'letterboxd:%' OR sessao IS NOT NULL) ORDER BY data DESC, fato_id`,
      slug,
    ),
    (rows) =>
      rows.map((row): StatementJson => {
        const specific = Boolean(row.especifico)
        const date = String(row.data)
        return {
          text: String(row.texto),
          source: String(row.fonte),
          date,
          specific,
          reaction: reactionFromDb(row.reacao),
          target: row.alvo === null ? null : String(row.alvo),
          label: row.rotulo === null ? null : String(row.rotulo),
          kind: 'stated',
          strength: statedStrength('stated', specific, date, today),
          rating: null,
          factId: String(row.fato_id),
        }
      }),
  )

const ratingsOf = (db: Connection, slug: string) =>
  Effect.map(
    Effect.all([
      db.all(
        `SELECT n.filme_id, f.id AS no_catalogo, ${titleColumnsSql('f')}, n.nota, n.data, n.fonte, n.tipo, n.fato_id
       FROM notas_vigentes n LEFT JOIN filmes f ON f.id = n.filme_id
       WHERE n.pessoa = ? ORDER BY n.data DESC, n.filme_id`,
        slug,
      ),
      db.titleNames,
    ]),
    ([rows, names]) =>
      rows.map((row): RatingJson => ({
        filmId: String(row.filme_id),
        ...(row.no_catalogo === null
          ? { title: null, originalTitle: null }
          : titlesOfRow(row, names)),
        rating: Number(row.nota),
        date: String(row.data),
        source: String(row.fonte),
        kind: ratingKindFromDb(row.tipo),
        factId: String(row.fato_id),
      })),
  )

/** Two ids of a work (#3377), here both the entry shown, are one Veto: the newest. */
const oncePerWork = (all: readonly VetoJson[]): VetoJson[] => {
  const vetoes = new Map<string, VetoJson>()
  for (const veto of all)
    if (veto.date >= (vetoes.get(veto.target)?.date ?? ''))
      vetoes.set(veto.target, veto)
  return [...vetoes.values()]
}

/** What a line of her file names, as who asks reads it (#4187): the file keeps
 * the default names. A target that is no film keeps its label. */
export const asRead = <T extends object>(db: Connection | null, line: T) =>
  Effect.gen(function* () {
    const { film, target } = line as {
      readonly film?: string
      readonly target?: string | null
    }
    const id = film ?? target
    if (db === null || !id?.startsWith('tt')) return line
    const named = (yield* namesOf(db, [id])).get(id)
    if (named === undefined) return line
    const { title, ...second } = named
    return { ...line, ...(film ? { title } : { label: title }), ...second }
  })

/** Everything the engine knows of the Pessoa (`pessoa ver`). */
export const personView = (
  name: string,
  options: { predictionError?: boolean; tasteAnalysis?: boolean } = {},
): Effect.Effect<
  PersonView,
  EngineError | SqliteError,
  Environment | Sqlite | Run | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(name)
    const { today } = yield* Run
    const slug = person.slug
    const stated = (yield* items(person, 'stated')).map((s) =>
      statementJson('declarados', slug, s, today),
    )
    const reports = (yield* items(person, 'reports')).map((s) =>
      statementJson('relatos', slug, s, today),
    )
    const seen = (yield* items(person, 'seen')).map((s) => seenJson(slug, s))
    const view = {
      ...summary(person),
      vetoes: person.vetoes.map((v) => vetoJson(slug, v)),
      stated,
      reports,
      seen,
      openQuestions: person.openQuestions.map((q) => openQuestionJson(slug, q)),
      imports: person.imports.map(yamlToJson),
      ...(person.birthYear !== undefined && {
        birthYear: person.birthYear,
        childAge: childAgeOn(person.birthYear, today),
      }),
    }
    const env = yield* Environment
    const path = yield* env.path('database')
    if (!(yield* Effect.sync(() => existsSync(path))))
      return {
        ...view,
        watched: null,
        favorites: [],
        ratings: null,
        warning: NO_DATABASE_WARNING,
      }
    const watched = yield* seenCounts({ person: slug, viewer: slug })
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const imported = yield* importedStated(db, slug, today)
        const predictionError = options.predictionError
          ? yield* personPredictionError(db, path, slug, env.weights, today)
          : null
        const tasteAnalysis = options.tasteAnalysis
          ? yield* personTasteAnalysis(db, slug, env.weights)
          : null
        const { shown } = db.releases()
        const statements = [...stated, ...imported]
        const titles = yield* namesOf(db, [
          ...[...statements, ...reports, ...view.vetoes].flatMap((s) =>
            s.target === null ? [] : [s.target],
          ),
          ...seen.map((s) => s.film),
        ])
        const titled = <
          T extends { target: string | null; label: string | null },
        >(
          s: T,
        ): T => {
          const title = s.target === null ? undefined : titles.get(s.target)
          return title === undefined || s.target === null
            ? s
            : {
                ...s,
                target: shown(s.target),
                label: title.title,
                ...(title.secondTitle && { secondTitle: title.secondTitle }),
              }
        }
        return {
          ...view,
          watched,
          vetoes: oncePerWork(view.vetoes.map(titled)),
          stated: statements.map(titled),
          reports: reports.map(titled),
          seen: seen.map((s) => ({
            ...s,
            film: shown(s.film),
            ...(titles.get(s.film) ?? { title: s.title }),
          })),
          favorites: yield* favoritesOf(db, slug),
          ratings: yield* ratingsOf(db, slug),
          ...(predictionError !== null && { predictionError }),
          ...(tasteAnalysis !== null && { tasteAnalysis }),
        }
      }),
    )
  })

export interface StatementInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** What was said, as it was said. */
  readonly text: string
  /** A film (tt...) or a Catalog entity (Q...). */
  readonly target?: string
  /** How she feels about the target; about a film, love and hate become a
   * Nota 5 and 1. */
  readonly reaction?: StatementReaction
  /** Names a film, director, actor or subgenre; by default, unless the
   * target is only a genre (or there is none). */
  readonly specific?: boolean
  /** A review or tag she wrote herself (a Declarado only): specific. */
  readonly review?: boolean
  /** Where it came from. */
  readonly source?: string
  /** YYYY-MM-DD; today by default. */
  readonly date?: string
}

export interface StatedResult {
  readonly person: string
  readonly stated: StatementJson
  readonly new: boolean
}

export interface ReportResult {
  readonly person: string
  readonly report: StatementJson
  readonly new: boolean
}

/** The Declarado or Relato the input states, checked against its flags;
 * the label and `specific` come from the Catalog when it names a target. */
export const statementOf = (
  input: StatementInput,
  defaultSource: string,
  db: Connection | null,
) =>
  Effect.gen(function* () {
    const target = input.target || null
    const reaction = input.reaction ?? null
    if (reaction !== null && target === null)
      return yield* invalidUsage('--reacao precisa de --filme ou --entidade')
    if (input.review && input.specific === false)
      return yield* invalidUsage(
        'review ou tag da própria Pessoa é sempre específico',
      )
    const source = yield* sourceOf(input.source ?? defaultSource)
    let label: string | null = null
    let specific = input.specific
    if (target !== null) {
      const connection = yield* required(db)
      label = yield* targetLabel(connection, target)
      if (specific === undefined)
        specific = !(yield* onlyGenre(connection, target))
    }
    if (input.review) specific = true
    const statement: Statement = {
      date: yield* dateOf(input.date),
      source,
      specific: specific ?? false,
      text: yield* textOf(input.text),
      reaction,
      target,
      label,
    }
    return statement
  })

const recordStatement = (
  table: StatementTable,
  input: StatementInput,
  defaultSource: string,
) =>
  writePerson(
    input,
    `pessoa ${table === 'declarados' ? 'declarar' : 'relatar'} ${input.person}: ${input.text}`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        // The logged-in Dono speaks for herself; another Dono's taste can
        // come as a Relato. With no login, any Dono, as Python.
        const owner = yield* Owner
        const speaker = owner === null ? person.owner : person.slug === owner
        if (table === 'relatos' && speaker)
          return yield* invalidUsage(
            'o Dono falando do próprio gosto é Declarado, não Relato',
          )
        const statement = yield* statementOf(input, defaultSource, db)
        const section = table === 'declarados' ? 'stated' : 'reports'
        const { person: updated, added } = yield* addItem(
          person,
          section,
          statement,
        )
        if (added) yield* savePersonAndSync(db, updated)
        const { today } = yield* Run
        return {
          person: person.slug,
          json: yield* asRead(
            db,
            statementJson(table, person.slug, statement, today),
          ),
          added,
        }
      }),
  )

/** Records a Declarado: what the Pessoa said of her own taste (`pessoa
 * declarar`). */
export const personState = (
  input: StatementInput,
): Effect.Effect<StatedResult, PersonWriteError, PersonServices> =>
  Effect.map(
    recordStatement('declarados', input, 'conversa com o Dono'),
    (r) => ({
      person: r.person,
      stated: r.json,
      new: r.added,
    }),
  )

/** Records a Relato: what the Dono knows of another Pessoa's taste
 * (`pessoa relatar`). Never a review. */
export const personReport = (
  input: Omit<StatementInput, 'review'>,
): Effect.Effect<ReportResult, PersonWriteError, PersonServices> =>
  Effect.map(
    recordStatement(
      'relatos',
      { ...input, review: false },
      'descrição do Dono',
    ),
    (r) => ({
      person: r.person,
      report: r.json,
      new: r.added,
    }),
  )

export interface SeenInput extends WrittenBy, WatchFields {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Her Nota: 0,5 to 5, or 1 to 10 written "8/10". */
  readonly rating?: string
  /** Where it came from. */
  readonly source?: string
  /** YYYY-MM-DD; today by default. The day it entered, not the day she
   * watched it, which is `watched` (#1742): none unless given. */
  readonly date?: string
}

export interface SeenResult {
  readonly person: string
  readonly seen: SeenJson
  readonly new: boolean
}

/** Records that the Pessoa has seen the film, with her Nota when given
 * (`pessoa visto`). */
export const personSeen = (
  input: SeenInput,
): Effect.Effect<SeenResult, PersonWriteError, PersonServices> =>
  writePerson(input, `pessoa visto ${input.person}: ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      if (!input.film.startsWith('tt'))
        return yield* invalidUsage(
          `--filme precisa ser um ID de filme (tt...), não ${pyReprStr(input.film)}`,
        )
      const rating =
        input.rating === undefined
          ? null
          : (yield* readRating(input.rating)).rating
      const label = yield* targetLabel(yield* required(db), input.film)
      const { today } = yield* Run
      const seen: Seen = {
        date: yield* dateOf(input.date),
        source: yield* sourceOf(input.source ?? 'conversa com o Dono'),
        target: input.film,
        label,
        rating,
        ...(yield* watchParts({}, input, today)),
      }
      const { person: updated, added } = yield* addItem(person, 'seen', seen)
      if (added) yield* savePersonAndSync(db, updated)
      return {
        person: person.slug,
        seen: yield* asRead(db, seenJson(person.slug, seen)),
        new: added,
      }
    }),
  )

// The Link da Sessão remembers completion or skip per person and version.
const tutorialVersion = 'four-gestures'
const tutorialDate = (p: Person) =>
  p.swipeTutorialVersion === tutorialVersion ? (p.swipeTutorial ?? null) : null

export interface SwipeTutorialInput {
  /** Slug, name or alias of who saw it. */
  readonly person: string
  /** Signer slug: session owner on the Link, self when logged in, otherwise the engine. */
  readonly by?: string
}

export interface SwipeTutorialResult {
  readonly person: string
  /** The day kept in her file: today's, or the one already there. */
  readonly date: string
  /** The file changed: she had not seen it yet. */
  readonly new: boolean
}

/** The day she saw the tutorial, or null: the link shows it while null. */
export const swipeTutorialSeen = (person: string) =>
  Effect.map(resolvePerson(person), tutorialDate)

/** Save only the first completion or skip of this version. */
export const swipeTutorialDone = (
  input: SwipeTutorialInput,
): Effect.Effect<SwipeTutorialResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const seen = tutorialDate(person)
    if (seen !== null) return { person: person.slug, date: seen, new: false }
    const date = yield* requestToday
    const mark = { swipeTutorial: date, swipeTutorialVersion: tutorialVersion }
    const author =
      input.by === undefined
        ? ENGINE_AUTHOR
        : yield* readPersonBySlug(input.by).pipe(
            Effect.map(authorOf),
            Effect.orElseSucceed(() => ENGINE_AUTHOR),
          )
    yield* writePerson(
      { author },
      `pessoa tutorial do swipe ${person.slug}`,
      (db) => savePersonAndSync(db, { ...person, ...mark }),
    )
    return { person: person.slug, date, new: true }
  })

// Já vi, mas reveria [rewatch] (#401): the Pessoa saw the film and would watch it again. On the Cartaz (`reveria:`
// in its text) and in the swipe's film sheet it records a Já visto with no Nota plus a specific Declarado of hers
// about the film, `já vi, mas reveria`, with no reaction (`sobre`): it adds nothing in favour, so no signal reads
// it as liking the film (decisão do Dono de 2026-11-28). A Pessoa file written before then keeps `gosta de` on that
// line and still reads; the text alone marks it.
//
// While that Declarado stands, her Já vistos of the film weigh nothing against it, and the film is neutral for her
// as far as the Já visto goes: the Já visto signal, "Só filmes que ninguém viu" (`unseen`), the Fora da Sessão
// Restrição and the Saída's `seen` read `SEEN_AGAINST` in place of `ja_vistos`. Everything else still knows she saw
// it (Série na ordem, the Watchlist, the Perguntas par a par). The film stays on the list, and with no Nota it is
// no failure in the Histórico de apostas.

/** The Declarado's text, which marks it as a Reveria. */
export const REWATCH_TEXT = 'já vi, mas reveria'

/** The Reveria of a Pessoa about `film`, from `source`. */
export const rewatchStatement = (
  film: string,
  label: string,
  source: string,
  today: string,
): Statement => ({
  date: today,
  source,
  specific: true,
  text: REWATCH_TEXT,
  reaction: null,
  target: film,
  label,
})

/** The Já vistos that weigh against the film, a FROM source in place of
 * the `ja_vistos` view: all of them but a film's the Pessoa said she would
 * rewatch. */
export const SEEN_AGAINST = `(
    SELECT * FROM ja_vistos v WHERE NOT EXISTS (
        SELECT 1 FROM declarados d
        WHERE d.pessoa = v.pessoa AND d.alvo = v.filme_id AND d.texto = '${REWATCH_TEXT}')
) AS ja_vistos`

// Nunca mais (#400): a film Veto in one tap. Each Pessoa says it for herself, the Dono on the Cartaz (`nunca mais`
// in its text) and each Presente on the Link da Sessão (`never` in her Votos). The film leaves the Session as a
// Trocado of hers, and the Veto goes into her file at once, inside the same write: she speaks for herself, so no
// Dono's yes is waited for. One Veto per target: a film she had vetoed keeps the first.

/** The Veto's text, as she said it. */
const NEVER_AGAIN = 'nunca mais'

/** A film someone said Nunca mais to. */
interface NeverAgainAsked {
  /** Her slug. */
  readonly person: string
  readonly film: string
}

/** A Veto a Nunca mais recorded, or found already recorded. */
export interface NeverAgainVeto extends SecondTitle {
  readonly person: string
  readonly film: string
  readonly title: string
  /** False when she had vetoed the film before. */
  readonly new: boolean
}

/** Her Veto on `target` already: a film under either id of its work (#3377),
 * or an entity under TMDB's id of it (#3820). */
export const vetoOn = (db: Connection | null, person: Person, target: string) =>
  Effect.gen(function* () {
    const { same } = releasesIn(db)
    const entities = yield* entitiesOf(db, [
      target,
      ...person.vetoes.map((veto) => veto.target),
    ])
    const wanted = entities.get(target)
    return person.vetoes.find(
      (veto) =>
        same(veto.target, target) || entities.get(veto.target) === wanted,
    )
  })

/** Adds the Veto, one per target: the first is kept. */
export const addVeto = (db: Connection | null, person: Person, veto: Veto) =>
  Effect.gen(function* () {
    return (yield* vetoOn(db, person, veto.target)) === undefined
      ? yield* addItem(person, 'vetoes', veto)
      : { person, added: false }
  })

/** Records each film Veto on its Pessoa, inside a write already open, and
 * saves each Pessoa whose file changed once. A film outside the Catálogo
 * writes nothing. */
export const recordNeverAgain = (
  db: Connection | null,
  asked: ReadonlyArray<NeverAgainAsked>,
  today: string,
): Effect.Effect<
  ReadonlyArray<NeverAgainVeto>,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    if (asked.length === 0) return []
    const connection = yield* required(db)
    const labelled = []
    for (const item of asked)
      labelled.push({
        ...item,
        title: yield* targetLabel(connection, item.film),
      })
    const people = new Map<string, Person>()
    const changed = new Set<string>()
    const vetoes: NeverAgainVeto[] = []
    for (const { person: slug, film, title } of labelled) {
      const person = people.get(slug) ?? (yield* resolvePerson(slug))
      const { person: updated, added } = yield* addVeto(connection, person, {
        text: NEVER_AGAIN,
        target: film,
        label: title,
        date: today,
      })
      people.set(slug, updated)
      if (added) changed.add(slug)
      vetoes.push({ person: slug, film, title, new: added })
    }
    for (const [slug, person] of people)
      if (changed.has(slug)) yield* savePersonAndSync(db, person)
    return yield* withNames(connection, vetoes, (veto) => veto.film)
  })

// Já vi em lote (#542): many Já vistos of one Pessoa, with or without a Nota, in one commit. The rating screen's
// Notas (`personRate`) and the Quem já viu? list (`sessions/seen-check.ts`) both write through here.

/** The Fonte of the Já vistos the Quem já viu? list records. */
export const SEEN_CHECK_SOURCE = 'Quem já viu?'

export interface SeenFilm {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** 1 to 10, as in the Cartaz's Já vi; none is a Já visto with no Nota. */
  readonly rating?: number | null
}

export interface SeenBatchInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** At least one; a film given twice keeps the last. */
  readonly films: ReadonlyArray<SeenFilm>
  /** The Saga (Q...) the films were picked from (#1489): the Fonte is
   * "saga <label>" instead of "Quem já viu?". */
  readonly saga?: string
}

export interface SeenBatchResult {
  readonly person: string
  /** How many Já vistos went into her file; one she had is not new. */
  readonly added: number
}

/** The films by id, each with its Nota on the scale of 5 or null. A film
 * that is not tt... or a Nota off the scale refuses them all. */
const readFilms = (films: ReadonlyArray<SeenFilm>) =>
  Effect.gen(function* () {
    if (films.length === 0)
      return yield* invalidUsage('nenhum filme para gravar')
    const read = new Map<string, number | null>()
    for (const { film, rating } of films) {
      if (!film.startsWith('tt'))
        return yield* invalidUsage(`não é um ID de filme (tt...): ${film}`)
      read.set(
        film,
        rating == null ? null : (yield* readRating(`${rating}/10`)).rating,
      )
    }
    return read
  })

/** Writes the Já vistos with Fonte `source` and today's date, in one
 * commit with `message`. */
const writeSeenBatch = (
  input: SeenBatchInput,
  source: string,
  message: (count: number) => string,
): Effect.Effect<SeenBatchResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const films = yield* readFilms(input.films)
    return yield* writePerson(input, message(films.size), (db) =>
      Effect.gen(function* () {
        let person: Person = yield* resolvePerson(input.person)
        const date = yield* dateOf(undefined)
        let added = 0
        for (const [film, rating] of films) {
          const label = yield* targetLabel(yield* required(db), film)
          const result = yield* addItem(person, 'seen', {
            date,
            source,
            target: film,
            label,
            rating,
          })
          person = result.person
          if (result.added) added += 1
        }
        if (added > 0) yield* savePersonAndSync(db, person)
        return { person: person.slug, added }
      }),
    )
  })

/** Records that the Pessoa has seen the films, each with her Nota when
 * given, in one commit: the Já vi em lote, with Fonte "Quem já viu?", or
 * "saga <label>" when they came from a Saga. */
export const recordSeenBatch = (
  input: SeenBatchInput,
): Effect.Effect<SeenBatchResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const source =
      input.saga === undefined
        ? SEEN_CHECK_SOURCE
        : `saga ${yield* sagaLabel(input.saga)}`
    return yield* writeSeenBatch(
      input,
      source,
      (count) => `pessoa visto em lote ${input.person}: ${count}`,
    )
  })

// The rating screen (#144), for a Dono with no Letterboxd nor Trakt: the Fila de Notas she rates from, and the
// Notas she gives there, written to her file in one commit when she is done.
//
// The Fila is the films with the most IMDb votes she has not seen, varied: the next film is the most voted one of
// another decade than the last, and of a genre not among the last two (an IMDb genre; a film without one varies
// only by decade). When nothing varies, the most voted goes next.

/** Films in the Fila when the request names no limit, and the most it may. */
export const RATING_QUEUE_LIMIT = 50
export const RATING_QUEUE_LIMIT_MAX = 200

/** How many of the most voted films the variety picks from, per film
 * asked. */
const POOL_FACTOR = 4

export interface RatingQueueRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** 1 to `RATING_QUEUE_LIMIT_MAX`. */
  readonly limit?: number
}

export interface QueueFilm extends FilmRef {
  /** The original title when it differs from `title` (#470). */
  readonly originalTitle: string | null
  /** Its IMDb genres, in Portuguese, in the IMDb's order. */
  readonly genres: ReadonlyArray<string>
  /** The directors' labels, in name order, so she knows the film. */
  readonly directors: ReadonlyArray<string>
  /** The runtime in minutes, when the Catalog has it. */
  readonly runtime: number | null
}

export interface RatingQueue {
  readonly person: string
  /** Her Notas on her scale (`ownRatingCount`), the one count every
   * screen shows (#923). */
  readonly rated: number
  /** `[rating_percentile] min_ratings`, the one goal of Notas (#923). */
  readonly needed: number
  readonly films: ReadonlyArray<QueueFilm>
}

type PoolFilm = FilmRef & {
  readonly originalTitle: string | null
  readonly genre: string | null
  readonly runtime: number | null
}

const decadeOf = (film: PoolFilm) =>
  film.year === null ? null : Math.floor(film.year / 10)

/** The pool reordered for variety (the module's comment). */
function varied(pool: readonly PoolFilm[], limit: number): PoolFilm[] {
  const left = [...pool]
  const order: PoolFilm[] = []
  while (order.length < limit && left.length > 0) {
    const last = order.at(-1)
    const recentGenres = order
      .slice(-2)
      .map((f) => f.genre)
      .filter((g) => g !== null)
    const otherDecade = (f: PoolFilm) =>
      last === undefined ||
      decadeOf(f) === null ||
      decadeOf(f) !== decadeOf(last)
    const otherGenre = (f: PoolFilm) =>
      f.genre === null || !recentGenres.includes(f.genre)
    const index = [
      left.findIndex((f) => otherDecade(f) && otherGenre(f)),
      left.findIndex(otherDecade),
      0,
    ].find((i) => i !== -1) as number
    order.push(...left.splice(index, 1))
  }
  return order
}

/** The films' directors' labels, in name order. */
const directorsOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<Map<string, string[]>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT a.filme_id, e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       WHERE a.predicado = 'diretor' AND a.filme_id IN (${ids.map(() => '?').join(', ')})
       ORDER BY a.filme_id, e.rotulo, e.id`,
      ...ids,
    ),
    (rows) => {
      const directors = new Map<string, string[]>()
      for (const row of rows) {
        const id = text(row, 'filme_id')
        directors.set(id, [...(directors.get(id) ?? []), text(row, 'rotulo')])
      }
      return directors
    },
  )

/** The films she has not seen, the most voted first, varied, `limit` of
 * them. */
const queueOrder = (db: Connection, person: string, limit: number) =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT f.id, ${titleColumnsSql('f')}, f.ano, f.duracao_min,
              (SELECT genero FROM generos_imdb g WHERE g.filme_id = f.id AND g.ordem = 1) AS genero
       FROM filmes f
       WHERE f.id NOT IN (SELECT filme_id FROM ja_vistos WHERE pessoa = ?)
         AND ${isShownSql('f.id')}
       ORDER BY f.votos DESC, f.id
       LIMIT ?`,
      person,
      limit * POOL_FACTOR,
    )
    const names = yield* db.titleNames
    return varied(
      rows.map((row) => ({
        id: text(row, 'id'),
        ...titlesOfRow(row, names),
        year: numOrNull(row, 'ano'),
        runtime: numOrNull(row, 'duracao_min'),
        genre: row.genero === null ? null : text(row, 'genero'),
      })),
      limit,
    )
  })

/** The Pessoa's Fila de Notas. Fails `invalid_usage` on a limit out of
 * range, `unknown_person` on a name of no one. */
export const ratingQueue = (
  request: RatingQueueRequest,
): Effect.Effect<
  RatingQueue,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const limit = request.limit ?? RATING_QUEUE_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > RATING_QUEUE_LIMIT_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite da fila vai de 1 a ${RATING_QUEUE_LIMIT_MAX}`,
      )
    const person = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const order = yield* queueOrder(db, person.slug, limit)
        const rated = yield* ownRatingCount(db, person.slug)
        const ids = order.map((f) => f.id)
        const none = new Map<string, string[]>()
        const genres = ids.length === 0 ? none : yield* imdbGenresOf(db, ids)
        const directors = ids.length === 0 ? none : yield* directorsOf(db, ids)
        return {
          person: person.slug,
          rated,
          needed: weights.rating_percentile.min_ratings,
          films: order.map(({ genre: _genre, ...film }) => ({
            ...film,
            genres: genres.get(film.id) ?? [],
            directors: directors.get(film.id) ?? [],
          })),
        }
      }),
    )
  })

export interface PersonRatingsOfRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The films' Catalog ids (tt...). */
  readonly films: ReadonlyArray<string>
}

/** Her Nota in force for each of the films that has one, on 1 to 10 as the
 * rating screen gives it (#274): the screen says "sua nota 9" before she
 * rates a film again. */
export const personRatingsOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, number>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT asked.value AS filme_id, nota FROM json_each(?) asked
         JOIN notas_vigentes ON filme_id = shown_title(asked.value)
         WHERE pessoa = ?`,
        JSON.stringify(films),
        person.slug,
      ),
    )
    return Object.fromEntries(
      rows.map((row) => [text(row, 'filme_id'), Number(row.nota) * 2]),
    )
  })

export interface PersonRatingOfRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catalog id (tt...). */
  readonly film: string
}

/** Her Nota in force of one film, with where it came from. */
export interface CurrentRating {
  /** 1 to 10, as the screens give it. */
  readonly rating: number
  /** Its Fonte: "Trakt de Bruno", "diário"... */
  readonly source: string
  readonly date: string
}

/** Her Nota in force of the film, or null: the Diário's form shows it and
 * starts from it, so a second Nota never contradicts the first unseen
 * (#923). Only a Nota of her own, no pairwise answer. */
export const personRatingOf = (
  request: PersonRatingOfRequest,
): Effect.Effect<
  CurrentRating | null,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const row = yield* (yield* Sqlite).read((db) =>
      db.get(
        `SELECT nota, fonte, data FROM notas_vigentes
         WHERE pessoa = ? AND filme_id = shown_title(?) AND tipo = 'nota' AND NOT par_a_par`,
        person.slug,
        request.film,
      ),
    )
    if (row === undefined) return null
    return {
      rating: Math.min(10, Math.max(1, Math.round(Number(row.nota) * 2))),
      source: text(row, 'fonte'),
      date: text(row, 'data'),
    }
  })

/** What the Galeria's poster says of a film she has seen (#562): her Nota
 * in force, 1 to 10, or `seen` for a Já visto without one. */
export type SeenMark = number | 'seen'

/** Her Já visto of each of the films she has seen: the Nota in force, or
 * `seen` without one. The Galeria (#562) stamps the poster with it. */
export const personSeenOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, SeenMark>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT asked.value AS filme_id, max(n.nota) AS nota FROM json_each(?) asked
         JOIN ja_vistos j ON j.filme_id = shown_title(asked.value)
         LEFT JOIN notas_vigentes n
           ON n.pessoa = j.pessoa AND n.filme_id = j.filme_id
         WHERE j.pessoa = ?
         GROUP BY asked.value`,
        JSON.stringify(films),
        person.slug,
      ),
    )
    return Object.fromEntries(
      rows.map((row): [string, SeenMark] => [
        text(row, 'filme_id'),
        row.nota === null ? 'seen' : Number(row.nota) * 2,
      ]),
    )
  })

/** Where her Já vistos of each of the films came from that are not hers to
 * take off (`seenElsewhere`), for the cards that offer Não vi (#3789). */
export const personSeenElsewhereOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, readonly string[]>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    return yield* (yield* Sqlite).read((db) =>
      seenElsewhereOf(db, person.slug, films),
    )
  })

/** Where a Nota of the rating screen comes from. */
export const RATING_SCREEN_SOURCE = 'notas no site'

export interface GivenRating {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** 1 to 10, as in the Cartaz's Já vi. */
  readonly rating: number
}

export interface PersonRateInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** A film given twice keeps the last. */
  readonly ratings: ReadonlyArray<GivenRating>
  /** Films she has seen and gives no Nota ("Vi, sem nota", #569): each a
   * Já visto without one. A film also in `ratings` keeps its Nota. One of
   * the two lists has a film at least. */
  readonly seen?: ReadonlyArray<string>
}

export interface PersonRateResult {
  readonly person: string
  /** How many Notas went into her file; one she had already is not new. */
  readonly added: number
}

/** Records the Notas the Pessoa gave on the rating screen, each a Já visto
 * with its Nota of 1 to 10, and the films she saw without one, in one
 * commit. A Nota off the scale or a film out of the Catálogo refuses them
 * all. */
export const personRate = (
  input: PersonRateInput,
): Effect.Effect<PersonRateResult, PersonWriteError, PersonServices> =>
  input.ratings.length === 0 && (input.seen ?? []).length === 0
    ? invalidUsage('nenhuma nota para gravar')
    : writeSeenBatch(
        {
          ...input,
          // A film also given a Nota keeps it: the later entry wins.
          films: [
            ...(input.seen ?? []).map((film) => ({ film, rating: null })),
            ...input.ratings,
          ],
        },
        RATING_SCREEN_SOURCE,
        (count) => `pessoa notas ${input.person}: ${count}`,
      )

// "Mudar nome" (#926, map #919): the name a Pessoa goes by, the one the Sessões, the Cartaz, her Perfil and the
// Fonte of her imports ("Trakt de <nome>") say. Sign-up gives her Google's name, or her e-mail's local part when
// Google has none; she changes it on Meu gosto or in the Guia de início. The slug stays: it is in her files' paths,
// her Sessões' ids and her Perfil's address.
//
// Only her own Conta renames her, as only she opens or closes her Perfil. The name follows the rules of a new one:
// not empty, at most 40 letters, not "dono", and no other Pessoa's slug, name or alias. Her imports' Fatos are
// loaded again, so their Fonte carries the new name.

/** The longest name, as a guest's from the Session's link. */
export const NAME_MAX = 40

export interface PersonRenameInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The new name, as typed. */
  readonly name: string
}

export interface PersonRenameResult {
  readonly person: string
  readonly name: string
  /** The file changed. */
  readonly new: boolean
}

const refused = (
  message: string,
  reason: 'name_required' | 'name_too_long' | 'name_taken' | 'reserved_name',
) => Effect.fail(engineError('invalid_usage', message, reason))

/** The name as typed, one space between words; refused when empty or too
 * long. */
const nameOf = (typed: string) => {
  const name = pyStrip(typed).replace(/\s+/gu, ' ')
  if (name === '') return refused('diga o nome', 'name_required')
  if (name.length > NAME_MAX)
    return refused(`o nome tem mais de ${NAME_MAX} letras`, 'name_too_long')
  if (casefold(name) === 'dono')
    return refused("'dono' é reservado para achar o Dono", 'reserved_name')
  return Effect.succeed(name)
}

/** Fails when another Pessoa answers to the name: a request by it would
 * no longer know whom it means. Her own slug and aliases are hers. */
const nameFreeFor = (slug: string, name: string) =>
  Effect.gen(function* () {
    const holder = (yield* readPeople).find(
      (p) =>
        p.slug !== slug &&
        [p.slug, p.name, ...p.aliases].some(
          (n) => casefold(n) === casefold(name),
        ),
    )
    if (holder !== undefined)
      return yield* refused(
        `já existe uma Pessoa chamada '${name}'`,
        'name_taken',
      )
  })

/** Changes the name she goes by; the slug stays. */
export const personRename = (
  input: PersonRenameInput,
): Effect.Effect<PersonRenameResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const name = yield* nameOf(input.name)
    return yield* writePerson(
      input,
      `pessoa nome ${input.person}: ${name}`,
      (db) =>
        Effect.gen(function* () {
          const person = yield* resolvePerson(input.person)
          const access = yield* AccountAccess
          if (access !== null && access.self !== person.slug)
            return yield* engineError(
              'invalid_usage',
              'só a própria Pessoa muda o nome dela',
              'not_self',
            )
          const result = { person: person.slug, name }
          if (person.name === name) return { ...result, new: false }
          yield* nameFreeFor(person.slug, name)
          const renamed = { ...person, name }
          yield* savePersonAndSync(db, renamed)
          if (db !== null && renamed.imports.length > 0) {
            yield* requireImportTables(db)
            yield* loadLetterboxd(db)
            yield* reloadPersonTrakt(db, renamed)
            yield* reloadPersonImdb(db, renamed)
            yield* reloadPersonSimkl(db, renamed)
          }
          return { ...result, new: true }
        }),
    )
  })

// The Guia de início [setup guide] of the home (#143, map #140): three steps a new Dono takes before a Recomendação
// is worth much. Meu gosto is done with `[rating_percentile] min_ratings` Notas of her own (the count every screen
// shows, #923) or one import; the import, with one Letterboxd or Trakt import; the connector, when the Claude app
// connected with her email, which only the app's login database knows, so the caller says it. A step she skips goes
// into her file (`skipped_setup:`), one commit, and holds on every device. The guide never blocks anything: it only
// says what is left.

export interface SetupStepState {
  readonly step: SetupStep
  readonly done: boolean
  readonly skipped: boolean
}

export interface SetupGuide {
  readonly person: string
  /** In `SETUP_STEPS` order. */
  readonly steps: readonly SetupStepState[]
  /** Her Notas on her scale (`ownRatingCount`: in force, no pairwise
   * answer), the one count every screen shows (#923). */
  readonly ratings: number
  /** `[rating_percentile] min_ratings`: the one goal of Notas, which also
   * does Meu gosto (#923). */
  readonly needed: number
  /** Fewer Notas on her scale than `needed`: the guide calls her to the
   * rating mode (#571). */
  readonly fewRatings: boolean
  /** Every step done or skipped: the home leaves the guide. */
  readonly complete: boolean
}

export interface SetupGuideInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The Claude app holds a connection with her email. */
  readonly connected: boolean
}

/** Her Notas on her scale; none without a database. */
const ratingCount = (
  person: Person,
): Effect.Effect<number, EngineError | SqliteError, Environment | Sqlite> =>
  Effect.gen(function* () {
    const path = yield* (yield* Environment).path('database')
    if (!(yield* Effect.sync(() => existsSync(path)))) return 0
    return yield* (yield* Sqlite).read((db) => ownRatingCount(db, person.slug))
  })

/** Where the Pessoa stands in the setup guide. */
export const setupGuide = (
  input: SetupGuideInput,
): Effect.Effect<
  SetupGuide,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const imported = person.imports.length > 0
    const ratings = yield* ratingCount(person)
    const needed = (yield* Environment).weights.rating_percentile.min_ratings
    const done: Record<SetupStep, boolean> = {
      taste: imported || ratings >= needed,
      import: imported,
      connector: input.connected,
    }
    const steps = SETUP_STEPS.map((step) => ({
      step,
      done: done[step],
      skipped: person.skippedSetup.includes(step),
    }))
    return {
      person: person.slug,
      steps,
      ratings,
      needed,
      fewRatings: ratings < needed,
      complete: steps.every((s) => s.done || s.skipped),
    }
  })

export interface SkipSetupInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly step: SetupStep
}

export interface SkipSetupResult {
  readonly person: string
  readonly step: SetupStep
  /** The file changed: it was not skipped yet. */
  readonly new: boolean
}

/** Keeps a step the Pessoa skipped in her file. */
export const skipSetupStep = (
  input: SkipSetupInput,
): Effect.Effect<SkipSetupResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `pessoa pular passo ${input.person}: ${input.step}`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        const result = { person: person.slug, step: input.step }
        if (person.skippedSetup.includes(input.step))
          return { ...result, new: false }
        yield* savePersonAndSync(db, {
          ...person,
          skippedSetup: [...person.skippedSetup, input.step],
        })
        return { ...result, new: true }
      }),
  )

// Adding to and removing from the Lista do Finder (#564), one commit each. An entry an import brought is that
// service's: removing it in filmes is refused, naming where to remove it.

export interface WatchlistInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catalog id (tt...). */
  readonly film: string
}

export interface WatchlistAddInput extends WatchlistInput {
  /** Who puts it there (slug, name, alias or "dono"); the Pessoa herself
   * by default. */
  readonly addedBy?: string
  /** YYYY-MM-DD; today by default. */
  readonly date?: string
}

export interface WatchlistEntryJson extends WatchlistEntry {
  readonly factId: string
}

export interface WatchlistResult {
  readonly person: string
  readonly entry: WatchlistEntryJson
  /** False when the film was on her list already: nothing changed. */
  readonly new: boolean
}

const entryJson = (
  slug: string,
  entry: WatchlistEntry,
): WatchlistEntryJson => ({
  ...entry,
  factId: watchlistId(slug, entry),
})

const filmOf = (film: string) =>
  film.startsWith('tt')
    ? Effect.succeed(film)
    : Effect.fail(
        invalidUsage(`a lista só tem filmes (tt...), não ${pyReprStr(film)}`),
      )

/** Puts the film on the Pessoa's Lista do Finder. A film already there
 * keeps its entry. */
export const watchlistAdd = (
  input: WatchlistAddInput,
): Effect.Effect<WatchlistResult, PersonWriteError, PersonServices> =>
  writePerson(input, `lista ${input.person}: + ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const film = yield* filmOf(input.film)
      const { same } = releasesIn(db)
      const there = person.watchlist.find((e) => same(e.film, film))
      if (there !== undefined)
        return {
          person: person.slug,
          entry: entryJson(person.slug, there),
          new: false,
        }
      const entry: WatchlistEntry = {
        film,
        label: yield* targetLabel(yield* required(db), film),
        date: yield* dateOf(input.date),
        addedBy:
          input.addedBy === undefined
            ? person.slug
            : (yield* resolvePerson(input.addedBy)).slug,
      }
      yield* savePersonAndSync(db, {
        ...person,
        watchlist: [...person.watchlist, entry],
      })
      return {
        person: person.slug,
        entry: entryJson(person.slug, entry),
        new: true,
      }
    }),
  )

/** The service whose imported watchlist has the film, if any. */
const importedFrom = (db: Connection, slug: string, film: string) =>
  Effect.map(
    db.get(
      `SELECT fato_id FROM watchlist WHERE pessoa = ? AND filme_id = shown_title(?)
         AND fato_id NOT LIKE '${FILMES_SOURCE}:%' ORDER BY data DESC, fato_id`,
      slug,
      film,
    ),
    (row) => {
      if (row === undefined) return undefined
      const id = text(row, 'fato_id')
      return WATCHLIST_SERVICES[id.slice(0, id.indexOf(':'))]
    },
  )

/** Why the film cannot leave her Lista do Finder: another service's list
 * has it, or no list of hers does. */
const notOnList = (db: Connection, person: Person, film: string) =>
  Effect.gen(function* () {
    const service = yield* importedFrom(db, person.slug, film)
    if (service === undefined)
      return yield* engineError(
        'unknown_watchlist',
        `${film} não está na lista do Finder de ${person.name}`,
      )
    return yield* engineError(
      'invalid_usage',
      `${yield* targetLabel(db, film)} está na lista do ${service}: tire o filme de lá`,
      'imported_watchlist',
    )
  })

/** Takes the film off the Pessoa's Lista do Finder. */
export const watchlistRemove = (
  input: WatchlistInput,
): Effect.Effect<WatchlistResult, PersonWriteError, PersonServices> =>
  writePerson(input, `lista ${input.person}: - ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const { same } = releasesIn(db)
      const entry = person.watchlist.find((e) => same(e.film, input.film))
      if (entry === undefined)
        return yield* notOnList(yield* required(db), person, input.film)
      yield* savePersonAndSync(db, {
        ...person,
        watchlist: person.watchlist.filter((e) => !same(e.film, input.film)),
      })
      return {
        person: person.slug,
        entry: entryJson(person.slug, entry),
        new: false,
      }
    }),
  )

// What the Galeria's poster says of her lists (#566): for each film on one of her Watchlists, the Lista do Finder
// (`filmes`), which she edits there, or else the service whose imported list has it, removed only there.

/** The list a film is on: `filmes`, or the imported service's name
 * ("Letterboxd", "Trakt", "Simkl", "TV Time"). */
export type WatchlistMark = string

/** The list of each of the films on one of hers; her Lista do Finder wins
 * over an imported one, and of these the latest entry. */
export const personWatchlistOf = (
  request: PersonRatingsOfRequest,
): Effect.Effect<
  Readonly<Record<string, WatchlistMark>>,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const films = [...new Set(request.films)]
    if (films.length === 0) return {}
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT asked.value AS filme_id, fato_id FROM json_each(?) asked
         JOIN watchlist ON filme_id = shown_title(asked.value)
         WHERE pessoa = ?
         ORDER BY fato_id LIKE '${FILMES_SOURCE}:%' DESC, data DESC, fato_id`,
        JSON.stringify(films),
        person.slug,
      ),
    )
    const marks: Record<string, WatchlistMark> = {}
    for (const row of rows) {
      const film = text(row, 'filme_id')
      const id = text(row, 'fato_id')
      const source = id.slice(0, id.indexOf(':'))
      marks[film] ??=
        source === FILMES_SOURCE
          ? FILMES_SOURCE
          : (WATCHLIST_SERVICES[source] ?? source)
    }
    return marks
  })
