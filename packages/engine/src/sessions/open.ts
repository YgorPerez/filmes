// `recomendar` opens a Session; `sessoes-abertas` lists the open ones
// (`sessao/__init__.py` `abrir` and `abertas`, `comandos/recomendar.py`).
//
// Opening writes `sessions/<id>.md` with no Feedback yet, syncs its rows in
// the same transaction, and commits it to filmes-dados (`DataStore`),
// signed by the request's Dono. The id is the date and the Presentes other
// than the Dono (the Dono alone when there is no one else).

import {
  additionsOf,
  earlierFilmsOf,
  starsOf,
  type EarlierFilm,
} from './history.ts'
import { existsSync } from 'node:fs'
import { Clock, Effect } from 'effect'
import { brTitlesOf, displayTitlesOf } from '../catalog/title.ts'
import { Environment } from '../runtime/Environment.ts'
import { compareTuple, type PyOrderable } from '../compat/compare.ts'
import { pyFloat, pyInt } from '../compat/fact-id.ts'
import {
  authorOf,
  DataStore,
  ENGINE_AUTHOR,
  type Author,
} from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { readPersonBySlug } from '../people/people.ts'
import type {
  Constraint,
  StoredConstraint,
} from '../recommendation/constraints.ts'
import {
  askedConstraintLabel,
  storedConstraints,
} from '../recommendation/constraints/index.ts'
import type { TitleKind } from '../recommendation/candidates.ts'
import {
  isEmpty,
  type UsedSettings,
} from '../recommendation/choice-settings.ts'
import type { Panel } from '../recommendation/panel.ts'
import { filmReason } from '../recommendation/reason.ts'
import type {
  Recommendation,
  RecommendRequest,
} from '../recommendation/recommend.ts'
import { CRITICS_TABLE } from '../recommendation/critics.ts'
import { NOMINATION_SOURCE } from '../recommendation/nomination.ts'
import { IN_COLLECTION } from '../recommendation/constraints/only-ours.ts'
import { AWARDS_TABLE } from '../recommendation/signals/awards.ts'
import { canSeeSession } from '../people/visibility.ts'
import { CURATED_LISTS_TABLE } from '../recommendation/signals/curated-lists.ts'
import { HOUSEHOLD_LIST_TABLE } from '../recommendation/signals/household-list.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import { Today } from '../runtime/Today.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  sessionHousehold,
  type SessionHousehold,
} from '../households/households.ts'
import { syncSession } from './database.ts'
import {
  currentVersion,
  isOpen,
  newSessionId,
  readAnySession,
  sessionBody,
  sessionIds,
  sessionRelative,
  storedTonight,
  writeSession,
} from './file.ts'
import { newJoinCode } from './join-code.ts'
import { sessionOrder } from './order.ts'
import type { Shortfall } from './shortfall.ts'

/** Where a result names a Session: its id, its file in filmes-dados and
 * the version the result is. */
export interface SessionRef {
  readonly id: string
  readonly file: string
  readonly version: number
}

/** `recomendar`'s request: the Recomendação's, and the Dono's words. */
export interface RecommendSessionRequest extends RecommendRequest {
  /** The request as the Dono said it, kept in the Session. */
  readonly request?: string | null
  /** Comments from the Cartaz reply that triggered this redo. */
  readonly refillComments?: ReadonlyArray<string>
  /** A Presente nominates a film for the open Session (#506): it enters
   * after the Mantidos, or the redo is refused with the reason. */
  readonly nominate?: { readonly person: string; readonly film: string }
  /** A new Session started from a Casa (#489), by slug or name: its
   * members are the Presentes when `attendees` is empty, each of its
   * defaults fills the field the request leaves out, and the Session
   * records it (`household:`). */
  readonly household?: string
  /** The request already carries the Casa's members and defaults as the
   * Dono left them (the app's form, filled by the Casa's chip): the Casa
   * is only recorded. */
  readonly householdFilled?: boolean
  /** Films a tag Restrição took out that the Dono brings back (#538): on a
   * refazer they join the Exceções and come in after the screen's films,
   * one place more each. */
  readonly bringBack?: ReadonlyArray<string>
}

