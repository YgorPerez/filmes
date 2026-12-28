import {
  isMapping,
  isSequence,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { Effect } from 'effect'
import { filmText } from '../evidence/wording.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  alone,
  noPlayOnTheWay,
  playedLately,
  sendingPlays,
  syncsAll,
} from '../imports/service-plays.ts'
import { field } from '../sources/json.ts'
import {
  guardTraktSend,
  readOwnTraktFilms,
  TRAKT_REVOKED,
  TraktAccess,
  type TraktConnection,
  traktRevokedWarning,
  TRAKT_UNSURE,
  traktTimestamp as timestamp,
  writeTrakt,
} from '../sources/Source.ts'
import { SourceFailure } from '../sources/failure.ts'
import { displayTitleSql } from '../catalog/title.ts'
import {
  DELETED_NAME,
  DELETED_SLUG,
  isDeletedSlug,
  scrubWords,
} from '../data/DataStore.ts'

// What a guest sends through the Link da Sessão that becomes taste only with the Dono's yes, the Perguntas par a
// par's answers (#181), a guest's Vi e gostei / Vi e não gostei (#378) and Já vi, mas reveria (#401) and the
// Escolha de grupo (#415), waits in a list of the Session's frontmatter until she records or discards it, stamped
// `recorded_on` or `discarded_on`. Each kind is one `waitingList`; `discardWaitingAnswers` (`pairwise.ts`) lists
// them all.

/** Still waiting for the Dono: neither recorded nor discarded. */
export const awaitsOwner = (item: {
  readonly recorded_on?: unknown
  readonly discarded_on?: unknown
}): boolean => item.recorded_on === undefined && item.discarded_on === undefined

/** How the Dono settled an item. */
type WaitingMark = 'recorded_on' | 'discarded_on'

/** One kind of answer that waits in the Session's `key:` list. */
export interface WaitingList<T> {
  /** The list as stored, a fresh copy, oldest first. */
  readonly items: (front: YamlMapping) => YamlValue[]
  /** Each item that reads as `T`, with its place in the list. */
  readonly entries: (front: YamlMapping) => ReadonlyArray<readonly [number, T]>
  /** The items still waiting for the Dono, with their places. */
  readonly waiting: (front: YamlMapping) => ReadonlyArray<readonly [number, T]>
  /** Adds items at the end of the list. */
  readonly append: (
    front: Map<string, YamlValue>,
    added: ReadonlyArray<YamlValue>,
  ) => void
  /** Stamps the items at `indexes` with `mark` on `today`. */
  readonly settle: (
    front: Map<string, YamlValue>,
    indexes: ReadonlyArray<number>,
    mark: WaitingMark,
    today: string,
  ) => void
  /** Discards every item that waits (the Session is going away). */
  readonly discardAll: (front: Map<string, YamlValue>, today: string) => void
}

/** The list under `key`: `read` takes an item to `T` (or undefined to
 * leave it out) and `waits` says which still wait, `awaitsOwner` unless
 * the kind waits for less. */
export const waitingList = <T extends object>(
  key: string,
  read: (item: unknown) => T | undefined,
  waits: (item: T) => boolean = awaitsOwner,
): WaitingList<T> => {
  const items = (front: YamlMapping): YamlValue[] => {
    const list = front.get(key)
    return pyTruthy(list) && isSequence(list) ? [...list] : []
  }
  const entries = (front: YamlMapping) =>
    items(front).flatMap((item, index) => {
      const value = isMapping(item) ? read(yamlToJson(item)) : undefined
      return value === undefined ? [] : [[index, value] as const]
    })
  const waiting = (front: YamlMapping) =>
    entries(front).filter(([, value]) => waits(value))
  const settle: WaitingList<T>['settle'] = (front, indexes, mark, today) => {
    if (indexes.length === 0) return
    const list = items(front)
    for (const index of indexes)
      list[index] = new Map([...(list[index] as YamlMapping), [mark, today]])
    front.set(key, list)
  }
  return {
    items,
    entries,
    waiting,
    append: (front, added) => {
      if (added.length > 0) front.set(key, [...items(front), ...added])
    },
    settle,
    discardAll: (front, today) =>
      settle(
        front,
        waiting(front).map(([index]) => index),
        'discarded_on',
        today,
      ),
  }
}

