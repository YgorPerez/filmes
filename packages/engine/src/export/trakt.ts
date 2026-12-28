import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { Person } from '../people/Person.ts'
import { resolvePerson } from '../people/people.ts'
import { type BackgroundReads, oneAtOnce } from '../runtime/BackgroundReads.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import { ownSignIn, type Run } from '../runtime/Run.ts'
import { filmName, unknownToTrakt } from '../sessions/history.ts'
import {
  alone,
  noPlayOnTheWay,
  playedLately,
  sendingPlays,
} from '../imports/service-plays.ts'
import { field } from '../sources/json.ts'
import {
  type Transport,
  guardTraktSend,
  readOwnTraktFilms,
  TRAKT_REVOKED,
  TRAKT_UNSURE,
  TraktAccess,
  traktRevokedWarning,
  traktTimestamp,
  writeTrakt,
  type TraktConnection,
} from '../sources/Source.ts'
import { logServiceFailure } from '../sources/failure.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'

// "Enviar tudo ao Trakt" (#1301): a Pessoa's Já vistos and Notas, all of them, to the Trakt account she connected
// and consented to, by the rules of the Envio ao Trakt (#295): a film Trakt does not know is left out with a
// warning, a refused grant asks her to reconnect, and the Notas go in Trakt's 1 to 10.
//
// It reads her account first (its movie history and ratings) and sends only what it lacks: a film not in its
// history, a Nota it does not have or has otherwise. So sending twice sends nothing new, and what came from her
// Trakt does not go back. One `/sync/history` and one `/sync/ratings`.
//
// A film goes to the history on the latest day she watched it (an Assistida, #609), or with `released` when filmes
// knows only that she saw it, as an undated episode goes (#533). A Série de TV is no film to Trakt. Only her own
// Notas and Já vistos go: not a Relato the Dono told, a Nota a Declarado gave, nor a Pergunta par a par's.

export interface TraktSendResult {
  /** The Pessoa's slug. */
  readonly person: string
  /** Films that went into her Trakt history. */
  readonly history: number
  /** Notas that went into her Trakt ratings. */
  readonly ratings: number
  /** Films Trakt did not know, left out. */
  readonly unknown: number
  /** Trakt refused her grant: she must reconnect. */
  readonly revoked?: true
  /** Trakt failed or took too long: what went before stays there. */
  readonly failed?: true
  /** Trakt did not answer for the plays: they may be there (#4779). */
  readonly unsure?: true
  /** The films Trakt did not know, a refused grant, a send that failed. */
  readonly warnings?: readonly string[]
}

const FAILED = 'O envio ao Trakt falhou. Tente de novo daqui a pouco.'

const FILMS = `
WITH seen AS (
    SELECT DISTINCT filme_id FROM ja_vistos
    WHERE pessoa = ?1 AND tipo IN ('nota', 'declarado') AND filme_id GLOB 'tt[0-9]*'
)
SELECT s.filme_id AS film,
       (SELECT max(substr(a.data, 1, 10)) FROM assistidas a
        WHERE a.pessoa = ?1 AND a.filme_id = s.filme_id) AS watched,
       n.nota AS rating, substr(n.data, 1, 10) AS rated
FROM seen s
LEFT JOIN notas_vigentes n
  ON n.pessoa = ?1 AND n.filme_id = s.filme_id AND n.tipo = 'nota' AND n.par_a_par = 0
WHERE NOT EXISTS (SELECT 1 FROM filmes f WHERE f.id = s.filme_id AND f.kind = 'show')
ORDER BY s.filme_id
`

interface Mine {
  readonly film: string
  readonly watched: string | null
  /** Her Nota in Trakt's 1 to 10, or null. */
  readonly rating: number | null
  readonly rated: string
}

const mine = (slug: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(db.all(FILMS, slug), (rows) =>
        rows.map((row): Mine => {
          const rating = numOrNull(row, 'rating')
          const watched = row['watched']
          return {
            film: text(row, 'film'),
            watched: typeof watched === 'string' ? watched : null,
            rating: rating === null ? null : Math.round(rating * 2),
            rated: typeof row['rated'] === 'string' ? text(row, 'rated') : '',
          }
        }),
      ),
    ),
  )

