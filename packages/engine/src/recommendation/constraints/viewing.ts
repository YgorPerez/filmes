import { Effect } from 'effect'
import { SEEN_AGAINST } from '../../people/rewatch.ts'
import { text } from '../../sqlite/row.ts'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
  drop,
  type Verdict,
} from '../constraints.ts'
import { WANTED } from '../signals/lists.ts'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { guessStrength } from '../../evidence/ruler.ts'
import { readCollection } from '../../households/collection-file.ts'
import { Environment } from '../../runtime/Environment.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Run } from '../../runtime/Run.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import {
  sameServiceIds,
  type WatchProviders,
} from '../../sources/WatchProviders.ts'
import { pyStrip } from '../../compat/text.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../../data/yaml.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { currentVersion, readSession, shownFilms } from '../../sessions/file.ts'
import { gesturedFilms } from '../../sessions/seen-gestures.ts'

// Só filmes que ninguém viu [unseen]: the film some Presente has seen is
// out (`restricoes/sem_ja_visto.py`). On by default in every Sessão and
// Prateleira (#996): a Sessão's request without `unseen` gets it, and only
// `unseen: false` turns it off, and then a seen film competes with no
// penalty, since a Já visto weighs nothing (#996). A film the Presente would
// rewatch stays (#401).
//
// The default is not stored, as the Série na ordem's (#165): a version
// stores `{name: unseen, off: true}` when it is off, and a refazer keeps
// that. A Session stored before #996 with `{name: unseen}` reads as on.
// Outside a Session (`recommend` alone, the `evaluate`) nothing turns it on.

export interface UnseenRequest {
  /** "Só filmes que ninguém viu": `false` turns the Sessão's default off. */
  readonly unseen?: boolean
}

/** Whether a stored `unseen` is the one turned off. */
export const unseenOff = (stored: StoredConstraint | undefined): boolean =>
  (stored as (StoredConstraint & { off?: unknown }) | undefined)?.off === true

const on: Constraint = {
  name: 'unseen',
  toJson: () => ({}),
  stored: () => ({ name: 'unseen' }),
  unstored: true,
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const rows = yield* context.db.all(
        `SELECT filme_id FROM ${SEEN_AGAINST} WHERE pessoa IN (${context.attendees.map(() => '?').join(', ')}) ORDER BY filme_id`,
        ...context.attendees,
      )
      const seen = new Set(rows.map((row) => text(row, 'filme_id')))
      return new Map(
        [...films.keys()]
          .filter((id) => !seen.has(id))
          .map((id) => [id, pass()]),
      )
    }),
}

/** Turned off: every film passes, and the version stores that it is off. */
const off: Constraint = {
  name: 'unseen',
  toJson: () => ({ off: true }),
  stored: () => ({ name: 'unseen', off: true }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
}

export const unseenModule: ConstraintModule<UnseenRequest> = {
  name: 'unseen',
  read: (request) =>
    Effect.succeed(
      request.unseen === true ? on : request.unseen === false ? off : undefined,
    ),
  label: (stored) => (unseenOff(stored) ? 'já vistos também' : 'ninguém viu'),
  inherit: (request, stored) =>
    request.unseen !== undefined
      ? request
      : { ...request, unseen: !unseenOff(stored) },
}

// Só das listas [watchlist_only]: "das nossas listas", "da watchlist"
// (#504). Only the film on some Presente's current Watchlist stays: the
// list of her latest import that has one, less the films she has seen, as
// the Watchlist signal reads it. A film she saw stays while it is on
// another Presente's list. In a Session of a Casa, a film on the Lista da
// Casa (#502) stays too. The card already says whose list it is on (the
// Watchlist Evidence), so the Restrição adds no line. Stored in the
// version and brought back by a redo; it never relaxes.

export interface WatchlistOnlyRequest {
  /** Only films on some Presente's watchlist. */
  readonly watchlistOnly?: boolean
}

const watchlistOnly: Constraint = {
  name: 'watchlist_only',
  toJson: () => ({}),
  stored: () => ({ name: 'watchlist_only' }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const rows = yield* context.db.all(
        `SELECT DISTINCT w.filme_id ${WANTED} AND w.pessoa IN (${context.attendees.map(() => '?').join(', ')})`,
        ...context.attendees,
      )
      const wanted = new Set([
        ...rows.map((row) => text(row, 'filme_id')),
        ...(context.householdFilms ?? []),
      ])
      return new Map(
        [...films.keys()]
          .filter((id) => wanted.has(id))
          .map((id) => [id, pass()]),
      )
    }),
}