const FAILED = 'O Feedback foi salvo. O envio ao Trakt falhou.'
const UNSURE = `O Feedback foi salvo. ${TRAKT_UNSURE}`

/** The warning for a title Trakt does not know. */
export const unknownToTrakt = (title: string) =>
  `O Trakt não encontrou ${title}; ele ficou fora do envio.`

interface Seen {
  readonly film: string
  readonly date: string
  readonly rating: number | null
  /** The Session's film: a viewing of its own, and not a mark of her file. */
  readonly chosen: boolean
}

/** The persisted Já vi marks live in the Pessoas' Fatos, including marks
 * from earlier versions of the Cartaz. The chosen film uses the Session date.
 * A Série de TV is no film to Trakt: its episodes go apart (#523). */
const seenForTrakt = (session: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) =>
      db.all(
        `SELECT v.pessoa AS pessoa, v.filme_id AS filme_id, v.data AS data, n.nota, 0 AS escolhido
         FROM ja_vistos v LEFT JOIN notas n ON n.fato_id = v.fato_id
         WHERE v.fonte = ? AND v.tipo IN ('nota', 'declarado') AND v.filme_id GLOB 'tt[0-9]*'
           AND NOT EXISTS (SELECT 1 FROM filmes f WHERE f.id = v.filme_id AND f.kind = 'show')
         UNION ALL
         SELECT p.pessoa, s.escolhido, s.data, r.nota, 1
         FROM sessoes s JOIN sessao_presentes p ON p.sessao = s.id
         LEFT JOIN reacoes r ON r.sessao = s.id AND r.pessoa = p.pessoa
         WHERE s.id = ? AND s.escolhido IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM filmes f WHERE f.id = s.escolhido AND f.kind = 'show')
         ORDER BY pessoa, filme_id, data`,
        `cartaz ${session}`,
        session,
      ),
    )
    const people = new Map<string, Map<string, Seen>>()
    for (const row of rows) {
      const person = text(row, 'pessoa')
      const film = text(row, 'filme_id')
      if (!/^tt\d+$/.test(film)) continue
      const films = people.get(person) ?? new Map<string, Seen>()
      const rating = numOrNull(row, 'nota') ?? films.get(film)?.rating ?? null
      const chosen =
        row['escolhido'] === 1 || (films.get(film)?.chosen ?? false)
      films.set(film, { film, date: text(row, 'data'), rating, chosen })
      people.set(person, films)
    }
    return people
  })

/** "Título (ano)" for a warning, or the IMDb id outside the catalogue. */
export const filmName = (film: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const row = yield* sqlite.read((db) =>
      db.get(
        `SELECT ${displayTitleSql('filmes')} AS titulo, ano FROM filmes WHERE id = ?`,
        film,
      ),
    )
    return row ? filmText(text(row, 'titulo'), numOrNull(row, 'ano')) : film
  })

const personName = (person: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const row = yield* sqlite.read((db) =>
      db.get('SELECT nome FROM pessoas WHERE slug = ?', person),
    )
    return row ? text(row, 'nome') : person
  })

type Sent = ReadonlyMap<string, ReadonlyMap<string, Seen>>

/** What a told Session already sent to Trakt, read before a correction
 * replaces its Feedback (#344). */
export const traktSent = (
  session: string,
): Effect.Effect<Sent, never, Sqlite> =>
  seenForTrakt(session).pipe(Effect.orElseSucceed((): Sent => new Map()))

/** What is left to send after `sent`: a film she has not had in the
 * history, and a Nota that is new or changed. Nothing is sent twice or
 * taken back (#344). */
const unsent = (
  seen: Map<string, Seen>,
  before: ReadonlyMap<string, Seen> | undefined,
) => {
  const history = [...seen.values()].filter((s) => !before?.has(s.film))
  const ratings = [...seen.values()].filter(
    (s) => s.rating !== null && before?.get(s.film)?.rating !== s.rating,
  )
  return { history, ratings }
}

type Due = ReturnType<typeof unsent>

const DAY_MS = 86_400_000