/** The IMDb id of a Trakt list item's movie. */
const imdbOf = (item: unknown) => {
  const imdb = field(field(field(item, 'movie'), 'ids'), 'imdb')
  return typeof imdb === 'string' ? imdb : null
}

/** What her account lacks: the films not in its history, the Notas it does
 * not have as she has them. */
const due = (
  films: readonly Mine[],
  trakt: {
    readonly history: ReadonlyArray<unknown>
    readonly ratings: ReadonlyArray<unknown>
  },
) => {
  const watched = new Set(trakt.history.map(imdbOf))
  const rated = new Map(
    trakt.ratings.map((item) => [imdbOf(item), field(item, 'rating')]),
  )
  return {
    history: films.filter((f) => !watched.has(f.film)),
    ratings: films.filter(
      (f) => f.rating !== null && rated.get(f.film) !== f.rating,
    ),
  }
}

/** Her token, or why there is none. */
const tokenOf = (connection: TraktConnection, slug: string) =>
  Effect.tryPromise({
    try: (signal) => connection.accessToken(slug, signal),
    catch: () => null,
  }).pipe(Effect.orElseSucceed(() => null))

/** Her account's films, or `source_unavailable`. */
const readAccount = (connection: TraktConnection, token: string) =>
  readOwnTraktFilms(connection.clientId, token).pipe(
    Effect.tapErrorTag('SourceFailure', (failure) =>
      logServiceFailure('trakt', 'read', failure),
    ),
    Effect.catchTag('SourceFailure', (failure) =>
      Effect.fail(
        engineError(
          'source_unavailable',
          `o Trakt não respondeu (${failure.reason})`,
        ),
      ),
    ),
    Effect.filterOrFail(
      (films) => typeof films !== 'string',
      () => engineError('source_unavailable', 'o Trakt não deu o histórico'),
    ),
    // What did not come would go again, as a second play there.
    Effect.filterOrFail(
      ({ whole }) => whole,
      () =>
        engineError(
          'source_unavailable',
          'o Trakt não deu o histórico inteiro; nada foi enviado',
          'trakt_partial',
        ),
    ),
  )

type Sent = {
  history: number
  ratings: number
  unknown: number
  revoked: boolean
}

/** The history part: the films it lacks; the ones Trakt did not know go
 * into `missing`. False when nothing more may go (no consent, a refused
 * grant). */
const postHistory = (
  connection: TraktConnection,
  slug: string,
  films: readonly Mine[],
  sent: Sent,
  missing: Set<string>,
) =>
  Effect.gen(function* () {
    if (films.length === 0) return true
    yield* noPlayOnTheWay(slug, 'trakt')
    const out = yield* sendingPlays(
      slug,
      'trakt',
      films.map(({ film }) => film),
      writeTrakt(
        'history',
        {
          movies: films.map(({ film, watched }) => ({
            ids: { imdb: film },
            watched_at: watched === null ? 'released' : traktTimestamp(watched),
          })),
        },
        connection,
        slug,
      ),
    )
    if (out === TRAKT_REVOKED || out === null) {
      sent.revoked = out === TRAKT_REVOKED
      return false
    }
    for (const film of out) missing.add(film)
    sent.history = films.length - out.length
    return true
  })

/** The ratings part: the Notas it lacks, but for the films Trakt did not
 * know. */
const postRatings = (
  connection: TraktConnection,
  slug: string,
  films: readonly Mine[],
  sent: Sent,
  missing: Set<string>,
) =>
  Effect.gen(function* () {
    const ratings = films.filter((f) => !missing.has(f.film))
    if (ratings.length === 0) return
    const out = yield* writeTrakt(
      'ratings',
      {
        movies: ratings.map(({ film, rating, rated }) => ({
          ids: { imdb: film },
          rating,
          ...(rated !== '' && { rated_at: traktTimestamp(rated) }),
        })),
      },
      connection,
      slug,
    )
    if (out === TRAKT_REVOKED) sent.revoked = true
    else if (out !== null) {
      for (const film of out) missing.add(film)
      sent.ratings = ratings.length - out.length
    }
  })