export interface SessionRecommendation extends Recommendation {
  readonly session: SessionRef
  /** Fewer films passed than asked, or a Restrição was relaxed (#357);
   * absent when the list is full. */
  readonly shortfall?: Shortfall
  /** The open repeated a Session it returns instead of opening another
   * (#547); absent when the Session is new or redone. */
  readonly reused?: true
}

/** A value of the result as YAML: an integer is an int (positions,
 * counts); the fields copied here hold no float that is a whole number. */
const toYaml = (value: unknown): YamlValue => {
  if (value === undefined || value === null) return null
  if (typeof value === 'number')
    return Number.isInteger(value) ? pyInt(value) : pyFloat(value)
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map(toYaml)
  return new Map(
    Object.entries(value as Record<string, unknown>)
      .filter(([, inner]) => inner !== undefined)
      .map(([key, inner]) => [key, toYaml(inner)]),
  )
}

/** The request's context, as the Session keeps it (`_contexto`): the
 * request, the duration, the accepted Climas, the other Restrições, the
 * Painel's steps off the default and `kind: show` on a Session of Séries de
 * TV (#512; films write none). */
export const sessionContext = (
  request: string | null,
  moods: ReadonlyArray<string>,
  constraints: ReadonlyArray<Constraint>,
  kind: TitleKind = 'film',
  panel?: Panel,
  settings?: UsedSettings,
): YamlValue => {
  const duration = constraints.find((c) => c.name === 'duration')
  const maxDuration = duration?.toJson()['maxMinutes'] ?? null
  return toYaml({
    request,
    max_duration: maxDuration,
    moods,
    constraints: storedConstraints(constraints),
    ...(kind === 'show' && { kind }),
    // Only the steps off the default (#481), and nothing when all are.
    panel:
      panel !== undefined && Object.keys(panel).length > 0 ? panel : undefined,
    // Como o app escolhe (#1000): the merged values the list used and each
    // Presente's elo weights (#1300), off the default; nothing when every
    // Presente is at the default.
    settings:
      settings !== undefined && !isEmpty(settings) ? settings : undefined,
  })
}

/** `{ utility }` with the Presentes whose utility is known, or nothing. */
const knownUtility = (
  utility: Readonly<Record<string, number | null>>,
): { utility?: Record<string, number> } => {
  const known = Object.entries(utility).filter(
    (entry): entry is [string, number] => entry[1] !== null,
  )
  return known.length > 0 ? { utility: Object.fromEntries(known) } : {}
}

/** The kind a Session's context keeps: films unless it says `show`. */
export const storedKind = (context: YamlValue | undefined): TitleKind =>
  isMapping(context) && context.get('kind') === 'show' ? 'show' : 'film'

function storedFilmLines(
  f: Omit<SessionRecommendation, 'session'>['films'][number],
) {
  const awards = f.filmLines
    .filter((line) => line.factId?.startsWith(`${AWARDS_TABLE}:`))
    .map((line) => line.text)
  const curatedLists = f.filmLines
    .filter((line) => line.factId?.startsWith(`${CURATED_LISTS_TABLE}:`))
    .map((line) => line.text)
  const critics = f.filmLines
    .filter((line) => line.factId?.startsWith(`${CRITICS_TABLE}:`))
    .map((line) => line.text)
  // "na lista da Casa (Iara pôs)" (#502), as the Cartaz shows it.
  const householdList = f.filmLines.find((line) =>
    line.factId?.startsWith(`${HOUSEHOLD_LIST_TABLE}:`),
  )?.text
  // "indicado por Teo" (#506), as the Cartaz shows it.
  const nomination = f.filmLines.find(
    (line) => line.source === NOMINATION_SOURCE,
  )?.text
  // "na coleção da Casa" (#656), from Só o que temos.
  const collection = f.filmLines.some(
    (line) => line.person === null && line.text === IN_COLLECTION,
  )
  return {
    ...(awards.length > 0 && { awards }),
    ...(curatedLists.length > 0 && { curated_lists: curatedLists }),
    ...(critics.length > 0 && { critics }),
    ...(nomination !== undefined && { nomination }),
    ...(householdList !== undefined && {
      household_list: householdList,
    }),
    ...(collection && { collection: IN_COLLECTION }),
  }
}

