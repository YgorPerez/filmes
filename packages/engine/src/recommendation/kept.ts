import {
  makeEvidence,
  type Evidence,
  nominationStrength,
} from '../evidence/ruler.ts'
import { Effect } from 'effect'
import { thousandsDot } from '../compat/text.ts'
import { pyStrValue, yamlToJson, type YamlMapping } from '../data/yaml.ts'
import { ratingText } from '../evidence/wording.ts'
import { SEEN_AGAINST } from '../people/actions.ts'
import type {
  EngineError,
  Environment,
  Weights,
} from '../runtime/EngineError.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import {
  currentVersion,
  isCautiousBet,
  shownFilms,
  storedBets,
  type ShownFilm,
} from '../sessions/file.ts'
import { gesturedFilms } from '../sessions/facts.ts'
import type { Candidate } from './candidates.ts'
import type { Constraint, DropDetail } from './constraints.ts'
import { constraintLabel, type UnseenBefore } from './constraints/index.ts'
import { applyVetoes, LEFT_TEXT, type TagMinimums } from './vetoes.ts'
import type { DataStore } from '../data/DataStore.ts'

// Indicação [nomination] (#506, map #456): a Presente puts a film forward for the open Session. At the redo, the
// nominated film is a kept film: it takes the first free number after the Mantidos (the list grows by one when none
// is free, so no Mantido leaves for it), and the Vetos of every Presente, the Restrições and the IMDb minimum hold
// for it as for any kept film. A film already on the list keeps its number. Either way it carries the line
// "indicado por X", which is no Fato and weighs nothing. When the request asks for Climas and none backs the film
// (#937), the line says so, "indicado por X, mas não é leve", and the film still enters: the Indicação is her call.

/** The `source` of the line "indicado por X". */
export const NOMINATION_SOURCE = 'indicacao'

/** One Presente's open nomination, as the Session keeps it. */
export interface Nomination {
  readonly person: string
  readonly film: string
  /** YYYY-MM-DD. */
  readonly date: string
}

/** Film → who nominated it, in the order of `nominations`. */
export const nominatedBy = (
  nominations: ReadonlyArray<Nomination>,
): ReadonlyMap<string, ReadonlyArray<string>> => {
  const by = new Map<string, string[]>()
  for (const { person, film } of nominations)
    by.set(film, [...(by.get(film) ?? []), person])
  return by
}

/** The kept positions with each nominated film that is not kept at the
 * first free number. */
export const withNominated = (
  positions: ReadonlyMap<string, number>,
  films: Iterable<string>,
): Map<string, number> => {
  const all = new Map(positions)
  const taken = new Set(all.values())
  let next = 1
  for (const film of films) {
    if (all.has(film)) continue
    while (taken.has(next)) next++
    all.set(film, next)
    taken.add(next)
  }
  return all
}