export const watchlistOnlyModule: ConstraintModule<WatchlistOnlyRequest> = {
  name: 'watchlist_only',
  read: (request) =>
    Effect.succeed(request.watchlistOnly ? watchlistOnly : undefined),
  label: () => 'só das listas',
}

// Só o que temos [only_ours] (#496): only a film the group can watch on one
// of its services stays. A film passes when TMDB's Brazilian offers
// (`results.BR`, JustWatch's data) have one of the services as a
// subscription (`flatrate`), free or with ads; rent and buy do not count.
// A film TMDB does not know, one with no Brazilian offer and one past the
// Restrição's own reach (`[watch_providers] reach`, wider than
// `on_demand_reach`: the answers are cheap and cached) cannot be confirmed
// and are out. Without the TMDB key the Restrição does not apply, with a
// warning. A refazer keeps the services the version stored (`inherit`)
// unless it names others; `services: []` turns it off. With no `services`
// ("só o que temos" read with no Casa yet), the caller has the Casa's to
// put in: alone, it asks for nothing new. It never relaxes.
//
// With a Casa (`household`, #656), a film in its Coleção passes too, with
// the line "na coleção da Casa" and no TMDB asked; with no services, only
// the Coleção stays, and the TMDB key is not needed. A Session from a Casa
// fills it in (`sessions/household-collection.ts`).

export interface OnlyOursRequest {
  /** The services (TMDB provider ids) the group has; empty turns off the
   * one a refazer would bring, and none left out means "the Casa's", for
   * the caller to fill in. */
  readonly onlyOurs?: {
    readonly services?: ReadonlyArray<number>
    /** The Casa (slug) whose Coleção counts too (#656). */
    readonly household?: string
  }
}

/** The Cartaz's top and the Leitura do pedido say this. */
export const ONLY_OURS_LABEL = 'só no que vocês têm'

const WITHOUT_KEY =
  'Só o que temos não vale nesta Recomendação: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

/** Whether one of `services` offers the film to watch without paying for
 * it alone: by subscription, free or with ads. */
const onOurs = (
  offers: WatchProviders | null,
  services: ReadonlySet<number>,
): boolean =>
  offers !== null &&
  [...offers.flatrate, ...offers.free, ...offers.ads].some((offer) =>
    services.has(offer.id),
  )

/** The line of a film the Casa owns (#656): no Fato, no utility. The
 * Session keeps it with the film for the Cartaz (`sessions/open.ts`). */
export const IN_COLLECTION = 'na coleção da Casa'

const inCollection = (filmId: string) =>
  makeEvidence({
    person: null,
    filmId,
    text: IN_COLLECTION,
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
    countsAsFact: false,
  })

const onlyOurs = (
  services: ReadonlyArray<number>,
  household: string | undefined,
): Constraint => {
  let ours: ReadonlySet<number> = new Set(services)
  const asked = {
    services: [...services],
    ...(household !== undefined && { household }),
  }
  return {
    name: 'only_ours',
    toJson: () => asked,
    stored: () => ({ name: 'only_ours', ...asked }),
    result: () => ({}),
    reach: (weights) => weights.watch_providers.reach,
    evaluate: (_, films) =>
      Effect.gen(function* () {
        const owned = new Set(
          household === undefined
            ? []
            : (yield* readCollection(household)).map((f) => f.film),
        )
        const { sourceKeys } = yield* Environment
        const keyless = sourceKeys.FILMES_TMDB_CHAVE === undefined
        if (keyless && services.length > 0)
          yield* (yield* Run).warn(WITHOUT_KEY)
        if (!keyless && services.length > 0) {
          // A service under another TMDB id is the same service (#1186).
          const known = yield* (yield* Tmdb).streamingServices
          if (known !== null) ours = sameServiceIds(known, new Set(services))
        }
        const rest: Verdict =
          services.length === 0 ? drop() : keyless ? pass() : 'pending'
        return new Map(
          [...films.keys()].map((id) => [
            id,
            owned.has(id) ? pass([inCollection(id)]) : rest,
          ]),
        )
      }),
    resolve: (_, film, consult) =>
      Effect.gen(function* () {
        if (!consult) return drop()
        const offers = yield* (yield* Tmdb).watchProviders(film.id)
        return onOurs(offers, ours) ? pass() : drop()
      }),
  }
}