/** The frontmatter fields that change when the Recomendação is redone
 * (`_campos_da_recomendacao`). Each film keeps its Motivo [reason] (#183),
 * which the Cartaz groups by: the body has no sign to find it again. */
export const recommendationFields = (
  recommendation: Omit<SessionRecommendation, 'session'>,
  context: YamlValue,
): ReadonlyArray<readonly [string, YamlValue]> => {
  const fields: Array<readonly [string, YamlValue]> = [
    ['attendees', toYaml(recommendation.attendees)],
    ['context', context],
    ['rule', toYaml(recommendation.rule)],
    [
      'recommendation',
      toYaml(
        recommendation.films.map((f) => {
          return {
            position: f.position,
            id: f.id,
            // The title every screen shows, Brazilian first (#470); a
            // Session written before it has the Catálogo's here and the
            // Portuguese one in `title_pt`.
            title: f.title,
            ...(f.originalTitle !== null && {
              original_title: f.originalTitle,
            }),
            ...('new' in f && { new: f.new }),
            ...(f.bet && { bet: true }),
            ...(f.cautiousBet && { cautious_bet: true }),
            ...storedFilmLines(f),
            // The Nota prevista the Cartaz shows (#175), kept with the
            // version so an old version's Cartaz does not move when the
            // neighbours do. Only the calibrated value (#210).
            ...(f.predictedRating && {
              predicted_rating: Object.fromEntries(
                Object.entries(f.predictedRating).map(
                  ([person, { value, raters, deviation, residual }]) => [
                    person,
                    {
                      value,
                      raters,
                      deviation,
                      // How far her Calibração misses her (#1723); a
                      // version of before has none, and reads 0.
                      ...(residual > 0 && { residual }),
                    },
                  ],
                ),
              ),
            }),
            // Each Presente's utility, for Puxou a escolha (#612) when no
            // Ordem put the chosen film first. Unknown ones stay out.
            ...knownUtility(f.utility),
            reason: filmReason(f.evidence),
          }
        }),
      ),
    ],
  ]
  // Regenerating with kept films (#59): what stayed and what left, and why.
  // A short list, or a relaxed one (#357), says so in its version.
  // What a tag Restrição took out of the top (#537).
  for (const field of ['kept', 'dropped', 'shortfall', 'removed'])
    if (field in recommendation)
      fields.push([
        field,
        toYaml((recommendation as unknown as Record<string, unknown>)[field]),
      ])
  // Its warnings, for the Cartaz's strip (#550).
  if (recommendation.warnings.length > 0)
    fields.push(['warnings', toYaml(recommendation.warnings)])
  return fields
}

/** The Donos in the database, by slug. */
const databaseOwners = (db: Connection) =>
  Effect.map(
    db.all('SELECT slug FROM pessoas WHERE dono = 1 ORDER BY slug'),
    (rows) => rows.map((row) => String(row['slug'])),
  )

/** The request's Donos: the logged-in Pessoa, or every Pessoa with
 * `dono = 1` (Python's list; the first one is the Session's Dono). */
export const requestOwners = (
  db: Connection,
): Effect.Effect<ReadonlyArray<string>, SqliteError> =>
  Effect.flatMap(Owner, (owner) =>
    owner !== null ? Effect.succeed([owner]) : databaseOwners(db),
  )

/** The Presentes a new Session's id names: all but the Dono, or all when
 * she is alone. */
const idParts = (
  attendees: ReadonlyArray<string>,
  owners: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const others = attendees.filter((p) => !owners.includes(p))
  return others.length > 0 ? others : attendees
}

/** The id a new Session of these Presentes gets today, if no other
 * Session takes it first: the Aposta's seed (#178). */
export const nextSessionId = (
  db: Connection,
  attendees: ReadonlyArray<string>,
): Effect.Effect<string, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    return yield* newSessionId(
      today,
      idParts(attendees, yield* requestOwners(db)),
    )
  })

/** Who signs the commit: the Dono, from her file, or the engine itself
 * when there is no Dono. */
