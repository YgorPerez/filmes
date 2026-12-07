// The Stremio add-on (#698): a Pessoa's personal, revocable add-on link
// and the "abriu no Stremio" marks it leaves.
//
// The link carries a token made here; filmes-dados keeps only its SHA-256,
// in `stremio/<slug>.json`, so the file never holds what opens the add-on.
// A new link replaces the old one, which stops working; disconnecting takes
// the token out and keeps the marks.
//
// Stremio asks the add-on for subtitles whenever a film starts playing:
// that request is an Abertura no Stremio [stremio_open] (film, date). It is
// no Fato and no Já visto: the Recomendação never reads it. From the next
// day on, for `QUESTION_DAYS` days, it is a Pergunta do Stremio
// [stremio_question] ("Você viu X ontem?"), until she answers it or a Já
// visto of the film on or after that day arrives (her Trakt, synced by
// Stremio itself, or any Nota), which closes it silently. The same film
// opened again within `REOPEN_DAYS` days of a mark leaves no new mark.

import { createHash, randomBytes } from 'node:crypto'
import { Effect, Schema } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { readRating } from '../data/rating.ts'
import {
  dateOf,
  required,
  savePersonAndSync,
  type WrittenBy,
} from '../people/actions.ts'
import { targetLabel } from '../people/facts.ts'
import { resolvePerson } from '../people/people.ts'
import { addItem } from '../people/Person.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { STREMIO_FOLDER as FOLDER, stremioPath } from './path.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { numOrNull } from '../sqlite/row.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** A film opened again within these days of a mark leaves no new mark. */
const REOPEN_DAYS = 7
/** Days a mark stays a question, from the day after it. */
const QUESTION_DAYS = 7
/** Marks older than this many days are dropped on the next write. */
const KEEP_DAYS = 30

/** The Fonte of the Já visto an answer records. */
const STREMIO_SOURCE = 'Stremio'

const Mark = Schema.Struct({
  film: Schema.String,
  date: Schema.String,
  /** Set once she answered: she saw it (with a Nota) or she did not. */
  answer: Schema.optionalKey(Schema.Literals(['seen', 'not_seen'])),
})
type Mark = typeof Mark.Type

const Stored = Schema.Struct({
  /** SHA-256 of the add-on token, hex; null once disconnected. */
  token: Schema.NullOr(Schema.String),
  since: Schema.NullOr(Schema.String),
  opened: Schema.Array(Mark),
})
type Stored = typeof Stored.Type

const EMPTY: Stored = { token: null, since: null, opened: [] }

const hashOf = (token: string) =>
  createHash('sha256').update(token).digest('hex')