const storedServices = (stored: StoredConstraint): number[] => {
  const services = stored['services']
  return Array.isArray(services) ? services.map(Number) : []
}

const storedHousehold = (stored: StoredConstraint) => {
  const household = stored['household']
  return typeof household === 'string' && household !== '' ? { household } : {}
}

export const onlyOursModule: ConstraintModule<OnlyOursRequest> = {
  name: 'only_ours',
  read: ({ onlyOurs: asked }) =>
    Effect.gen(function* () {
      const services = asked?.services ?? []
      const household = asked?.household
      if (services.length === 0 && household === undefined) return undefined
      if (
        household !== undefined &&
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(household)
      )
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: household é o slug de uma Casa',
        )
      if (!services.every((id) => Number.isSafeInteger(id) && id > 0))
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: cada serviço é o id de um provedor do TMDB',
        )
      return onlyOurs([...new Set(services)], household)
    }),
  label: () => ONLY_OURS_LABEL,
  inherit: (request, stored) =>
    request.onlyOurs?.services !== undefined || stored === undefined
      ? request
      : {
          ...request,
          onlyOurs: {
            services: storedServices(stored),
            ...storedHousehold(stored),
          },
        },
}

// Fora da Sessão [out_of_session]: on a refazer of an open Session
// (`session`), the film the Dono swapped in some version of it and the one
// some Presente marked Já vi in it are out (`restricoes/fora_da_sessao.py`,
// #66, the Dono's decision of 2026-11-24, which drops #57's no repeat).
//
// It turns on by itself with `session`, with or without `keep` or `swap`.
// The rest of what the Session already showed may come back. A kept film
// (`keep`, #59) that was on the current screen does not leave through here:
// the Dono asked for it to stay. Other Sessions do not count, and a Já visto
// from outside the Session only weighs against.
//
// - Swapped: each version's `swapped`. `cartaz responder` writes the
//   Cartaz's Trocar there; the refazer writes, in the version that leaves,
//   the films of `swap` (the chat's "outras opções") and, with `keep`, what
//   did not stay of its screen (the Dono chose what stayed; he swapped the
//   rest), even when no kept film survives. A refazer with neither `keep`
//   nor `swap` swaps nothing. An old version, from before the refazer wrote
//   `swapped`, counts by its `dropped` with cause `swapped` when it had kept
//   films.
// - Já vi: the film a version showed and that a Presente of the Session, of
//   now or of some version, has seen since that version's date (the
//   Cartaz's Já vi, or a Já visto recorded during the Session), and the
//   film a Presente gave a Vi e gostei / Vi e não gostei on the swipe,
//   even while it waits for the Dono's yes (#378). A Já vi, mas reveria
//   is no Já vi here: the film stays (#401).

export interface OutOfSessionRequest {
  /** The Session being redone (`--sessao`). */
  readonly session?: string | null
  /** `--manter`: the previous version's films that stay at their number;
   * an item may hold several separated by commas. */
  readonly keep?: ReadonlyArray<string>
  /** `--trocar`: films recorded as swapped before the refazer (the chat's
   * "outras opções"); an item may hold several separated by commas. */
  readonly swap?: ReadonlyArray<string>
}

/** The ids of `--manter`/`--trocar`, in order, commas accepted, no
 * repeats (`_ids`). */
export const requestIds = (
  items: ReadonlyArray<string> | undefined,
): string[] => [
  ...new Set(
    (items ?? [])
      .flatMap((item) => item.split(','))
      .map(pyStrip)
      .filter((id) => id !== ''),
  ),
]

const idsOf = (value: YamlValue | undefined): string[] =>
  pyTruthy(value) && isSequence(value) ? value.map((id) => pyStrValue(id)) : []

/** What the Dono swapped in the current version: the Cartaz's Trocar,
 * `swap` and, with `keep`, what does not stay of its screen. The refazer
 * writes this in the version that leaves (`trocados_agora`). */