export const authorFor = (
  owner: string | undefined,
): Effect.Effect<Author, never, EngineServices> =>
  owner === undefined
    ? Effect.succeed(ENGINE_AUTHOR)
    : readPersonBySlug(owner).pipe(
        Effect.map(authorOf),
        Effect.orElseSucceed(() => ENGINE_AUTHOR),
      )

/** Opens the Session of a Recomendação (`sessao.abrir`), with no Feedback
 * yet: writes its file, syncs its rows and commits it. With `reuse`, the
 * file is that open Session's, which had no version yet (#547). */
export const openSession = (
  recommendation: Recommendation,
  context: YamlValue,
  household?: string,
  reuse?: string,
): Effect.Effect<
  SessionRef,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const owners = yield* (yield* Sqlite).read(requestOwners)
    const writer = yield* DataStore
    const attendees = recommendation.attendees
    return yield* writer.transaction(
      {
        author: yield* authorFor(owners[0]),
        message: `open session ${today} (${attendees.join(', ')})`,
      },
      (db) =>
        Effect.gen(function* () {
          const names = new Map(
            (yield* db.all('SELECT slug, nome FROM pessoas ORDER BY slug')).map(
              (row) => [String(row['slug']), String(row['nome'])],
            ),
          )
          const id =
            reuse ?? (yield* newSessionId(today, idParts(attendees, owners)))
          const front = new Map<string, YamlValue>([
            ['date', today],
            ['owner', owners[0] ?? null],
            ...(household === undefined
              ? []
              : [['household', household] as const]),
            ...recommendationFields(recommendation, context),
            ['chosen', null],
            ['chosen_in_recommendation', null],
            ['feedback', null],
            // When it was opened: two Sessions of one day list by it (#346).
            [
              'opened_at',
              new Date(yield* Clock.currentTimeMillis).toISOString(),
            ],
            // Typed on `/participar` instead of the link (#646).
            ['join_code', yield* newJoinCode],
          ])
          yield* syncSession(db, id, front)
          yield* writeSession(
            id,
            front,
            sessionBody(recommendation.films, names),
          )
          return { id, file: sessionRelative(id), version: 1 }
        }),
    )
  })

/** A Session without Feedback, as `sessoes-abertas` lists it. */
export interface OpenSession {
  readonly id: string
  readonly file: string
  readonly date: string
  readonly attendees: unknown
  /** The request as the Dono said it, or null. */
  readonly request: unknown
  /** The current version's films: `{position, id, title, new?, bet?,
   * reason}`. */
  readonly recommendation: unknown
  readonly version: number
}

/** Any Session, as the app's list shows it: `OpenSession` and whether it
 * is still open, the film the Feedback chose, the Climas and the
 * Restrições of the current version (their labels, `rotulo`). */
export interface SessionSummary extends OpenSession {
  readonly open: boolean
  /** The chosen film's IMDb id, or null (open, or "não vimos nada"). */
  readonly chosen: string | null
  /** The chosen film's title: the one a version showed it with, else the
   * Catálogo's (#470); null without a chosen film or when the Catálogo
   * does not have it (#1034). */
  readonly chosenTitle: string | null
  /** The film a Dono confirmed for tonight (Hoje é este, #398), or null:
   * "Contar como foi" starts with it. */
  readonly tonight: string | null
  readonly moods: ReadonlyArray<string>
  readonly constraints: ReadonlyArray<string>
  /** What the Dono added from the Cartaz, in order (#272). */
  readonly additions: ReadonlyArray<string>
  /** The stars each film got on the Cartaz, by IMDb id (#272). */
  readonly stars: Readonly<Record<string, number>>
  /** The films of earlier versions the current one no longer has. */
  readonly earlier: ReadonlyArray<EarlierFilm>
  /** `show` for a Sessão of Séries de TV (#512). */
  readonly kind: TitleKind
  /** The Casa it started from (#489), or null. */
  readonly household: SessionHousehold | null
  /** The slug of the Dono who opened it (`owner:`), or null in a Session
   * from before #131: the home counts the ones she opened for others
   * (#1223). */
  readonly owner: string | null
  /** Open and its current version from before today (#936): the list
   * says "para contar" only from the day after, as Como foi? asks (#546). */
  readonly toTell: boolean
  /** Told only by Como foi (#1074): the form has not told it yet, so the
   * page offers Contar, not Corrigir (#1076). Absent otherwise. */
  readonly partial?: true
}