/** Posts what is due; counts what went, and warns of what Trakt did not
 * know and of a refused grant. */
const post = (
  connection: TraktConnection,
  slug: string,
  name: string,
  todo: ReturnType<typeof due>,
) => {
  const sent: Sent = { history: 0, ratings: 0, unknown: 0, revoked: false }
  const send = guardTraktSend(
    FAILED,
    (warnings) =>
      Effect.gen(function* () {
        const missing = new Set<string>()
        if (yield* postHistory(connection, slug, todo.history, sent, missing))
          yield* postRatings(connection, slug, todo.ratings, sent, missing)
        if (sent.revoked) warnings.push(traktRevokedWarning(name))
        sent.unknown = missing.size
        for (const film of missing)
          warnings.push(unknownToTrakt(yield* filmName(film)))
        return warnings
      }),
    TRAKT_UNSURE,
  )
  return Effect.map(send, (warnings) => ({
    ...sent,
    failed: warnings.includes(FAILED),
    unsure: warnings.includes(TRAKT_UNSURE),
    warnings,
  }))
}

/** Reads her account and sends what it lacks. */
const sendLacking = Effect.fnUntraced(function* (
  connection: TraktConnection,
  { slug, name }: Person,
  token: string,
): Effect.fn.Return<
  TraktSendResult,
  EngineError | SqliteError,
  Environment | Sqlite | Run | DataStore | Transport
> {
  const sent = yield* alone(
    slug,
    connection,
    Effect.gen(function* () {
      const trakt = yield* readAccount(connection, token)
      const all = due(yield* mine(slug), trakt)
      const lately = yield* playedLately(slug, 'trakt')
      const todo = {
        ...all,
        history: all.history.filter(({ film }) => !lately.has(film)),
      }
      return todo.history.length === 0 && todo.ratings.length === 0
        ? null
        : yield* post(connection, slug, name, todo)
    }),
  ).pipe(
    Effect.catchTag('SourceFailure', (failure) =>
      Effect.andThen(
        logServiceFailure('trakt', 'send', failure),
        engineError(
          'source_unavailable',
          'o Trakt está em outra sincronização; tente de novo daqui a pouco',
        ),
      ),
    ),
  )
  if (sent === null) return { person: slug, history: 0, ratings: 0, unknown: 0 }
  return {
    person: slug,
    history: sent.history,
    ratings: sent.ratings,
    unknown: sent.unknown,
    ...(sent.revoked && { revoked: true as const }),
    ...(sent.failed && { failed: true as const }),
    ...(sent.unsure && { unsure: true as const }),
    ...(sent.warnings.length > 0 && { warnings: sent.warnings }),
  }
})

/** Sends to the Trakt she connected what it lacks of her Já vistos and
 * Notas. A server with no Trakt is `trakt_off`; a Pessoa who did not
 * connect hers (or gave no consent) `trakt_not_linked`. */
export const sendAllToTrakt = (input: {
  readonly person: string
}): Effect.Effect<
  TraktSendResult,
  EngineError | SqliteError,
  Environment | Sqlite | Run | DataStore | Transport | BackgroundReads
> =>
  Effect.gen(function* () {
    yield* ownSignIn
    const connection = yield* TraktAccess
    if (connection === null)
      return yield* engineError(
        'source_unavailable',
        'o Trakt não está configurado neste servidor (FILMES_TRAKT_CLIENT_ID)',
        'trakt_off',
      )
    const person = yield* resolvePerson(input.person)
    const token = yield* tokenOf(connection, person.slug)
    if (token === TRAKT_REVOKED)
      return {
        person: person.slug,
        history: 0,
        ratings: 0,
        unknown: 0,
        revoked: true,
        warnings: [traktRevokedWarning(person.name)],
      }
    if (token === null)
      return yield* engineError(
        'invalid_usage',
        `${person.name} não conectou o Trakt`,
        'trakt_not_linked',
      )
    // A second press while one goes would find the same films missing there.
    return yield* oneAtOnce(
      `trakt-send:${person.slug}`,
      sendLacking(connection, person, token),
    )
  })