/** Whether her history there has a viewing of the film about that day: noon
 * is the Finder's, and an evening here is the next day there. */
const isThere = (plays: readonly unknown[], { film, date }: Seen) =>
  plays.some((play) => {
    const at = field(play, 'watched_at')
    return (
      field(field(field(play, 'movie'), 'ids'), 'imdb') === film &&
      typeof at === 'string' &&
      Math.abs(Date.parse(at) - Date.parse(timestamp(date))) <= DAY_MS
    )
  })

/** What is left to send when the sync of the services sends her files: only
 * the Session's film, and not a viewing her account already has. */
const besidesSync = (connection: TraktConnection, person: string, due: Due) =>
  Effect.gen(function* () {
    const chosen = {
      history: due.history.filter((s) => s.chosen),
      ratings: due.ratings.filter((s) => s.chosen),
    }
    if (chosen.history.length === 0) return chosen
    const token = yield* Effect.tryPromise({
      try: (signal) => connection.accessToken(person, signal),
      catch: () =>
        new SourceFailure({
          reason: 'não deu para ler a conexão com o Trakt',
          transient: false,
        }),
    })
    if (token === null) return { history: [], ratings: [] }
    if (token === TRAKT_REVOKED) return TRAKT_REVOKED
    const account = yield* readOwnTraktFilms(connection.clientId, token)
    if (typeof account === 'string')
      return yield* new SourceFailure({
        reason: 'o Trakt não deu o histórico',
        transient: false,
      })
    const lately = yield* playedLately(person, 'trakt')
    const history = chosen.history.filter(
      (s) => !lately.has(s.film) && !isThere(account.history, s),
    )
    // It may be in what did not come: sent again, it would be there twice.
    if (history.length > 0 && !account.whole)
      return yield* new SourceFailure({
        reason: 'o Trakt não deu o histórico inteiro',
        transient: false,
      })
    return { ...chosen, history }
  })

/** Sends what is due of a Pessoa; the films Trakt does not know go into
 * `missing`. False when Trakt refused her grant. */
const sendSeen = (
  connection: TraktConnection,
  person: string,
  all: Due,
  missing: Set<string>,
) =>
  Effect.gen(function* () {
    const due = syncsAll(connection)
      ? yield* besidesSync(connection, person, all)
      : all
    if (due === TRAKT_REVOKED) return false
    const history = due.history.map(({ film, date }) => ({
      ids: { imdb: film },
      watched_at: timestamp(date),
    }))
    if (history.length > 0) {
      yield* noPlayOnTheWay(person, 'trakt')
      const out = yield* sendingPlays(
        person,
        'trakt',
        due.history.map(({ film }) => film),
        writeTrakt('history', { movies: history }, connection, person),
      )
      if (out === null) return true
      if (out === TRAKT_REVOKED) return false
      for (const film of out) missing.add(film)
    }
    const ratings = due.ratings.flatMap(({ film, date, rating }) =>
      rating === null || missing.has(film)
        ? []
        : [
            {
              ids: { imdb: film },
              rating: Math.round(rating * 2),
              rated_at: timestamp(date),
            },
          ],
    )
    if (ratings.length === 0) return true
    const rated = yield* writeTrakt(
      'ratings',
      { movies: ratings },
      connection,
      person,
    )
    if (rated === TRAKT_REVOKED) return history.length > 0
    for (const film of rated ?? []) missing.add(film)
    return true
  })

/** Called after the Feedback and its commit; returns its warnings. A film
 * Trakt does not know is left out with a warning, and the rest goes. A
 * refused grant warns and skips that Pessoa. A failed source is done for
 * this run. After a correction, `sent` is what the Session had sent, and
 * only the difference goes. */
export const syncTraktFeedback = (session: string, sent: Sent | null = null) =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (!connection) return [] as ReadonlyArray<string>
    const missing = new Set<string>()
    return yield* guardTraktSend(
      FAILED,
      (warnings) =>
        Effect.gen(function* () {
          for (const [person, seen] of yield* seenForTrakt(session)) {
            const due =
              sent === null
                ? { history: [...seen.values()], ratings: [...seen.values()] }
                : unsent(seen, sent.get(person))
            if (due.history.length === 0 && due.ratings.length === 0) continue
            const taken = yield* alone(
              person,
              connection,
              sendSeen(connection, person, due, missing),
            )
            if (!taken)
              warnings.push(traktRevokedWarning(yield* personName(person)))
          }
          for (const film of missing)
            warnings.push(unknownToTrakt(yield* filmName(film)))
          return warnings
        }),
      UNSURE,
    )
  })