/** A Feedback that only Como foi wrote (#579), which the form has not
 * told yet (#1074). */
export const isPartial = (front: YamlMapping): boolean => {
  const feedback = front.get('feedback')
  return isMapping(feedback) && feedback.get('partial') === true
}

export const contextOf = (front: YamlMapping): YamlMapping | null => {
  const context = front.get('context')
  return pyTruthy(context) && isMapping(context) ? context : null
}

/** The labels of the Restrições a context keeps: the duration first (the
 * Session keeps it apart, in `max_duration`), then the others in their
 * order. A Restrição no module knows has no label and is left out. */
export const contextLabels = (context: YamlMapping | null): string[] => {
  if (context === null) return []
  const maxDuration = yamlToJson(context.get('max_duration') ?? null)
  const stored = yamlToJson(context.get('constraints') ?? null)
  const asked = [
    ...(typeof maxDuration === 'number'
      ? [{ name: 'duration', max_minutes: maxDuration }]
      : []),
    ...(Array.isArray(stored) ? (stored as StoredConstraint[]) : []),
  ]
  return asked.flatMap((c) => askedConstraintLabel(c) ?? [])
}

/** The slug of the Dono who opened the Session, if it says. */
const ownerOf = (front: YamlMapping): string | null => {
  const owner = front.get('owner')
  return typeof owner === 'string' && owner !== '' ? owner : null
}

const summary = (
  id: string,
  front: YamlMapping,
  household: SessionHousehold | null,
  today: string,
): SessionSummary => {
  const context = contextOf(front)
  const open = isOpen(front)
  const versionDate = pyStrValue(currentVersion(front).get('date') ?? null)
  const recommendation = front.get('recommendation')
  const moods = yamlToJson(context?.get('moods') ?? null)
  const chosen = front.get('chosen')
  return {
    id,
    file: sessionRelative(id),
    date: pyStrValue(front.get('date') ?? null),
    attendees: yamlToJson(front.get('attendees') ?? null),
    request: context ? yamlToJson(context.get('request') ?? null) : null,
    recommendation: yamlToJson(
      pyTruthy(recommendation) && isSequence(recommendation)
        ? recommendation
        : [],
    ),
    version: Number(yamlToJson(currentVersion(front).get('version') ?? null)),
    open,
    chosen: typeof chosen === 'string' ? chosen : null,
    chosenTitle: typeof chosen === 'string' ? shownTitle(front, chosen) : null,
    tonight: storedTonight(front)?.film ?? null,
    moods: Array.isArray(moods) ? moods.map(String) : [],
    constraints: contextLabels(context),
    additions: additionsOf(front),
    stars: starsOf(front),
    earlier: earlierFilmsOf(front),
    kind: storedKind(front.get('context')),
    household,
    owner: ownerOf(front),
    toTell: open && versionDate < today,
    ...(isPartial(front) && { partial: true as const }),
  }
}

/** The slug of the Casa the Session started from, if any. */
const householdOf = (front: YamlMapping): string | null => {
  const household = front.get('household')
  return typeof household === 'string' && household !== '' ? household : null
}

/** The fields `sessoes-abertas` gives, as the Python engine's. */
const openFields = (s: SessionSummary): OpenSession => ({
  id: s.id,
  file: s.file,
  date: s.date,
  attendees: s.attendees,
  request: s.request,
  recommendation: s.recommendation,
  version: s.version,
})

/** The title a version of the Session showed `film` with, if any. */
const shownTitle = (front: YamlMapping, film: string): string | null => {
  const current = yamlToJson(front.get('recommendation') ?? null)
  const shown = [
    ...(Array.isArray(current) ? current : []),
    ...earlierFilmsOf(front),
  ].find(
    (f): f is { id: string; title: string } =>
      typeof f === 'object' &&
      f !== null &&
      (f as { id?: unknown }).id === film &&
      typeof (f as { title?: unknown }).title === 'string',
  )
  return shown?.title ?? null
}