const read = (path: string): Effect.Effect<Stored, EngineError, DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(path)
    if (text === null) return EMPTY
    const invalid = (why: string) =>
      engineError('invalid_data', `${path}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    return yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
  })

const write = (slug: string, stored: Stored) =>
  Effect.flatMap(DataStore, (store) =>
    stored.token === null && stored.opened.length === 0
      ? store.remove(stremioPath(slug))
      : store.write(stremioPath(slug), `${JSON.stringify(stored, null, 2)}\n`),
  )

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

// --- the link ----------------------------------------------------------------

export interface StremioPersonInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

export interface StremioConnected {
  readonly person: string
  /** The add-on token: shown once, never stored. */
  readonly token: string
}

/** Makes her add-on token, replacing the one she had (#698). */
export const stremioConnect = (input: StremioPersonInput) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const { today } = yield* Run
    const token = randomBytes(32).toString('base64url')
    const store = yield* DataStore
    yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `stremio ${person.slug}: novo link`,
      },
      () =>
        Effect.flatMap(read(stremioPath(person.slug)), (stored) =>
          write(person.slug, { ...stored, token: hashOf(token), since: today }),
        ),
    )
    return { person: person.slug, token } satisfies StremioConnected
  })

/** Takes her add-on token out: the link stops working; the marks stay. */
export const stremioDisconnect = (input: StremioPersonInput) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const store = yield* DataStore
    yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `stremio ${person.slug}: desconectar`,
      },
      () =>
        Effect.flatMap(read(stremioPath(person.slug)), (stored) =>
          write(person.slug, { ...stored, token: null, since: null }),
        ),
    )
    return { person: person.slug }
  })

export interface StremioStatus {
  readonly person: string
  readonly connected: boolean
  /** The day the current link was made. */
  readonly since: string | null
}

/** Whether she has an add-on link, and since when. */
export const stremioStatus = (request: { readonly person: string }) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const stored = yield* read(stremioPath(person.slug))
    return {
      person: person.slug,
      connected: stored.token !== null,
      since: stored.token === null ? null : stored.since,
    } satisfies StremioStatus
  })

/** The Pessoa whose add-on token this is; `unknown_target` for none. */
export const stremioOwner = (
  token: string,
): Effect.Effect<string, EngineError, DataStore> =>
  Effect.gen(function* () {
    const hash = hashOf(token)
    for (const path of yield* (yield* DataStore).list(FOLDER)) {
      if (!path.endsWith('.json')) continue
      if ((yield* read(path)).token === hash)
        return path.slice(FOLDER.length, -'.json'.length)
    }
    return yield* engineError('unknown_target', 'link do Stremio desconhecido')
  })

// --- the marks ---------------------------------------------------------------

const inCatalog = (db: Connection, film: string) =>
  Effect.map(
    db.get('SELECT 1 FROM filmes WHERE id = ?', film),
    (row) => row !== undefined,
  )

export interface StremioOpenInput {
  /** The add-on token from the link. */
  readonly token: string
  /** The IMDb id Stremio asked subtitles for. */
  readonly film: string
}

/** Records that she opened the film in Stremio today (#698): a mark,
 * never a Fato. A film outside the Catálogo, or one she opened within
 * `REOPEN_DAYS` days, leaves none (`recorded: false`). */
export const stremioOpened = (input: StremioOpenInput) =>
  Effect.gen(function* () {
    const slug = yield* stremioOwner(input.token)
    const { today } = yield* Run
    const store = yield* DataStore
    const path = stremioPath(slug)
    const stored = yield* read(path)
    const recent = stored.opened.some(
      (mark) =>
        mark.film === input.film && daysBetween(mark.date, today) < REOPEN_DAYS,
    )
    if (recent || !/^tt\d+$/.test(input.film))
      return { person: slug, recorded: false }
    return yield* store.transactionFiles(
      {
        author: ENGINE_AUTHOR,
        message: `stremio ${slug}: abriu ${input.film}`,
      },
      (db) =>
        Effect.gen(function* () {
          if (!(yield* inCatalog(yield* required(db), input.film)))
            return { person: slug, recorded: false }
          const now = yield* read(path)
          const kept = now.opened.filter(
            (mark) => daysBetween(mark.date, today) <= KEEP_DAYS,
          )
          yield* write(slug, {
            ...now,
            opened: [...kept, { film: input.film, date: today }],
          })
          return { person: slug, recorded: true }
        }),
    )
  })

export interface StremioQuestion {
  readonly film: string
  readonly title: string
  readonly year: number | null
  /** The day she opened it. */
  readonly date: string
}

/** The film's title and year, unless she has a Já visto of it since `date`
 * (which closes the question) or it left the Catálogo. */
const unseenSince = (
  db: Connection,
  slug: string,
  film: string,
  date: string,
) =>
  db.get(
    `SELECT ${displayTitleSql('f')} AS titulo, ano FROM filmes f WHERE f.id = ? AND NOT EXISTS (
       SELECT 1 FROM ja_vistos j
       WHERE j.pessoa = ? AND j.filme_id = f.id AND j.data >= ?)`,
    film,
    slug,
    date,
  )

const isAsked = (mark: Mark, today: string) => {
  const days = daysBetween(mark.date, today)
  return mark.answer === undefined && days >= 1 && days <= QUESTION_DAYS
}

/** Her open Perguntas do Stremio, the most recent first: films she opened
 * from yesterday back to `QUESTION_DAYS` days, not answered, and with no
 * Já visto since that day. */
export const stremioQuestions = (request: { readonly person: string }) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const { today } = yield* Run
    const stored = yield* read(stremioPath(person.slug))
    const asked = stored.opened.filter((mark) => isAsked(mark, today))
    if (asked.length === 0)
      return { person: person.slug, today, questions: [] as StremioQuestion[] }
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const questions: StremioQuestion[] = []
        for (const mark of asked.toReversed()) {
          const row = yield* unseenSince(db, person.slug, mark.film, mark.date)
          if (row === undefined) continue
          questions.push({
            film: mark.film,
            title: String(row.titulo),
            year: numOrNull(row, 'ano'),
            date: mark.date,
          })
        }
        return { person: person.slug, today, questions }
      }),
    )
  })

export interface StremioAnswerInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly film: string
  /** 1 to 10 when she saw it; absent when she did not. */
  readonly rating?: number
}

/** Answers her Pergunta do Stremio: with a Nota, a Já visto on the day she
 * opened the film, with the Fonte "Stremio"; without one, "não vi", which
 * records nothing about the film. Either way the question closes. A film
 * she has no open question for is `unknown_target`. */
export const stremioAnswer = (input: StremioAnswerInput) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const { today } = yield* Run
    const rating =
      input.rating === undefined
        ? null
        : (yield* readRating(`${input.rating}/10`)).rating
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `stremio ${person.slug}: ${rating === null ? 'não viu' : 'viu'} ${input.film}`,
      },
      (db) =>
        Effect.gen(function* () {
          const stored = yield* read(stremioPath(person.slug))
          const index = stored.opened.findLastIndex(
            (mark) => mark.film === input.film && isAsked(mark, today),
          )
          if (index < 0)
            return yield* engineError(
              'unknown_target',
              `nenhuma pergunta do Stremio sobre ${input.film}`,
            )
          const mark = stored.opened[index]!
          if (rating !== null) {
            const conn = yield* required(db)
            const { person: updated, added } = yield* addItem(person, 'seen', {
              date: yield* dateOf(mark.date),
              source: STREMIO_SOURCE,
              target: input.film,
              label: yield* targetLabel(conn, input.film),
              rating,
            })
            if (added) yield* savePersonAndSync(db, updated)
          }
          yield* write(person.slug, {
            ...stored,
            opened: stored.opened.map((m, i) =>
              i === index
                ? { ...m, answer: rating === null ? 'not_seen' : 'seen' }
                : m,
            ),
          })
          return {
            person: person.slug,
            film: input.film,
            seen: rating !== null,
          }
        }),
    )
  })