/** "Teo", "Teo e Iara", "Teo, Iara e Rosa". */
export const nominatorNames = (list: ReadonlyArray<string>): string =>
  list.length < 2
    ? list.join('')
    : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`

/** The film line "indicado por Teo", or "indicado por Teo, mas não é
 * leve" with the Climas the film is not. */
export const nominationLine = (
  filmId: string,
  who: ReadonlyArray<string>,
  date: string,
  notMoods: string | null = null,
): Evidence =>
  makeEvidence({
    person: null,
    filmId,
    text: `indicado por ${nominatorNames(who)}${notMoods === null ? '' : `, mas não é ${notMoods}`}`,
    source: NOMINATION_SOURCE,
    date,
    strength: nominationStrength(),
    kind: 'metadata',
    factId: null,
    base: 0,
    countsAsFact: false,
  })

// Regenerating with kept films (`recomendacao/mantidos.py`, #59, the Dono's decision of 2026-11-23).
//
// On a refazer with `keep` (`--manter`), the kept films stay at the number they had in the previous version (the
// Cartaz's list, `shown`, or the Recomendação without a Cartaz) and only the free places get new films. If the new
// list is shorter than a kept film's number, the numbering closes up, in the same order, with no hole. A Restrição
// or a Veto of the redone request also removes the kept film that breaks it, and the IMDb minimum rating and votes
// hold for it as for any Candidate; new taste removes no kept film, it only changes who gets the free places.
//
// `dropped` says, for each film of the previous version that is not in the new one, the cause:
//
//     {position, id, title, cause: 'seen', people: [slugs]}
//     {position, id, title, cause: 'swapped'}
//     {position, id, title, cause: 'constraint', constraint: name, label: 'nada triste'}
//     {position, id, title, cause: 'veto', person: slug, text: 'the Veto as said'}
//     {position, id, title, cause: 'min_rating', label: 'nota 6,5 no IMDb, abaixo de 7'}
//     {position, id, title, cause: 'mood'}
//     {position, id, title, cause: 'panel'}
//
// `position` is the film's number in the previous version. `seen` holds when some Presente, of now or of the
// previous version, has a Já visto of the film dated on or after the previous version (the Cartaz's "Já vi"); an
// older Já visto was already there when the film was shown, and the drop counts as `swapped`. A Vi e gostei / Vi e
// não gostei of the swipe (#378) counts as `seen` too, even while it waits for the Dono's yes.
//
// A new Restrição that replaces the whole list (a new similar, #68) is the `constraint` cause of whoever leaves
// without being a Já vi nor swapped by the Dono (`swapped`: the Cartaz's Trocar, `swap` and what did not stay of
// `keep`).
//
// Another Clima (#179) also replaces the whole list: whoever leaves without being a Já vi nor swapped by the Dono
// has the `mood` cause. It stays eligible: the Clima only pulls the order, and the film fell below the cut. Another
// Painel (#481) too, with the `panel` cause.
//
// The film that comes back from the previous version does not get the "novo" mark, kept or not.

/** What a refazer carries into the ranking (Python's `Regerar`). */
export interface Regenerate {
  /** The previous version's films, as the Dono saw them. */
  readonly previous: ReadonlyArray<ShownFilm>
  /** The previous version's date, YYYY-MM-DD. */
  readonly date: string
  /** Film → position, only of the kept films that were in the previous
   * version, in the order asked. */
  readonly positions: ReadonlyMap<string, number>
  /** The previous version's Presentes. */
  readonly attendees: ReadonlyArray<string>
  /** What the Dono swapped from the previous version. */
  readonly swapped: ReadonlySet<string>
  /** The new Restrição that replaces the whole list, if any. */
  readonly replacing: Constraint | undefined
  /** The request asks for other Climas than the previous version's, which
   * also replaces the whole list. */
  readonly newMood: boolean
  /** The request asks for another Painel than the previous version's
   * (#481), which also replaces the whole list. */
  readonly newPanel: boolean
  /** Film → who gave it a Vi e gostei / Vi e não gostei in the Session
   * (#378), waiting or not: a Já vi as the Cartaz's. */
  readonly gestured: ReadonlyMap<string, ReadonlyArray<string>>
  /** The previous version's Apostas (#178, #488). */
  readonly bets?: ReadonlyArray<string>
  /** Those of them the Histórico de apostas made cautious. */
  readonly cautiousBets?: ReadonlyArray<string>
  /** Nominated film → who nominated it (#506). Each one is kept: in
   * `positions`, at its number or the first free one. */
  readonly nominated?: ReadonlyMap<string, ReadonlyArray<string>>
}

/** Why a film of the previous version left (an item of `dropped`, without
 * the film). */
export type DropCause =
  | { readonly cause: 'seen'; readonly people: ReadonlyArray<string> }
  | { readonly cause: 'swapped' }
  | { readonly cause: 'mood' }
  | { readonly cause: 'panel' }
  | RemovalCause

/** Why a kept film was removed: a Restrição, a Veto or the minimum rating. */
export type RemovalCause =
  | {
      readonly cause: 'constraint'
      readonly constraint: string
      readonly label: string | null
      /** The Série na ordem: who did not see the films before (#165). */
      readonly unseen?: ReadonlyArray<UnseenBefore>
    }
  | { readonly cause: 'veto'; readonly person: string; readonly text: string }
  | { readonly cause: 'min_rating'; readonly label: string }

export type Dropped = ShownFilm & DropCause

export const isKept = (regenerate: Regenerate, filmId: string): boolean =>
  regenerate.positions.has(filmId)

/** A film the previous version did not show. */
export const isNew = (regenerate: Regenerate, filmId: string): boolean =>
  regenerate.previous.every((f) => f.id !== filmId)

const titleOf = (regenerate: Regenerate, filmId: string): string =>
  regenerate.previous.find((f) => f.id === filmId)?.title || filmId

/** How a refazer regenerates: `keep`, the films asked to stay; `swapped`,
 * what the Dono swapped from the screen; `replacing`, the new Restrição
 * that replaces the whole list; `newMood`, whether the Climas changed;
 * `newPanel`, whether the Painel changed. Each Mantido stays at its own
 * number (#1529: no Ordem moves them). */
interface RegenerateOptions {
  readonly keep: ReadonlyArray<string>
  readonly swapped: ReadonlySet<string>
  readonly replacing: Constraint | undefined
  readonly newMood: boolean
  readonly newPanel: boolean
  /** The Session's open nominations (#506). */
  readonly nominations?: ReadonlyArray<Nomination>
  /** Films brought back past a tag Restrição (#538): kept, after the
   * screen's films. */
  readonly bringBack?: ReadonlyArray<string>
}

/** What stays and what was on the screen of the Session's current version,
 * and the warnings of the kept films that were not on it (`preparar`). */
export const prepareRegenerate = (
  front: YamlMapping,
  {
    keep,
    swapped,
    replacing,
    newMood,
    newPanel,
    nominations = [],
    bringBack = [],
  }: RegenerateOptions,
): { readonly regenerate: Regenerate; readonly warnings: string[] } => {
  const version = currentVersion(front)
  // A screen from before two ids were one work (#3377) may have both.
  const screen = shownFilms(version).filter(
    (film, n, all) => all.findIndex((f) => f.id === film.id) === n,
  )
  const positions = new Map(screen.map((f) => [f.id, f.position]))
  const warnings = keep
    .filter((id) => !positions.has(id))
    .map(
      (id) =>
        `--manter ${id}: o filme não estava na versão anterior da Sessão; ficou de fora`,
    )
  const attendees = yamlToJson(version.get('attendees') ?? null)
  const stored = storedBets(version)
  const bets = stored.map((film) => pyStrValue(film.get('id') ?? null))
  const cautiousBets = stored
    .filter(isCautiousBet)
    .map((film) => pyStrValue(film.get('id') ?? null))
  const last = Math.max(0, ...positions.values())
  const kept = [
    ...keep.flatMap((id) => {
      const position = positions.get(id)
      return position === undefined ? [] : [[id, position] as const]
    }),
    ...bringBack
      .filter((id) => !positions.has(id))
      .map((id, i) => [id, last + i + 1] as const),
  ]
  const nominated = nominatedBy(nominations)
  return {
    regenerate: {
      previous: screen,
      date: pyStrValue(version.get('date') ?? null),
      positions: withNominated(new Map(kept), nominated.keys()),
      attendees: Array.isArray(attendees) ? attendees.map(String) : [],
      swapped,
      replacing,
      newMood,
      newPanel,
      gestured: gesturedFilms(front),
      ...(bets.length > 0 && { bets }),
      ...(cautiousBets.length > 0 && { cautiousBets }),
      ...(nominated.size > 0 && { nominated }),
    },
    warnings,
  }
}

/** The cause of a kept film that is no Candidate: the IMDb minimum rating
 * and votes always hold, for a kept film too (`pela_nota_minima`). */
export const byMinRating = (
  db: Connection,
  filmId: string,
  catalog: Weights['catalog'],
): Effect.Effect<RemovalCause, SqliteError> =>
  Effect.gen(function* () {
    const film = yield* db.get(
      'SELECT nota_imdb, votos FROM filmes WHERE id = ?',
      filmId,
    )
    if (film === undefined)
      return { cause: 'min_rating', label: 'fora do Catálogo' }
    const rating = numOrNull(film, 'nota_imdb')
    if (rating !== null && rating < catalog.min_imdb_rating)
      return {
        cause: 'min_rating',
        label: `nota ${ratingText(rating)} no IMDb, abaixo de ${ratingText(catalog.min_imdb_rating)}`,
      }
    return {
      cause: 'min_rating',
      label: `${thousandsDot(numOrNull(film, 'votos') ?? 0)} votos no IMDb, abaixo de ${thousandsDot(catalog.min_votes)}`,
    }
  })

/** The cause of a kept film a Veto removed (`pelo_veto`). */
export const byVeto = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  film: Candidate,
  minimums: TagMinimums,
): Effect.Effect<
  RemovalCause,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const { acted } = yield* applyVetoes(
      db,
      attendees,
      new Map([[film.id, film]]),
      minimums,
    )
    const [veto] = acted
    if (veto === undefined)
      throw new TypeError(`no Veto removed the kept film ${film.id}`)
    return { cause: 'veto', person: veto.person, text: veto.text }
  })

/** The cause of a kept film a Restrição removed (`pela_restricao`), with
 * what the Restrição said about the film, when it said more. */
export const byConstraint = (
  constraint: Constraint,
  detail?: DropDetail,
): RemovalCause => ({
  cause: 'constraint',
  constraint: constraint.name,
  label: constraintLabel(constraint.stored()),
  ...detail,
})

/** (position, item): the kept films at their number and the free places,
 * in order, at the free numbers (`posicionar`). With no hole: when the new
 * list is shorter than a kept film's number (a smaller `count`, or free
 * places that ran out), the ones after the last filled number move down, in
 * the same order. */
export const place = <A>(
  regenerate: Regenerate,
  fixed: ReadonlyArray<A>,
  free: ReadonlyArray<A>,
  count: number,
  idOf: (item: A) => string,
): ReadonlyArray<readonly [number, A]> => {
  const at = (item: A) => regenerate.positions.get(idOf(item)) ?? 0
  const taken = new Set(fixed.map(at))
  const last = Math.max(count, ...taken, 0)
  const open: number[] = []
  for (let p = 1; p <= last; p++) if (!taken.has(p)) open.push(p)
  const inOrder = [
    ...fixed.map((item) => [at(item), item] as const),
    ...free.slice(0, open.length).map((item, i) => [open[i], item] as const),
  ].toSorted(([a], [b]) => a - b)
  return inOrder.map(([, item], i) => [i + 1, item] as const)
}

/** Who saw the film since `since`, in the order of `people` (`_viram`). */
const sawIt = (
  db: Connection,
  people: ReadonlyArray<string>,
  filmId: string,
  since: string,
): Effect.Effect<string[], SqliteError> =>
  Effect.map(
    db.all(
      `SELECT DISTINCT pessoa FROM ${SEEN_AGAINST} WHERE filme_id = ? AND data >= ? AND pessoa IN (${people.map(() => '?').join(', ')})`,
      filmId,
      since,
      ...people,
    ),
    (rows) => {
      const seen = new Set(rows.map((row) => text(row, 'pessoa')))
      return people.filter((p) => seen.has(p))
    },
  )

/** Each film of the previous version that is not in the new one, with the
 * cause (`saidas`). `removed` gives the cause of the kept films a
 * Restrição or a Veto removed. */
export const droppedFilms = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  regenerate: Regenerate,
  stayed: ReadonlySet<string>,
  removed: ReadonlyMap<string, RemovalCause>,
): Effect.Effect<ReadonlyArray<Dropped>, SqliteError> =>
  Effect.gen(function* () {
    const list: Dropped[] = []
    // Whoever was in the previous version and left also saw the film the
    // Dono marked.
    const who = [
      ...attendees,
      ...regenerate.attendees.filter((p) => !attendees.includes(p)),
    ]
    for (const film of regenerate.previous) {
      if (stayed.has(film.id)) continue
      const base = { position: film.position, id: film.id, title: film.title }
      const cause = removed.get(film.id)
      if (cause !== undefined) {
        list.push({ ...base, ...cause })
        continue
      }
      const saw = yield* sawIt(db, who, film.id, regenerate.date)
      const gestured = regenerate.gestured.get(film.id) ?? []
      const people = [...saw, ...gestured.filter((p) => !saw.includes(p))]
      if (people.length > 0) list.push({ ...base, cause: 'seen', people })
      else if (
        regenerate.replacing !== undefined &&
        !regenerate.swapped.has(film.id)
      )
        list.push({ ...base, ...byConstraint(regenerate.replacing) })
      else if (regenerate.newMood && !regenerate.swapped.has(film.id))
        list.push({ ...base, cause: 'mood' })
      else if (regenerate.newPanel && !regenerate.swapped.has(film.id))
        list.push({ ...base, cause: 'panel' })
      else list.push({ ...base, cause: 'swapped' })
    }
    return list
  })

const KEPT_LEFT = ' saiu: '

/** A kept film that left: the Session says it in `dropped`. The older
 * wordings (" saiu mesmo mantido: ", ", apesar de mantido: ") still
 * count. */
export const isKeptWarning = (warning: string): boolean =>
  warning.includes(KEPT_LEFT) ||
  warning.includes(' saiu mesmo mantido: ') ||
  warning.includes(', apesar de mantido: ')

/** Why the film left, said of the film (#1352): the duration's "até 1h40"
 * is "passa de 1h40", the minimum's "pelo menos 1h30" "tem menos de 1h30". */
const leftBecause = (cause: RemovalCause): string | null => {
  if (cause.cause === 'veto' && cause.text === LEFT_TEXT)
    return `${cause.person} largou a série`
  if (cause.cause === 'veto') return `Veto de ${cause.person} (${cause.text})`
  if (cause.cause === 'constraint' && cause.label !== null) {
    if (cause.constraint === 'duration')
      return cause.label.replace(/^até /u, 'passa de ')
    if (cause.constraint === 'min_duration')
      return cause.label.replace(/^pelo menos /u, 'tem menos de ')
  }
  return cause.label
}

/** The warning of a kept film that left (`aviso`): "Cais 3 saiu: passa
 * de 1h40." (#1352: only what happened; it was "saiu mesmo mantido"). */
export const keptWarning = (
  regenerate: Regenerate,
  filmId: string,
  cause: RemovalCause,
): string => {
  const why = leftBecause(cause)
  const title = titleOf(regenerate, filmId)
  return why === null ? `${title} saiu.` : `${title}${KEPT_LEFT}${why}.`
}

// Why a nominated film does not enter (#506, #1077), in the words the Link da Sessão, the Cartaz's sheet and the
// chat all show. A Veto names its target, never its text ("Veto de Iara a animação": the text is hers, and "odeio
// musical da Disney" read as the reason of whoever nominated); a Veto on the film itself is "Iara vetou este
// filme". "Só filmes que ninguém viu" names who saw it ("Teo já viu"). Any other Restrição says its label after
// "fora do pedido", never the word Restrição; the IMDb minimum says its own, and the votes one says only the
// minimum: the film's row already shows its votes (#1458).

/** What the refusal reads from the Session: its Presentes, their names
 * and the tag minimums the Vetos by tag group use. */
export interface RefusalContext {
  readonly db: Connection
  readonly attendees: ReadonlyArray<string>
  readonly minimums: TagMinimums
  readonly names: ReadonlyMap<string, string>
  readonly catalog: Weights['catalog']
  /** The kind the list is of. */
  readonly kind: 'film' | 'show'
}

const nameOf = (context: RefusalContext, slug: string): string =>
  context.names.get(slug) ?? slug

/** The Presentes who saw `film`, in the Session's order. */
const whoSaw = (context: RefusalContext, film: string) =>
  Effect.map(
    context.db.all(
      `SELECT DISTINCT pessoa FROM ${SEEN_AGAINST} WHERE filme_id = ? AND pessoa IN (${context.attendees.map(() => '?').join(', ')})`,
      film,
      ...context.attendees,
    ),
    (rows) => {
      const saw = new Set(rows.map((row) => text(row, 'pessoa')))
      return context.attendees.filter((slug) => saw.has(slug))
    },
  )

/** The Veto that keeps `film` out, by its target. */
const vetoWhy = (context: RefusalContext, film: string, person: string) =>
  Effect.gen(function* () {
    const { acted } = yield* applyVetoes(
      context.db,
      context.attendees,
      new Map([[film, film]]),
      context.minimums,
    )
    const veto = acted.find((v) => v.person === person) ?? acted[0]
    const who = nameOf(context, veto?.person ?? person)
    if (veto?.text === LEFT_TEXT && veto.target === film)
      return `${who} largou esta série`
    if (veto === undefined || veto.target === film)
      return `${who} vetou este filme`
    return `Veto de ${who} a ${veto.label}`
  })

/** The IMDb minimum's reason: the rating's as the cause says it; the
 * votes', the minimum alone ("poucos votos no IMDb (o mínimo é 1.000)").
 * A Título of the other kind never was a Candidato: that is its reason
 * (#3189). */
const minimumWhy = (context: RefusalContext, film: string, label: string) =>
  Effect.map(
    context.db.get('SELECT nota_imdb, kind FROM filmes WHERE id = ?', film),
    (row) => {
      if (row === undefined) return label
      if (row['kind'] !== context.kind)
        return context.kind === 'film'
          ? 'é uma série, e a lista é de filmes'
          : 'é um filme, e a lista é de séries'
      const rating = numOrNull(row, 'nota_imdb')
      if (rating !== null && rating < context.catalog.min_imdb_rating)
        return label
      return `poucos votos no IMDb (o mínimo é ${thousandsDot(context.catalog.min_votes)})`
    },
  )

/** Why `film` does not enter, without its title: "Veto de Iara a
 * animação", "Teo já viu", "fora do pedido: nada triste". */
export const refusalWhy = (
  context: RefusalContext,
  film: string,
  cause: RemovalCause,
): Effect.Effect<string, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    if (cause.cause === 'veto')
      return yield* vetoWhy(context, film, cause.person)
    if (cause.cause === 'min_rating')
      return yield* minimumWhy(context, film, cause.label)
    if (cause.constraint === 'unseen') {
      const saw = yield* whoSaw(context, film)
      if (saw.length > 0)
        return `${nominatorNames(saw.map((slug) => nameOf(context, slug)))} ${saw.length > 1 ? 'já viram' : 'já viu'}`
    }
    return `fora do pedido: ${cause.label ?? cause.constraint}`
  })

/** The whole refusal: "Cais 3: Veto de Iara a terror". */
export const refusalText = (title: string, why: string): string =>
  `${title}: ${why}`