// A Session another Conta still sees, after a Presente deleted her Conta (#606): she stays as "Pessoa excluída"
// under a slug of her own in the Session (`pessoa-excluida`, `pessoa-excluida-2`...), so the Presentes keep their
// number, and everything she said goes: each entry of a list with her as `person` (her reactions, Votos, replies,
// group picks), her Evidence in the body, and her name wherever the text has it. An open Session goes on without
// her: she leaves its current Presentes, so a redo does not look for her.

export { DELETED_SLUG }

/** The name the Cartaz gives a Presente the database does not know. */
export const presenteName = (
  slug: string,
  names: ReadonlyMap<string, string>,
): string => names.get(slug) ?? (isDeletedSlug(slug) ? DELETED_NAME : slug)

/** A Pessoa that went, as the Session names her. */
export interface Gone {
  readonly slug: string
  readonly name: string
}

/** Fields whose text is a film's or an entity's, never a Pessoa's. */
const NOT_SCRUBBED = new Set(['id', 'title', 'name', 'film'])

const strings = (value: YamlValue, into: Set<string>): Set<string> => {
  if (typeof value === 'string') into.add(value)
  else if (isSequence(value)) for (const v of value) strings(v, into)
  else if (isMapping(value))
    for (const [k, v] of value) {
      into.add(k)
      strings(v, into)
    }
  return into
}

/** Her block in the body's Recomendação: `   - Ana` and the lines under
 * it. */
const dropBlocks = (body: string, names: ReadonlySet<string>): string => {
  const out: string[] = []
  let under: number | null = null
  for (const line of body.split('\n')) {
    const indent = line.length - line.trimStart().length
    if (under !== null && line.trim() !== '' && indent > under) continue
    under = null
    const item = /^(\s*)- (.+)$/u.exec(line)
    if (item !== null && names.has(item[2] ?? '')) {
      under = (item[1] ?? '').length
      continue
    }
    out.push(line)
  }
  return out.join('\n')
}

/** The Session without the Pessoas that went. */
export const anonymiseSession = (
  front: YamlMapping,
  body: string,
  gone: readonly Gone[],
): { readonly front: YamlMapping; readonly body: string } => {
  const taken = strings(front, new Set())
  const slugs = new Map<string, string>()
  for (const person of gone) {
    if (!taken.has(person.slug)) continue
    let n = 1
    let slug = DELETED_SLUG
    while (taken.has(slug)) slug = `${DELETED_SLUG}-${++n}`
    taken.add(slug)
    slugs.set(person.slug, slug)
  }
  const names = gone.map((p) => p.name)
  const walk = (value: YamlValue, key: string | null): YamlValue => {
    if (typeof value === 'string') {
      const slug = slugs.get(value)
      if (slug !== undefined) return slug
      return key !== null && NOT_SCRUBBED.has(key)
        ? value
        : scrubWords(value, names)
    }
    if (isSequence(value))
      return value
        .filter((item) => {
          const person = isMapping(item) ? item.get('person') : undefined
          return !(typeof person === 'string' && slugs.has(person))
        })
        .map((item) => walk(item, key))
    if (isMapping(value))
      return new Map(
        [...value].map(([k, v]) => [slugs.get(k) ?? k, walk(v, k)]),
      )
    return value
  }
  const next = new Map(walk(front, null) as YamlMapping)
  const attendees = next.get('attendees')
  if (!pyTruthy(next.get('feedback') ?? null) && isSequence(attendees))
    next.set(
      'attendees',
      attendees.filter(
        (slug) => typeof slug !== 'string' || !isDeletedSlug(slug),
      ),
    )
  return {
    front: next,
    body: scrubWords(dropBlocks(body, new Set(names)), names),
  }
}