export const swappedNow = (
  version: YamlMapping,
  keep: ReadonlyArray<string>,
  swap: ReadonlyArray<string>,
): Set<string> => {
  const now = new Set([...idsOf(version.get('swapped')), ...swap])
  if (keep.length > 0)
    for (const film of shownFilms(version))
      if (!keep.includes(film.id)) now.add(film.id)
  return now
}

/** Every version's swapped films (`_trocados`). */
const swappedIn = (versions: ReadonlyArray<YamlMapping>): Set<string> => {
  const swapped = new Set<string>()
  for (const version of versions) {
    for (const id of idsOf(version.get('swapped'))) swapped.add(id)
    // A version from before the refazer wrote `swapped`.
    if (pyTruthy(version.get('kept'))) {
      const dropped = version.get('dropped')
      if (pyTruthy(dropped) && isSequence(dropped))
        for (const item of dropped)
          if (isMapping(item) && item.get('cause') === 'swapped')
            swapped.add(pyStrValue(item.get('id') ?? null))
    }
  }
  return swapped
}

/** The film the Session showed and some Presente of it, of now or of some
 * version, has seen since the version that showed it (`_vistos`). */
const seenIn = (
  db: Connection,
  versions: ReadonlyArray<YamlMapping>,
  now: ReadonlyArray<string>,
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const seen = new Set<string>()
    const everyone = new Set(now)
    for (const version of versions) {
      const attendees = yamlToJson(version.get('attendees') ?? null)
      if (Array.isArray(attendees))
        for (const p of attendees) everyone.add(String(p))
    }
    const people = [...everyone].sort()
    for (const version of versions) {
      const shown = shownFilms(version).map((f) => f.id)
      if (shown.length === 0) continue
      const rows = yield* db.all(
        `SELECT DISTINCT filme_id FROM ${SEEN_AGAINST} WHERE data >= ? ` +
          `AND filme_id IN (${shown.map(() => '?').join(', ')}) AND pessoa IN (${people.map(() => '?').join(', ')}) ` +
          'ORDER BY filme_id',
        pyStrValue(version.get('date') ?? null),
        ...shown,
        ...people,
      )
      for (const row of rows) seen.add(text(row, 'filme_id'))
    }
    return seen
  })

const outOfSession = (
  session: string,
  keep: ReadonlyArray<string>,
  swap: ReadonlyArray<string>,
): Constraint => ({
  name: 'out_of_session',
  toJson: () => ({}),
  stored: () => ({ name: 'out_of_session' }),
  result: (drops) => ({
    swapped: drops.get('swapped') ?? 0,
    seen: drops.get('seen') ?? 0,
  }),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const { frontmatter: front } = yield* readSession(session)
      const earlier = front.get('versions')
      const versions = [
        ...(pyTruthy(earlier) && isSequence(earlier)
          ? earlier.filter(isMapping)
          : []),
        currentVersion(front),
      ]
      const current = versions.at(-1) ?? currentVersion(front)
      const onScreen = new Set(shownFilms(current).map((f) => f.id))
      const kept = new Set(keep.filter((id) => onScreen.has(id)))
      const swapped = swappedIn(versions)
      for (const id of swappedNow(current, keep, swap)) swapped.add(id)
      const seen = yield* seenIn(context.db, versions, context.attendees)
      for (const id of gesturedFilms(front).keys()) seen.add(id)
      return new Map(
        [...films.keys()].map((id): [string, Verdict] => [
          id,
          kept.has(id)
            ? pass()
            : seen.has(id)
              ? drop('seen')
              : swapped.has(id)
                ? drop('swapped')
                : pass(),
        ]),
      )
    }),
})

export const outOfSessionModule: ConstraintModule<OutOfSessionRequest> = {
  name: 'out_of_session',
  read: (request) =>
    Effect.gen(function* () {
      const swap = requestIds(request.swap)
      if (swap.length > 0 && !request.session)
        return yield* engineError(
          'invalid_usage',
          '--trocar só vale com --sessao: são filmes que a Sessão mostrou',
        )
      return request.session
        ? outOfSession(request.session, requestIds(request.keep), swap)
        : undefined
    }),
  label: () => 'nada trocado nem já visto nesta Sessão',
}