/** The sessions with the chosen film's title by the Catálogo's rule
 * (`catalog/title.ts`, #470): the Brazilian title even when a version
 * stored another (a Sessão from before #470 kept the original; #1365).
 * Without one, the title the version showed (maybe TMDB's pt-BR), then
 * the Catálogo's; a missing database or a failed read leaves the stored
 * one, or null. */
const withCatalogTitles = (sessions: SessionSummary[]) =>
  Effect.gen(function* () {
    const chosen = [
      ...new Set(
        sessions.flatMap((s) => (s.chosen === null ? [] : [s.chosen])),
      ),
    ]
    if (chosen.length === 0) return sessions
    const path = yield* (yield* Environment).path('database')
    if (!(yield* Effect.sync(() => existsSync(path)))) return sessions
    const [br, catalog] = yield* (yield* Sqlite)
      .read((db) =>
        Effect.all([brTitlesOf(db, chosen), displayTitlesOf(db, chosen)]),
      )
      .pipe(
        Effect.orElseSucceed(
          () => [new Map<string, string>(), new Map<string, string>()] as const,
        ),
      )
    return sessions.map((s) =>
      s.chosen === null
        ? s
        : {
            ...s,
            chosenTitle:
              br.get(s.chosen) ??
              s.chosenTitle ??
              catalog.get(s.chosen) ??
              null,
          },
    )
  })

/** One Session's summary, or `null` when it does not exist, was deleted, or
 * is not visible to the request's Conta. Reads only that Session's file. */
export const readSessionSummary = (
  id: string,
): Effect.Effect<SessionSummary | null, EngineError, EngineServices> =>
  Effect.gen(function* () {
    const file = yield* readAnySession(id).pipe(
      Effect.catchIf(
        (error) =>
          error.code === 'unknown_session' ||
          error.code === 'deleted_session' ||
          error.code === 'invalid_usage',
        () => Effect.succeed(null),
      ),
    )
    if (file === null || !(yield* canSeeSession(file.frontmatter))) return null
    const viewer = yield* Owner
    const today = yield* (yield* Today).date
    const front = file.frontmatter
    const slug = householdOf(front)
    const one = summary(
      id,
      front,
      slug === null ? null : yield* sessionHousehold(slug, viewer),
      today,
    )
    const [titled] = yield* withCatalogTitles([one])
    return titled ?? one
  })

/** Every Session the request's Conta sees (#516), the latest first: by date, then, on the same day, by
 * when it was opened (#346; a Session from before has no time and comes
 * after), then by id. Reads the files only. */
export const listSessions: Effect.Effect<
  { readonly sessions: ReadonlyArray<SessionSummary> },
  EngineError,
  EngineServices
> = Effect.gen(function* () {
  const list: Array<{ session: SessionSummary; key: PyOrderable[] }> = []
  const viewer = yield* Owner
  const today = yield* (yield* Today).date
  for (const id of yield* sessionIds) {
    const file = yield* readAnySession(id).pipe(
      Effect.catchIf(
        (error) => error.code === 'deleted_session',
        () => Effect.succeed(null),
      ),
    )
    if (file === null || !(yield* canSeeSession(file.frontmatter))) continue
    const front = file.frontmatter
    const slug = householdOf(front)
    const session = summary(
      id,
      front,
      slug === null ? null : yield* sessionHousehold(slug, viewer),
      today,
    )
    const [date, ...rest] = sessionOrder(session)
    const opened = front.get('opened_at')
    list.push({
      session,
      key: [date, typeof opened === 'string' ? opened : '', ...rest],
    })
  }
  // `sorted(..., reverse=True)`: stable, so equal keys keep the file order.
  const sessions = yield* withCatalogTitles(
    list
      .toSorted((a, b) => compareTuple(b.key, a.key))
      .map(({ session }) => session),
  )
  return { sessions }
})

/** The Sessions without Feedback, the latest first (`sessao.abertas`).
 * Reads the files only. */
export const openSessions: Effect.Effect<
  { readonly sessions: ReadonlyArray<OpenSession> },
  EngineError,
  EngineServices
> = Effect.map(listSessions, ({ sessions }) => ({
  sessions: sessions.filter((s) => s.open).map(openFields),
}))
