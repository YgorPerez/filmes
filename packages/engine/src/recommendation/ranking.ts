import { genreLabels, keywordLabels } from '../catalog/title.ts'
import { Effect } from 'effect'
import {
  compareTuple,
  type PyOrderable,
  pyRound,
  pySum,
  pythonError,
} from '../compat/text.ts'
import {
  contribution,
  type ContentLink,
  evidenceToJson,
  withoutFact,
  type Evidence,
  type EvidenceJson,
  MIN_TASTE_RATERS,
  type RatingScale,
} from '../evidence/ruler.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  Environment,
  type EngineError,
  type Weights,
} from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { readBetRecord } from '../sessions/votes.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { text } from '../sqlite/row.ts'
import {
  type Connection,
  type SqliteError,
  batchReads,
} from '../sqlite/Sqlite.ts'
import {
  bestBets,
  betPolicy,
  cautiousBetLine,
  drawBets,
  hasLittleEvidence,
  swappedRecently,
  type BetCandidate,
  type BetOdds,
  catalogFilms,
  chooseCandidates,
  type Candidate,
  type CandidateSelection,
  type TitleKind,
  predictionConfidence,
} from './candidates.ts'
import {
  attributionsOf,
  type Attribution,
  criticsLines,
  individualUtility,
} from './attributions.ts'
import {
  makeConstraintSet,
  RELAX_ORDER,
  type Constraint,
  type ConstraintContext,
  type ConstraintSet,
  type RelaxedConstraint,
  type TagRemoval,
} from './constraints.ts'
import { readConstraints } from './constraints/index.ts'
import {
  makeDirectorCap,
  type DirectorCap,
  groupSatisfaction,
  householdOfSession,
  satisfactionLine,
  type GroupSatisfaction,
  headerGenres,
  filmHeader,
  type FilmHeader,
  removedInReach,
  type RemovedFilm,
} from './header.ts'
import {
  moodLines,
  moodSupport,
  notMoods,
  type MoodSupport,
  resolveMoods,
  resolveTags,
  betPlaces,
  requestMultiplier,
  acclaimMultiplier,
  fairnessMultiplier,
  DEFAULT_RULE,
  ruleKey,
  ruleToJson,
  usesSatisfaction,
  type Rule,
  scaleOf,
  type LinkWeightOverride,
  type Round,
  type Signal,
} from './preferences.ts'
import {
  byConstraint,
  byMinRating,
  byVeto,
  droppedFilms,
  isKept,
  isNew,
  keptWarning,
  place,
  type Dropped,
  type RemovalCause,
  type Regenerate,
  nominationLine,
  nominatorNames,
  refusalText,
  refusalWhy,
  type RefusalContext,
} from './kept.ts'
import { resolvePanel, type Panel } from './programs.ts'
import { readRatingScale } from '../people/facts.ts'
import { attendeeValues } from './prediction-calibration.ts'
import {
  isEmpty,
  offDefault,
  weightsWith,
  type ChoiceSettings,
  type UsedSettings,
} from './choice-settings.ts'
import {
  contentByPart,
  SIGNAL_NAMES,
  SIGNALS,
  newLinkEvidence,
  strongestSeeds,
} from './signals/index.ts'
import { predictRatings } from './similarity.ts'
import { applyVetoes, type VetoReport } from './vetoes.ts'

// The Recomendação: Candidates, signals per Presente, utility and order (`recomendacao/__init__.py` `recomendar`,
// and `comandos/recomendar.py` up to opening the Session, which is #94's).
//
// The Presentes' Vetos and the Restrições asked for remove films before the signals; a Restrição that needs an
// on-demand source is resolved after the order, only at its top. Each film that passes carries in `filmLines` the
// lines that say why. The film signals go to `filmLines` too, after the Restrições' lines; their contributions add
// a bonus to the Regra's score, which pulls the order without touching anyone's utility.
//
// The order follows the Regra de escolha (`rule.ts`), in three bands: (0) some Presente has a known utility, by the Regra,
// with 0.5 for whoever has no Fact; (1) Facts only in the film signals; (2) only guesses, which show only when Candidates
// with Facts run out. Then the most voted first, then the id. Each film carries each Presente's utility and Evidence,
// grouped by slug in the Presentes' order; whoever has no Fact on the film gets the "sem fato" line. The satisfaction line
// also goes in `filmLines` when weighing who is behind changes the order. The critics' score (`critics.ts`, #282) then asks
// OMDb about the first `[constraints] on_demand_reach` films and reorders only among them, before the on-demand Restrições.
//
// With a seed (the Session id), the Aposta (`bet.ts`, #178) takes the place `[bet] position`, or the Painel's
// Descoberta gives the bottom places to Apostas (`panel/discovery.ts`, #488): the Regra fills the other places, and
// the bets are drawn among the Candidates left, with a good Nota prevista and little Evidence.

/** A Presente's Nota prevista [predicted rating] of a film (#174), from
 * her taste neighbours, calibrated to her own Notas (#210). */
export interface PredictedRating {
  /** 1 to 10, on her scale, rounded to 2 places: what the Cartaz shows. */
  readonly value: number
  /** `value` before the calibration, for `evaluate`; the Session does not keep it. */
  readonly raw: number
  /** How many taste neighbours rated the film. */
  readonly raters: number
  /** How uncertain `value` is: the standard deviation of each neighbour's
   * reading on her scale, 1 to 10, rounded to 2 places. */
  readonly deviation: number
  /** How far her Calibração misses her own Notas, 1 to 10, rounded to 2 places (#1723). */
  readonly residual: number
  /** The chance her Nota lands within `[prediction_confidence] margin` of `value`, 0 to 1, from `raters`, `deviation` and
   * `residual` (#1702, #1723). */
  readonly confidence: number
}

export interface RecommendedFilm extends FilmHeader {
  readonly position: number
  readonly id: string
  readonly year: number | null
  readonly runtimeMinutes: number | null
  readonly coverage: {
    /** How many Presentes have a Fact on the film. */
    readonly withFact: number
    readonly attendees: number
    readonly withoutFact: ReadonlyArray<string>
  }
  /** Band 2: nobody has a Fact and no film signal backs it. */
  readonly onlyGuesses: boolean
  /** By Presente, rounded to 4 places; `null` with no Fact. */
  readonly utility: Readonly<Record<string, number | null>>
  /** By Presente, only those whose taste neighbours predict a rating; absent when nobody's do. */
  readonly predictedRating?: Readonly<Record<string, PredictedRating>>
  /** By Presente, in the Presentes' order; the strongest first. */
  readonly evidence: Readonly<Record<string, ReadonlyArray<EvidenceJson>>>
  /** The Restrições' lines, the film signals and the satisfaction line. */
  readonly filmLines: ReadonlyArray<EvidenceJson>
  /** Only when regenerating: the previous version did not show it. */
  readonly new?: boolean
  /** Only on the Aposta [bet] (#178). */
  readonly bet?: true
  /** The Histórico de apostas required a higher Nota prevista. */
  readonly cautiousBet?: true
  /** Only on a nominated film (#506): who nominated it, by slug. */
  readonly nominatedBy?: ReadonlyArray<string>
}

/** A nominated film that did not enter (#506), and why. */
export interface RefusedNomination {
  readonly id: string
  readonly title: string
  /** Who nominated it, by slug. */
  readonly people: ReadonlyArray<string>
  /** Why, without the title (#1077): "Veto de Iara a terror", "Teo já viu". */
  readonly why: string
  /** "Cais 3: Veto de Iara a terror". */
  readonly reason: string
}

export type VotingDeckEntry = { id: string; title: string; position: number }

export interface Recommendation {
  readonly votingDeck?: readonly VotingDeckEntry[]
  readonly attendees: ReadonlyArray<string>
  /** Only on a list of Séries de TV (#512); a list of films has none. */
  readonly kind?: 'show'
  readonly rule: ReturnType<typeof ruleToJson>
  /** By Presente with a reaction in her recent shared Sessions, rounded to
   * 4 places; empty when the Regra or a Session alone does not weigh it. */
  readonly satisfaction: Readonly<Record<string, number>>
  /** The highest satisfaction minus the lowest, rounded to 4 places; null with fewer than two. */
  readonly disagreement: number | null
  readonly vetoes: ReadonlyArray<VetoReport>
  readonly moods: ReadonlyArray<string>
  /** The Painel's steps off the default (#481); absent when all are. */
  readonly panel?: Panel
  /** Como o app escolhe (#1000): the Presentes' merged values off the
   * default and each one's elo weights (#1300); absent when all are. */
  readonly settings?: UsedSettings
  readonly films: ReadonlyArray<RecommendedFilm>
  readonly constraints: Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >
  readonly warnings: ReadonlyArray<string>
  readonly attributions: ReadonlyArray<Attribution>
  /** Only when regenerating: the kept films that stayed. */
  readonly kept?: ReadonlyArray<string>
  /** Only when regenerating: what left the previous version, and why. */
  readonly dropped?: ReadonlyArray<Dropped>
  /** Only when the list came up short and a Restrição was relaxed to fill
   * it (#358): which, and how many of the films came in by it. */
  readonly relaxed?: ReadonlyArray<RelaxedConstraint>
  /** Only when some nominated film did not enter (#506). */
  readonly refusedNominations?: ReadonlyArray<RefusedNomination>
  /** Only in a Session's Recomendação, when a tag Restrição or a Veto by
   * tag group took films out of the top (#537): which, and by what tag. */
  readonly removed?: ReadonlyArray<RemovedFilm>
}

export type VotingRetry = {
  unreviewed: readonly string[]
  excluded: ReadonlySet<string>
}

export interface RankOptions {
  /** Slugs, already resolved, in the request's order. */
  readonly attendees: ReadonlyArray<string>
  readonly count: number
  readonly rule?: Rule
  readonly constraints?: ReadonlyArray<Constraint>
  /** Clima names as asked. */
  readonly moods?: ReadonlyArray<string>
  /** Climas from Cartaz comments, for open places only. */
  readonly refillMoods?: ReadonlyArray<string>
  /** The tags that pull the order (`tags`, #587). */
  readonly tags?: ReadonlyArray<string>
  /** A step per slider of the Painel (#481), the rest at the default. */
  readonly panel?: Panel
  /** The Candidates prepared once for many rounds (`avaliar`). */
  readonly selection?: CandidateSelection
  /** A refazer of a Session (Python's `regerar`): the kept films stay at
   * their number, and each film says whether it is new. */
  readonly regenerate?: Regenerate
  /** The Aposta's draws (the Session id); without it, no bet. */
  readonly seed?: string
  /** The Session being redone, excluded from its own bet record. */
  readonly session?: string
  /** The Casa a new Session starts from (#489): its Satisfação reads the
   * Casa's Sessions (#492). A redo reads its Session's Casa. */
  readonly household?: string
  /** A short list relaxes the Parecido, then the year, to fill `count` (#358). The Session's Recomendação asks for it;
   * without it, the Restrições hold as asked and the list may come out shorter. */
  readonly relax?: boolean
  /** At most `[director_cap] max_films` films by the same director in the
   * list (#1115): the Session's Recomendação asks for it. */
  readonly directorCap?: boolean
  /** Films or Séries de TV (#512); films when absent. */
  readonly kind?: TitleKind
  /** The Lista da Casa of the Session's Casa (#502): film → the name of who put it there. Its films get a bonus and a line,
   * and Só das listas keeps them. */
  readonly householdList?: ReadonlyMap<string, string>
  /** The Aposta shelf (#653): in place of the Regra's list, the films that may be the Aposta, the best Nota prevista first,
   * up to `count`. No draw: `seed` is not read. */
  readonly bestBets?: boolean
  /** The Aposta shelf's Pessoa's stored Notas previstas when fresh (#1703):
   * the shelf orders by them in place of the round's. */
  readonly storedPredictions?: ReadonlyMap<string, BetOdds>
  /** Record what the tag Restrições took out of the top (#537): the Session's Recomendação asks for it. */
  readonly recordRemoved?: boolean
  readonly forVoting?: boolean | VotingRetry
  /** One Pessoa's elo at an unsaved weight (the preview, #544, #1300). */
  readonly linkWeight?: LinkWeightOverride
  /** Each Presente's elo weights off the default (#1300); `rank` reads them from the files. */
  readonly linkWeights?: ReadonlyMap<string, Readonly<Record<string, number>>>
}

type Key = readonly PyOrderable[]

interface Ordered {
  readonly id: string
  readonly key: Key
  readonly tier: number
  readonly onlyGuesses: boolean
  readonly film: Candidate
  readonly utilities: ReadonlyMap<string, number | null>
  readonly evidence: ReadonlyArray<Evidence>
  /** Trocado in a recent Session (#522): never the Aposta. */
  readonly swappedRecently: boolean
}

const idOf = (item: Ordered) => item.film.id

/** How many bands a tier of relaxed films holds (#358). */
const BANDS = 3

/** 1 when the request asks for Climas and none backs the film, which then comes after every film one backs (#937); 0
 * otherwise. On the taste side of the Pedido ↔ Gosto slider (#490) the Climas only pull. */
const moodMiss = (r: Ranking, signals: Signals, filmId: string): number =>
  signals.moods !== null &&
  requestMultiplier(r.round) >= 1 &&
  !signals.moods.backed.has(filmId)
    ? 1
    : 0

/** 0 with some known utility, 1 with Facts only in the film signals, 2 with guesses only. */
const evidenceBand = (byRule: readonly number[] | null, hasFact: boolean) =>
  byRule !== null ? 0 : hasFact ? 1 : 2

const orderKey = (
  byRule: readonly number[] | null,
  band: number,
  film: Candidate,
  bonus: number,
): Key => [
  band,
  byRule !== null ? byRule.map((v) => -(v + bonus)) : [-bonus],
  -film.votes,
  film.id,
]

const byKey = (a: { key: Key }, b: { key: Key }) =>
  compareTuple([...a.key], [...b.key])

/** Who is behind in satisfaction and made this film go up: the film gained places with the satisfaction, the Pessoa has a
 * Fact on it and is not the default Regra's minimum (the film is hers: weighed by the satisfaction, the films where she is
 * the minimum fell and this one stayed). The minimum is among those with a Fact: the 0.5 of whoever has none does not count. */
const wentUpBySatisfaction = (
  filmId: string,
  contested: ReadonlyMap<string, number>,
  positionUnweighed: ReadonlyMap<string, number>,
  utilities: ReadonlyMap<string, number | null>,
  adjustment: ReadonlyMap<string, number>,
): ReadonlyArray<string> => {
  const position = contested.get(filmId)
  const before = positionUnweighed.get(filmId)
  if (adjustment.size === 0 || position === undefined) return []
  if (before === undefined) throw pythonError('KeyError', `'${filmId}'`)
  if (position >= before) return []
  const adjusted = [...utilities]
    .filter((entry): entry is [string, number] => entry[1] !== null)
    .map(([p, u]): [string, number] => [p, u - (adjustment.get(p) ?? 0.0)])
  if (adjusted.length === 0)
    throw pythonError('ValueError', 'min() iterable argument is empty')
  const minimum = Math.min(...adjusted.map(([, u]) => u))
  return adjusted
    .filter(([p, u]) => adjustment.has(p) && u > minimum)
    .map(([p]) => p)
}

type RankEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  EngineServices | Run
>

/** What every step of `rank` reads. */
interface Ranking {
  readonly db: Connection
  readonly weights: Weights
  readonly run: Run['Service']
  readonly options: RankOptions
  readonly rule: Rule
  /** The Painel's steps off the default. */
  readonly panel: Panel
  /** Before the Vetos. */
  readonly eligible: ReadonlyMap<string, Candidate>
  readonly vetoes: {
    readonly remaining: ReadonlyMap<string, Candidate>
    readonly acted: ReadonlyArray<VetoReport>
    readonly removedByTag: ReadonlyMap<string, TagRemoval>
  }
  readonly asked: ConstraintSet
  readonly round: Round
  readonly shelf?: {
    readonly round: Round
    readonly genres: Effect.Success<ReturnType<typeof headerGenres>>
    readonly utilities: Map<string, Ordered['utilities']>
  }
  readonly kept: (id: string) => boolean
  /** The cap on films by one director, when the request asks for it. */
  readonly directorCap?: DirectorCap
}

const prepare = (
  db: Connection,
  options: RankOptions,
  loaded?: {
    pool: ReadonlyMap<string, Candidate>
    scales: ReadonlyMap<string, RatingScale>
  },
): RankEffect<Ranking> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const { attendees, selection, regenerate } = options

    // Every Presente's Vetos hold, whatever the Regra.
    const eligible =
      selection?.films ??
      loaded?.pool ??
      (yield* chooseCandidates(db, weights, options.kind ?? 'film'))
    const moods = yield* resolveMoods(options.moods ?? [])
    for (const warning of moods.warnings) yield* run.warn(warning)
    const panel = yield* resolvePanel(options.panel)
    const vetoes = yield* applyVetoes(
      db,
      attendees,
      eligible,
      weights,
      new Set(moods.moods.flatMap((mood) => mood.genres)),
    )
    if (vetoes.lifted.length > 0) {
      const names = yield* personNames(
        db,
        new Map(vetoes.lifted.map((v) => [v.person, 0])),
      )
      for (const veto of vetoes.lifted) {
        const mood = moods.moods.find((m) => m.genres.includes(veto.target))
        yield* run.warn(
          `${names.get(veto.person) ?? veto.person} tem o Veto "${veto.text}", mas o pedido é ${mood?.name ?? ''}: o Veto não vale nesta Recomendação`,
        )
      }
    }
    const tags = yield* resolveTags(db, options.tags ?? [])
    for (const warning of tags.warnings) yield* run.warn(warning)
    const refill = options.refillMoods?.length
      ? (yield* resolveMoods(options.refillMoods)).moods
      : []
    const kept = (id: string) =>
      regenerate !== undefined && isKept(regenerate, id)
    const context: ConstraintContext = {
      db,
      weights,
      today: run.today,
      attendees,
      householdFilms: new Set(options.householdList?.keys()),
    }
    const asked = makeConstraintSet(context, options.constraints ?? [])
    const scales = new Map(loaded?.scales)
    if (!loaded)
      for (const p of attendees)
        scales.set(p, yield* readRatingScale(db, p, weights))
    const round: Round = {
      db,
      weights,
      today: run.today,
      candidates: yield* asked.candidates(
        vetoes.remaining,
        kept,
        options.relax ? options.count : 0,
      ),
      attendees,
      moods: moods.moods,
      panel: panel.values,
      ...(refill.length > 0 && { refillMoods: { moods: refill, kept } }),
      tags: tags.tags,
      scales,
      ...(options.householdList !== undefined && {
        householdList: options.householdList,
      }),
      ...(options.session !== undefined && { session: options.session }),
      // A year Restrição, or the Novo ↔ Clássico slider off its default.
      yearAsked:
        (options.constraints ?? []).some((c) => c.name === 'year') ||
        panel.steps.era !== undefined,
      ...(options.linkWeights !== undefined && {
        linkWeights: options.linkWeights,
      }),
      genreLabel: yield* genreLabels,
      keywordLabel: yield* keywordLabels,
    }
    return {
      db,
      weights,
      run,
      options,
      rule: options.rule ?? DEFAULT_RULE,
      panel: panel.steps,
      eligible,
      vetoes,
      asked,
      round,
      kept,
      ...(options.directorCap && {
        directorCap: makeDirectorCap(db, weights.director_cap.max_films),
      }),
    }
  })

/** A kept film a Veto or a Restrição removed: the cause, for `dropped`. */
const keptRemovals = (r: Ranking): RankEffect<Map<string, RemovalCause>> =>
  Effect.gen(function* () {
    const { db, weights, eligible, vetoes, round, asked } = r
    const removed = new Map<string, RemovalCause>()
    for (const filmId of r.options.regenerate?.positions.keys() ?? []) {
      const film = eligible.get(filmId)
      if (film === undefined)
        removed.set(filmId, yield* byMinRating(db, filmId, weights.catalog))
      else if (!vetoes.remaining.has(filmId))
        removed.set(
          filmId,
          yield* byVeto(db, r.options.attendees, film, weights),
        )
      else if (!round.candidates.has(filmId)) {
        const by = asked.removedBy.get(filmId)
        if (by === undefined) throw pythonError('KeyError', `'${filmId}'`)
        removed.set(filmId, byConstraint(by, asked.dropDetails.get(filmId)))
      }
    }
    return removed
  })

type ByFilm = ReadonlyMap<string, ReadonlyArray<Evidence>>

const collect = (
  into: Map<string, Evidence[]>,
  evidence: ReadonlyArray<Evidence>,
) => {
  for (const e of evidence) {
    const lines = into.get(e.filmId)
    if (lines === undefined) into.set(e.filmId, [e])
    else lines.push(e)
  }
}

/** A signal's film lines, times the slider that multiplies them. */
const scaledLines = (
  round: Round,
  signal: Signal,
  lines: ReadonlyArray<Evidence>,
): ReadonlyArray<Evidence> => {
  const scale =
    signal.requested === true
      ? requestMultiplier(round)
      : signal.acclaim === true
        ? acclaimMultiplier(round)
        : 1
  return scale === 1
    ? lines
    : lines.map((line) => ({ ...line, base: line.base * scale }))
}

/** The Evidence of the Pessoa signals (`byFilm`) and the film signals (`ofFilm`), by film, the request bonuses times the
 * Pedido ↔ Gosto slider's number (#490) and the acclaim bonuses times the Aclamado ↔ Tanto faz slider's (#1007). */
const signalEvidence = (
  round: Round,
): RankEffect<{
  readonly byFilm: ByFilm
  readonly ofFilm: ByFilm
  readonly moods: MoodSupport | null
}> =>
  Effect.gen(function* () {
    const byFilm = new Map<string, Evidence[]>()
    const ofFilm = new Map<string, Evidence[]>()
    const results = yield* Effect.forEach(SIGNALS, (signal) =>
      Effect.gen(function* () {
        const forPerson = signal.forPerson
        const people = forPerson
          ? yield* Effect.forEach(round.attendees, (person) =>
              forPerson(round, person),
            )
          : []
        const lines = signal.forFilm ? yield* signal.forFilm(round) : undefined
        return { people, lines, signal }
      }),
    )
    for (const { people, lines, signal } of results) {
      for (const evidence of people) collect(byFilm, evidence)
      if (lines) {
        collect(ofFilm, scaledLines(round, signal, lines))
      }
    }
    return { byFilm, ofFilm, moods: yield* moodSupport(round) }
  })

/** Satisfação (#176): only in the default Regra and in a group. `adjustment` is factor × how far each Pessoa is below the
 * highest, the factor times the Justo com o grupo ↔ Maioria slider's number (#1007). */
const satisfactionOf = (
  r: Ranking,
): RankEffect<{
  readonly group: GroupSatisfaction | null
  readonly adjustment: ReadonlyMap<string, number>
}> =>
  Effect.gen(function* () {
    const { attendees, session } = r.options
    const group: GroupSatisfaction | null =
      usesSatisfaction(r.rule) && attendees.length > 1
        ? yield* groupSatisfaction(
            r.db,
            attendees,
            r.weights.satisfaction.window,
            {
              household:
                r.options.household ??
                (session === undefined
                  ? null
                  : yield* householdOfSession(r.db, session)),
            },
          )
        : null
    const factor = r.weights.satisfaction.factor * fairnessMultiplier(r.round)
    const adjustment = new Map(
      factor && group !== null
        ? [...group.behind].map(([p, gap]) => [p, factor * gap])
        : [],
    )
    return { group, adjustment }
  })

/** What the signals read on the films to order. */
interface Signals {
  readonly byFilm: ByFilm
  readonly ofFilm: ByFilm
  readonly moods: MoodSupport | null
  readonly adjustment: ReadonlyMap<string, number>
}

const idsToOrder = (r: Ranking, signals: Signals): Iterable<string> => {
  const { selection, regenerate, count } = r.options
  const { candidates } = r.round
  if (
    selection === undefined ||
    signals.adjustment.size > 0 ||
    r.asked.pending.size > 0
  )
    return candidates.keys()
  // With no lookup that could refuse a film after the order, the other guesses never reach the top when there are already
  // `count` more voted ones.
  const popular = selection.popular
    .filter((id) => candidates.has(id))
    .slice(0, count)
  const some = new Set([
    ...signals.byFilm.keys(),
    ...signals.ofFilm.keys(),
    ...popular,
  ])
  if (regenerate !== undefined)
    for (const id of regenerate.positions.keys())
      if (candidates.has(id)) some.add(id)
  return some
}

/** One film's place in the order, from its signals. */
const orderedFilm = (r: Ranking, signals: Signals, filmId: string) => {
  const { weights, rule } = r
  const film = r.round.candidates.get(filmId)
  if (film === undefined) throw pythonError('KeyError', `'${filmId}'`)
  const evidence = signals.byFilm.get(filmId) ?? []
  const utilities =
    r.shelf?.utilities.get(filmId) ??
    new Map(
      r.options.attendees.map((person) => [
        person,
        individualUtility(
          evidence.filter((e) => e.person === person),
          weights,
        ),
      ]),
    )
  r.shelf?.utilities.set(filmId, utilities)
  const filmSignals = signals.ofFilm.get(filmId) ?? []
  const bonus = pySum(
    [...r.asked.linesOf(filmId), ...filmSignals].map((e) =>
      contribution(e, weights),
    ),
  )
  const hasFact = [...evidence, ...filmSignals].some(
    (e) => e.kind !== 'guess' && e.countsAsFact,
  )
  const byRule = ruleKey(rule, utilities, signals.adjustment)
  const tier = r.asked.tierOf(filmId)
  const steered = (2 * tier + moodMiss(r, signals, filmId)) * BANDS
  const item: Ordered = {
    key: orderKey(byRule, steered + evidenceBand(byRule, hasFact), film, bonus),
    id: film.id,
    tier,
    onlyGuesses: byRule === null && !hasFact,
    film,
    utilities,
    evidence,
    swappedRecently: swappedRecently(filmSignals),
  }
  return { item, bonus, hasFact, steered }
}

/** The films by the Regra (`ordered`) and, with a satisfaction adjustment, their keys without it (`unweighed`). */
const orderFilms = (
  r: Ranking,
  signals: Signals,
): {
  readonly ordered: ReadonlyArray<Ordered>
  readonly unweighed: { key: Key; id: string }[]
} => {
  const ordered: Ordered[] = []
  const unweighed: { key: Key; id: string }[] = []
  for (const filmId of idsToOrder(r, signals)) {
    const { item, bonus, hasFact, steered } = orderedFilm(r, signals, filmId)
    ordered.push(item)
    if (signals.adjustment.size > 0) {
      const raw = ruleKey(r.rule, item.utilities)
      unweighed.push({
        key: orderKey(
          raw,
          steered + evidenceBand(raw, hasFact),
          item.film,
          bonus,
        ),
        id: filmId,
      })
    }
  }
  ordered.sort(byKey)
  return { ordered, unweighed }
}

/** `key` with `bonus` more on the Regra's score. */
const raisedKey = (key: Key, bonus: number): Key => [
  key[0],
  (key[1] as readonly number[]).map((v) => v - bonus),
  ...key.slice(2),
]

/** The critics' score (#282): the films in the first `on_demand_reach` places ask OMDb, and their lines' bonus reorders them
 * only among themselves; the films past that place are not asked and keep theirs. `unweighed` gets the same bonus, so the
 * satisfaction line compares like with like. */
const withCritics = (
  r: Ranking,
  { ordered, unweighed }: ReturnType<typeof orderFilms>,
  ofFilm: ByFilm,
): RankEffect<{
  readonly ordered: ReadonlyArray<Ordered>
  readonly unweighed: { key: Key; id: string }[]
  readonly ofFilm: ByFilm
}> =>
  Effect.gen(function* () {
    const weight = r.weights.critics.weight * acclaimMultiplier(r.round)
    const reach = r.weights.constraints.on_demand_reach
    const lines = new Map(ofFilm)
    const bonus = new Map<string, number>()
    const asked = ordered.slice(0, reach)
    const answers = yield* Effect.forEach(
      asked,
      ({ id }) => criticsLines(id, weight),
      {
        concurrency: ON_DEMAND_CONCURRENCY,
      },
    )
    for (const [index, { id }] of asked.entries()) {
      const found = answers[index]!
      if (found.length === 0) continue
      lines.set(id, [...(ofFilm.get(id) ?? []), ...found])
      bonus.set(id, pySum(found.map((e) => contribution(e, r.weights))))
    }
    const raise = <A extends { key: Key; id: string }>(item: A) => {
      const more = bonus.get(item.id)
      return more ? { ...item, key: raisedKey(item.key, more) } : item
    }
    return {
      ordered: [
        ...ordered.slice(0, reach).map(raise).sort(byKey),
        ...ordered.slice(reach),
      ],
      unweighed: unweighed.map(raise),
      ofFilm: lines,
    }
  })

/** The first `places` films of `pool` that pass, after `present`, the films already on the list: with the cap on films by
 * one director (#1115), a film past it waits below the others. */
const fill = (
  r: Ranking,
  pool: ReadonlyArray<Ordered>,
  places: number,
  present: ReadonlyArray<Ordered> = [],
) =>
  Effect.gen(function* () {
    const admits =
      r.directorCap === undefined
        ? undefined
        : yield* r.directorCap(present.map(idOf))
    return yield* r.asked.approve(
      pool,
      places,
      r.weights.constraints.on_demand_reach,
      (item) => item.film,
      admits && {
        admits: (item: Ordered) => admits(item.film.id),
        // A relaxed film, or one no asked Clima backs, never comes before the film the cap holds back.
        group: (item: Ordered) => Math.floor(Number(item.key[0]) / BANDS),
      },
    )
  })

const oddsForFilm = Effect.fnUntraced(function* (r: Ranking, filmId: string) {
  const round = r.shelf?.round ?? r.round
  const odds = new Map<string, BetOdds>()
  for (const person of r.options.attendees) {
    const prediction = (yield* predictRatings(round, person)).get(filmId)
    if (prediction !== undefined && prediction.raters >= MIN_TASTE_RATERS)
      odds.set(person, prediction)
  }
  return odds
})

/** The Aposta (#178): the films that may be the bet, with each Presente's Nota prevista. */
const betCandidates = (
  r: Ranking,
  ordered: ReadonlyArray<Ordered>,
  places: ReadonlyArray<number>,
): RankEffect<ReadonlyMap<string, BetCandidate>> =>
  Effect.gen(function* () {
    const betOdds = new Map<string, BetCandidate>()
    if (places.length > 0)
      for (const item of ordered) {
        const { film, tier, utilities, evidence } = item
        if (
          tier > 0 ||
          item.swappedRecently ||
          !hasLittleEvidence(evidence, utilities, r.weights)
        )
          continue
        const odds = yield* oddsForFilm(r, film.id)
        if (odds.size > 0) betOdds.set(film.id, { id: film.id, odds })
      }
    return betOdds
  })

interface BetFill {
  readonly regular: ReadonlyArray<Ordered>
  /** In the order of their places: fewer than the places when the draw ran out. */
  readonly bets: ReadonlyArray<Ordered>
  /** The bets for which the Histórico de apostas required a higher Nota prevista. */
  readonly cautious: ReadonlySet<string>
}

const noBets = (regular: ReadonlyArray<Ordered>): BetFill => ({
  regular,
  bets: [],
  cautious: new Set(),
})

/** The bets among the films the Regra did not take, one per slot, the best draw first: each slot draws without the films
 * already chosen. A slot without a bet goes back to the Regra. */
const drawBet = (
  r: Ranking,
  draw: {
    readonly seed: string
    readonly betOdds: ReadonlyMap<string, BetCandidate>
    readonly policy: ReturnType<typeof betPolicy>
    readonly pool: ReadonlyArray<Ordered>
    readonly candidates: ReadonlyArray<Ordered>
    readonly regular: ReadonlyArray<Ordered>
    readonly slots: number
    /** The films already on the list before the Regra's (`fill`). */
    readonly present: ReadonlyArray<Ordered>
  },
): RankEffect<BetFill> =>
  Effect.gen(function* () {
    const { seed, betOdds, policy, pool, candidates, regular, slots } = draw
    const present = [...draw.present, ...regular]
    const { weights } = r
    const taken = new Set(regular.map(idOf))
    const byId = new Map(candidates.map((item) => [item.film.id, item]))
    const open = candidates.filter((item) => !taken.has(item.film.id))
    const drawn = drawBets(
      seed,
      open.flatMap((item) => betOdds.get(item.film.id) ?? []),
      weights.bet.min_predicted,
      policy.floors,
    ).flatMap((id) => byId.get(id) ?? [])
    const bets = yield* fill(r, drawn, slots, present)
    const cautious = new Set(
      bets
        .filter((bet) =>
          [...policy.floors].some(
            ([p, minimum]) =>
              minimum > weights.bet.min_predicted &&
              betOdds.get(bet.id)?.odds.has(p),
          ),
        )
        .map(idOf),
    )
    if (bets.length === slots) return { regular, bets, cautious }
    // The slots without a bet go back to the Regra.
    const tried = new Set(drawn.map(idOf))
    const more = yield* fill(
      r,
      pool.filter(
        (item) => !taken.has(item.film.id) && !tried.has(item.film.id),
      ),
      slots - bets.length,
      [...present, ...bets],
    )
    return { regular: [...regular, ...more], bets, cautious }
  })

/** The Regra's films for `places` places of `pool`, and the bets for `slots` of them when some film may be one. */
const withBet = (
  r: Ranking,
  betOdds: ReadonlyMap<string, BetCandidate>,
  pool: ReadonlyArray<Ordered>,
  places: number,
  slots: { readonly count: number; readonly beforeFirst: number },
  present: ReadonlyArray<Ordered> = [],
): RankEffect<BetFill> =>
  Effect.gen(function* () {
    const { seed } = r.options
    const candidates = pool.filter((item) => betOdds.has(item.film.id))
    const noBet = Effect.map(fill(r, pool, places, present), noBets)
    if (seed === undefined || candidates.length === 0 || places < 1)
      return yield* noBet
    const policy = betPolicy(
      r.options.attendees,
      yield* readBetRecord(r.round, r.options.session),
      r.weights.bet,
    )
    if (!policy.offer) return yield* noBet
    const count = Math.min(slots.count, places)
    const regular = yield* fill(r, pool, places - count, present)
    if (regular.slice(0, slots.beforeFirst).some((item) => item.tier > 0))
      return yield* noBet
    return yield* drawBet(r, {
      seed,
      betOdds,
      policy,
      pool,
      candidates,
      regular,
      slots: count,
      present,
    })
  })

/** The films in their places, and which ones are bets. */
interface Placement {
  readonly placed: ReadonlyArray<readonly [number, Ordered]>
  readonly betIds: ReadonlySet<string>
  readonly cautiousBets: ReadonlySet<string>
}

interface Bets {
  /** The Aposta places, from the top (`panel/discovery.ts`). */
  readonly places: ReadonlyArray<number>
  readonly betOdds: ReadonlyMap<string, BetCandidate>
}

const placeFresh = (
  r: Ranking,
  ordered: ReadonlyArray<Ordered>,
  { places, betOdds }: Bets,
): RankEffect<Placement> =>
  Effect.gen(function* () {
    const { count } = r.options
    const first = places[0]
    const { regular, bets, cautious } =
      first === undefined
        ? noBets(yield* fill(r, ordered, count))
        : yield* withBet(r, betOdds, ordered, count, {
            count: places.length,
            beforeFirst: first - 1,
          })
    const approved = bets.reduce<ReadonlyArray<Ordered>>(
      (list, bet, i) => list.toSpliced((places[i] ?? count) - 1, 0, bet),
      regular,
    )
    return {
      placed: approved.map((item, i) => [i + 1, item] as const),
      betIds: new Set(bets.map(idOf)),
      cautiousBets: cautious,
    }
  })

/** The kept films that still pass the on-demand Restrições; the others go to `removed`. */
const keptThatPass = (
  r: Ranking,
  ordered: ReadonlyArray<Ordered>,
  removed: Map<string, RemovalCause>,
): RankEffect<ReadonlyArray<Ordered>> =>
  Effect.gen(function* () {
    const { asked } = r
    const fixed: Ordered[] = []
    for (const item of ordered) {
      if (!r.kept(item.film.id)) continue
      if (yield* asked.passesOnDemand(item.film, 0)) fixed.push(item)
      else {
        const by = asked.removedBy.get(item.film.id)
        if (by === undefined) throw pythonError('KeyError', `'${item.film.id}'`)
        removed.set(
          item.film.id,
          byConstraint(by, asked.dropDetails.get(item.film.id)),
        )
      }
    }
    return fixed
  })

/** The refazer with each new bet kept at its place. */
const withBetsAt = (
  regenerate: Regenerate,
  bets: ReadonlyArray<Ordered>,
  places: ReadonlyArray<number>,
): Regenerate => ({
  ...regenerate,
  positions: new Map([
    ...regenerate.positions,
    ...bets.map((bet, i) => [bet.film.id, places[i] ?? 0] as const),
  ]),
})

const placeRegenerated = (
  r: Ranking,
  asked: Regenerate,
  ordered: ReadonlyArray<Ordered>,
  removed: Map<string, RemovalCause>,
  { places: betPlaces, betOdds }: Bets,
): RankEffect<Placement> =>
  Effect.gen(function* () {
    const { count } = r.options
    const fixed = yield* keptThatPass(r, ordered, removed)
    const regenerate = asked
    const others = ordered.filter((item) => !r.kept(item.film.id))
    const places = Math.max(count - fixed.length, 0)
    // A kept bet stays a bet; the bet places no kept film holds take new ones, as many as the kept bets leave.
    const keptBets = fixed
      .map(idOf)
      .filter((id) => regenerate.bets?.includes(id) ?? false)
    const keptCautious = keptBets.filter(
      (id) => regenerate.cautiousBets?.includes(id) ?? false,
    )
    const held = new Set(
      fixed.map((item) => regenerate.positions.get(idOf(item))),
    )
    const open = betPlaces
      .filter((at) => !held.has(at))
      .slice(0, Math.max(betPlaces.length - keptBets.length, 0))
    const first = open[0]
    if (first === undefined)
      return {
        placed: place(
          regenerate,
          fixed,
          yield* fill(r, others, places, fixed),
          count,
          idOf,
        ),
        betIds: new Set(keptBets),
        cautiousBets: new Set(keptCautious),
      }
    const { regular, bets, cautious } = yield* withBet(
      r,
      betOdds,
      others,
      places,
      {
        count: open.length,
        beforeFirst:
          first -
          1 -
          fixed.filter(
            (item) => (regenerate.positions.get(item.id) ?? first) < first,
          ).length,
      },
      fixed,
    )
    return {
      placed: place(
        withBetsAt(regenerate, bets, open),
        [...fixed, ...bets],
        regular,
        count,
        idOf,
      ),
      betIds: new Set([...keptBets, ...bets.map(idOf)]),
      cautiousBets: new Set([...keptCautious, ...cautious]),
    }
  })

/** The Aposta shelf's films (#653): every film that may be the Aposta
 * and reaches each Presente's minimum, by its Nota prevista. */
const placeBestBets = (
  r: Ranking,
  ordered: ReadonlyArray<Ordered>,
): RankEffect<Placement> =>
  Effect.gen(function* () {
    const computed = yield* betCandidates(r, ordered, [1])
    const stored = r.options.storedPredictions
    const [person] = r.options.attendees
    const betOdds =
      stored === undefined || person === undefined
        ? computed
        : new Map(
            [...computed.keys()].flatMap((id) => {
              const odds = stored.get(id)
              return odds === undefined || odds.raters < MIN_TASTE_RATERS
                ? []
                : [[id, { id, odds: new Map([[person, odds]]) }] as const]
            }),
          )
    const { floors } = betPolicy(
      r.options.attendees,
      yield* readBetRecord(r.round, r.options.session),
      r.weights.bet,
    )
    const byId = new Map(ordered.map((item) => [item.film.id, item]))
    const best = bestBets(
      [...betOdds.values()],
      r.weights.bet.min_predicted,
      r.weights.prediction_confidence,
      floors,
    ).flatMap((id) => byId.get(id) ?? [])
    const approved = yield* fill(r, best, r.options.count)
    return {
      placed: approved.map((item, i) => [i + 1, item] as const),
      betIds: new Set<string>(),
      cautiousBets: new Set<string>(),
    }
  })

const placeFilms = (
  r: Ranking,
  ordered: ReadonlyArray<Ordered>,
  removed: Map<string, RemovalCause>,
): RankEffect<Placement> =>
  Effect.gen(function* () {
    if (r.options.bestBets) return yield* placeBestBets(r, ordered)
    const share =
      r.panel.discovery === undefined
        ? undefined
        : r.round.panel.get('discovery')
    const places =
      r.options.seed === undefined
        ? []
        : betPlaces(r.options.count, r.weights.bet.position, share)
    const bets = { places, betOdds: yield* betCandidates(r, ordered, places) }
    const { regenerate } = r.options
    return regenerate !== undefined
      ? yield* placeRegenerated(r, regenerate, ordered, removed, bets)
      : yield* placeFresh(r, ordered, bets)
  })

/** The two orders by the Regra, with and without weighing the satisfaction, over the same films: the ones with the same
 * verdicts, without asking an on-demand source for more answers. When regenerating, only the free places compete: each one's
 * order is among the films not kept, and the kept film, there because the Dono asked, gets no satisfaction line. */
const satisfactionPositions = (
  r: Ranking,
  ordered: ReadonlyArray<Ordered>,
  unweighed: { key: Key; id: string }[],
  { placed, betIds }: Placement,
) => {
  const approvedIds = new Set(placed.map(([, item]) => item.film.id))
  const competes = (id: string) =>
    (approvedIds.has(id) || !r.asked.pending.get(id)?.length) &&
    !r.kept(id) &&
    !betIds.has(id)
  const positionUnweighed = new Map(
    unweighed
      .sort(byKey)
      .filter(({ id }) => competes(id))
      .map(({ id }, i) => [id, i + 1]),
  )
  const contested = new Map(
    ordered
      .filter((item) => competes(item.id))
      .map((item, i) => [item.id, i + 1]),
  )
  return { positionUnweighed, contested }
}

const allNames = (
  db: Connection,
): Effect.Effect<ReadonlyMap<string, string>, SqliteError> =>
  Effect.map(
    db.all('SELECT slug, nome FROM pessoas'),
    (rows) =>
      new Map(rows.map((row) => [text(row, 'slug'), text(row, 'nome')])),
  )

/** The Pessoas' names, when a line names someone: the satisfaction's or a nomination's (#506). */
const personNames = (
  db: Connection,
  adjustment: ReadonlyMap<string, number>,
  nominated = false,
): Effect.Effect<ReadonlyMap<string, string>, SqliteError> =>
  adjustment.size > 0 || nominated
    ? allNames(db)
    : Effect.succeed(new Map<string, string>())

/** What the placed films' lines read, besides the ranking. */
interface Finish {
  readonly ofFilm: ByFilm
  readonly group: GroupSatisfaction | null
  readonly adjustment: ReadonlyMap<string, number>
  readonly contested: ReadonlyMap<string, number>
  readonly positionUnweighed: ReadonlyMap<string, number>
  readonly names: ReadonlyMap<string, string>
  readonly betIds: ReadonlySet<string>
  readonly cautiousBets: ReadonlySet<string>
  readonly moods: MoodSupport | null
}

const strongestFirst = (weights: Weights) => (a: Evidence, b: Evidence) =>
  compareTuple(
    [-Math.abs(contribution(a, weights)), a.factId ?? ''],
    [-Math.abs(contribution(b, weights)), b.factId ?? ''],
  )

/** The Restrições' lines, the film signals, the satisfaction line and the cautious bet's line. */
const filmLinesOf = (
  r: Ranking,
  finish: Finish,
  { film, utilities }: Ordered,
): ReadonlyArray<Evidence> => {
  const { weights } = r
  const { group, betIds } = finish
  // Film signals: the strongest first; on a tie, the order of the Climas asked for.
  const signalLines = (finish.ofFilm.get(film.id) ?? [])
    .filter((e) => e.shown)
    .sort(
      (a, b) =>
        Math.abs(contribution(b, weights)) - Math.abs(contribution(a, weights)),
    )
  const satisfactionLines =
    group === null || betIds.has(film.id)
      ? []
      : wentUpBySatisfaction(
          film.id,
          finish.contested,
          finish.positionUnweighed,
          utilities,
          finish.adjustment,
        ).map((p) => {
          return satisfactionLine(
            p,
            (slug) => finish.names.get(slug) ?? slug,
            group,
            scaleOf(r.round, p),
            film.id,
            r.run.today,
          )
        })
  const nominators = r.options.regenerate?.nominated?.get(film.id)
  return [
    ...r.asked.linesOf(film.id),
    ...(nominators === undefined
      ? []
      : [
          nominationLine(
            film.id,
            nominators.map((p) => finish.names.get(p) ?? p),
            r.run.today,
            offMoods(finish.moods, film.id),
          ),
        ]),
    ...signalLines,
    ...satisfactionLines,
    ...(finish.cautiousBets.has(film.id) ? [cautiousBetLine(film.id)] : []),
  ]
}

const predictedRatingsOf = (
  round: Round,
  filmId: string,
): RankEffect<ReadonlyArray<[string, PredictedRating]>> =>
  Effect.gen(function* () {
    const predicted: Array<[string, PredictedRating]> = []
    for (const p of round.attendees) {
      const prediction = (yield* predictRatings(round, p)).get(filmId)
      if (prediction !== undefined) {
        const value = pyRound(prediction.value, 2)
        const deviation = pyRound(prediction.deviation, 2)
        const residual = pyRound(prediction.residual, 2)
        const { raters } = prediction
        predicted.push([
          p,
          {
            value,
            raw: pyRound(prediction.raw, 2),
            raters,
            deviation,
            residual,
            confidence: predictionConfidence(
              { value, raters, deviation, residual },
              round.weights.prediction_confidence,
            ).confidence,
          },
        ])
      }
    }
    return predicted
  })

const recommendedFilm = (
  r: Ranking,
  finish: Finish,
  position: number,
  item: Ordered,
  genres?: Effect.Success<ReturnType<typeof headerGenres>>,
): RankEffect<RecommendedFilm> =>
  Effect.gen(function* () {
    const { weights } = r
    const { attendees, regenerate } = r.options
    const { onlyGuesses, film, utilities, evidence } = item
    const withoutFactOn = [...utilities]
      .filter(([, u]) => u === null)
      .map(([p]) => p)
    const all = [
      ...evidence,
      ...withoutFactOn.map((p) => withoutFact(p, film.id)),
    ].sort(strongestFirst(weights))
    const lines = filmLinesOf(r, finish, item)
    const predicted = yield* predictedRatingsOf(
      r.shelf?.round ?? r.round,
      film.id,
    )
    const isBet = finish.betIds.has(film.id)
    return {
      position,
      id: film.id,
      year: film.year,
      runtimeMinutes: film.runtimeMinutes,
      ...(yield* filmHeader(r.db, film, genres)),
      coverage: {
        withFact: utilities.size - withoutFactOn.length,
        attendees: utilities.size,
        withoutFact: withoutFactOn,
      },
      onlyGuesses,
      utility: Object.fromEntries(
        [...utilities].map(([p, u]) => [p, u === null ? null : pyRound(u, 4)]),
      ),
      ...(predicted.length > 0 && {
        predictedRating: Object.fromEntries(predicted),
      }),
      evidence: Object.fromEntries(
        attendees.map((p) => [
          p,
          all
            // A line with no words, such as a genre's with no Portuguese label (#1058), still counted in the utility.
            .filter((e) => e.person === p && e.shown)
            .map((e) => evidenceToJson(e, weights)),
        ]),
      ),
      filmLines: lines.map((e) => evidenceToJson(e, weights)),
      ...(regenerate !== undefined && { new: isNew(regenerate, film.id) }),
      ...(isBet && { bet: true as const }),
      ...(finish.cautiousBets.has(film.id) && { cautiousBet: true as const }),
      ...nominatedOf(regenerate, film.id),
    }
  })

const recommendation = (
  r: Ranking,
  done: {
    readonly films: ReadonlyArray<RecommendedFilm>
    readonly removed: ReadonlyMap<string, RemovalCause>
    readonly group: GroupSatisfaction | null
    readonly warningsBefore: number
    readonly tagRemoved: ReadonlyArray<RemovedFilm>
  },
): RankEffect<Recommendation> =>
  Effect.gen(function* () {
    const { films, group } = done
    const { attendees, regenerate } = r.options
    return {
      attendees,
      ...(r.options.kind === 'show' && { kind: 'show' as const }),
      rule: ruleToJson(r.rule),
      satisfaction: Object.fromEntries(
        [...(group?.people ?? [])].map(([p, s]) => [
          p,
          pyRound(s.satisfaction, 4),
        ]),
      ),
      disagreement:
        group === null || group.disagreement === null
          ? null
          : pyRound(group.disagreement, 4),
      vetoes: r.vetoes.acted,
      moods: r.round.moods.map((m) => m.name),
      ...(Object.keys(r.panel).length > 0 && { panel: r.panel }),
      films,
      constraints: r.asked.toJson(),
      warnings: (yield* r.run.warnings).slice(done.warningsBefore),
      attributions: attributionsOf([
        ...films.flatMap((f) =>
          [f.filmLines, ...Object.values(f.evidence)].flatMap((lines) =>
            lines.map((e) => e.source),
          ),
        ),
        ...films.filter((f) => f.poster || f.synopsis).map(() => 'TMDB'),
      ]),
      ...(regenerate !== undefined && {
        kept: films.filter((f) => r.kept(f.id)).map((f) => f.id),
        dropped: yield* droppedFilms(
          r.db,
          attendees,
          regenerate,
          new Set(films.map((f) => f.id)),
          done.removed,
        ),
      }),
      ...relaxedIn(r, films),
      ...(yield* refusedIn(r, done.removed)),
      ...(done.tagRemoved.length > 0 && { removed: done.tagRemoved }),
    }
  })

/** What the tag Restrições and the Vetos by tag group took out of the top (#537): the films they removed, ordered as the
 * ones that passed, and merged into that order. */
const tagRemovals = (
  r: Ranking,
  adjustment: ReadonlyMap<string, number>,
  ordered: ReadonlyArray<Ordered>,
): RankEffect<ReadonlyArray<RemovedFilm>> =>
  Effect.gen(function* () {
    if (!r.options.recordRemoved) return []
    const by = new Map([...r.vetoes.removedByTag, ...r.asked.removedByTag])
    const films = new Map(
      [...by.keys()].flatMap((id) => {
        const film = r.eligible.get(id)
        return film === undefined ? [] : [[id, film] as const]
      }),
    )
    if (films.size === 0) return []
    const removed: Ranking = { ...r, round: { ...r.round, candidates: films } }
    const signals = yield* signalEvidence(removed.round)
    return removedInReach(
      ordered,
      orderFilms(removed, { ...signals, adjustment }).ordered,
      r.weights.constraints.on_demand_reach,
      by,
      byKey,
    )
  })

/** The Climas a film is not, "leve nem pra rir", when the request asks
 * for Climas with tags or genres and none backs it (#937); else null. */
const offMoods = (moods: MoodSupport | null, filmId: string): string | null =>
  moods === null || moods.moods.length === 0 || moods.backed.has(filmId)
    ? null
    : notMoods(moods.moods)

/** `nominatedBy` of a film of the refazer, when someone nominated it. */
const nominatedOf = (regenerate: Regenerate | undefined, filmId: string) => {
  const people = regenerate?.nominated?.get(filmId)
  return people === undefined ? {} : { nominatedBy: people }
}

/** The nominated films a Veto, a Restrição or the IMDb minimum kept out (#506), with the reason in words (#1077). */
const refusedIn = (
  r: Ranking,
  removed: ReadonlyMap<string, RemovalCause>,
): RankEffect<{
  readonly refusedNominations?: ReadonlyArray<RefusedNomination>
}> =>
  Effect.gen(function* () {
    const nominated = r.options.regenerate?.nominated ?? new Map()
    const refused: RefusedNomination[] = []
    const context: RefusalContext = {
      db: r.db,
      attendees: r.options.attendees,
      minimums: r.weights,
      names: yield* allNames(r.db),
      catalog: r.weights.catalog,
      kind: r.options.kind ?? 'film',
    }
    for (const [id, people] of nominated) {
      const cause = removed.get(id)
      if (cause === undefined) continue
      const title = yield* filmTitle(r, id)
      const why = yield* refusalWhy(context, id, cause)
      refused.push({ id, title, people, why, reason: refusalText(title, why) })
    }
    return refused.length > 0 ? { refusedNominations: refused } : {}
  })

/** A film's title in the Catálogo, or its id outside it. */
const filmTitle = (r: Ranking, id: string): RankEffect<string> =>
  Effect.gen(function* () {
    const film = r.eligible.get(id)
    if (film !== undefined) return film.title
    const row = yield* r.db.get('SELECT titulo FROM filmes WHERE id = ?', id)
    return row === undefined ? id : text(row, 'titulo')
  })

/** The Restrições relaxed to let the placed films in, each with the films whose last relaxed Restrição it is (#358). */
const relaxedIn = (
  r: Ranking,
  films: ReadonlyArray<RecommendedFilm>,
): { readonly relaxed?: ReadonlyArray<RelaxedConstraint> } => {
  const by = new Map<Constraint, Candidate[]>()
  for (const { id } of films) {
    const last = r.asked
      .relaxedOf(id)
      .toSorted(
        (a, b) => RELAX_ORDER.indexOf(a.name) - RELAX_ORDER.indexOf(b.name),
      )
      .at(-1)
    const film = r.round.candidates.get(id)
    if (last !== undefined && film !== undefined)
      by.set(last, [...(by.get(last) ?? []), film])
  }
  const relaxed = [...by]
    .toSorted(
      ([a], [b]) => RELAX_ORDER.indexOf(a.name) - RELAX_ORDER.indexOf(b.name),
    )
    .map(([c, came]) => ({
      constraint: c.name,
      films: came.length,
      text: c.relaxedText?.(came) ?? '',
    }))
  return relaxed.length > 0 ? { relaxed } : {}
}

/** The Presentes' elo weights with one Pessoa's elo at an unsaved weight (the preview). */
const withOverride = (
  links: ReadonlyMap<string, Readonly<Record<string, number>>>,
  override: LinkWeightOverride | undefined,
): ReadonlyMap<string, Readonly<Record<string, number>>> => {
  if (override === undefined) return links
  const next = new Map(links)
  next.set(override.person, {
    ...links.get(override.person),
    [override.link]: override.weight,
  })
  return next
}

/** What a list used off the default: the merged values without the elo weights, which go by Presente (#1300). */
const usedSettings = (
  merged: ChoiceSettings,
  links: ReadonlyMap<string, Readonly<Record<string, number>>>,
): UsedSettings => {
  const { links: _merged, ...rest } = merged
  return links.size === 0 ? rest : { ...rest, links: Object.fromEntries(links) }
}

/** The recommendation for Presentes already resolved, on an open read connection (Python's `recomendar(conn, ...)`).
 * Warnings go to the request's `Run`; the result carries the ones this call added. */
export const rank = (
  db: Connection,
  options: RankOptions,
): RankEffect<Recommendation> =>
  Effect.gen(function* () {
    // Como o app escolhe (#1000): the Presentes' values in place of the config's, merged, and each one's elo weights for her
    // own Evidências (#1300); the list says the ones off the default.
    const env = yield* Environment
    const { values, defaults, links } = yield* attendeeValues(options.attendees)
    const linkWeights = withOverride(links, options.linkWeight)
    const settings = usedSettings(offDefault(values, defaults), linkWeights)
    const withLinks = { ...options, linkWeights }
    if (isEmpty(settings)) return yield* rankWith(db, withLinks)
    const recommendation = yield* rankWith(db, withLinks).pipe(
      Effect.provideService(Environment, {
        ...env,
        weights: weightsWith(env.weights, values, options.kind ?? 'film'),
      }),
    )
    return { ...recommendation, settings }
  })

/** Why each nominated film of `options.regenerate` would not enter (#1077): only the ranking's preparation and the kept
 * films' removals, with the Presentes' values as `rank` takes them; no order, no Evidence, nothing written. */
export const nominationRefusals = (
  db: Connection,
  options: RankOptions,
): RankEffect<ReadonlyArray<RefusedNomination>> =>
  Effect.gen(function* () {
    const env = yield* Environment
    const { values } = yield* attendeeValues(options.attendees)
    return yield* Effect.gen(function* () {
      const r = yield* prepare(db, options)
      const removed = yield* keptRemovals(r)
      return (yield* refusedIn(r, removed)).refusedNominations ?? []
    }).pipe(
      Effect.provideService(Environment, {
        ...env,
        weights: weightsWith(env.weights, values, options.kind ?? 'film'),
      }),
    )
  })

/** What one signal says of one film. */
interface SignalLines {
  readonly signal: string
  /** Evidence about the Pessoa, but the content path's. */
  readonly person: Evidence[]
  /** The content path's Evidence of an entity. */
  readonly nodes: Evidence[]
  /** The content path's of her Notas, each counted once per film. */
  readonly seeds: Evidence[]
  /** Film lines, about no one. */
  readonly film: Evidence[]
}

/** The signals' Evidence by film, each signal's apart, in the order the signals run. */
const linesBySignal = (
  round: Round,
): RankEffect<ReadonlyMap<string, ReadonlyArray<SignalLines>>> =>
  Effect.gen(function* () {
    const byFilm = new Map<string, SignalLines[]>()
    const add = (
      signal: string,
      kind: 'person' | 'nodes' | 'seeds' | 'film',
      evidence: ReadonlyArray<Evidence>,
    ) => {
      for (const e of evidence) {
        const parts = byFilm.get(e.filmId) ?? []
        if (parts.length === 0) byFilm.set(e.filmId, parts)
        let part = parts.at(-1)
        if (part?.signal !== signal) {
          part = { signal, person: [], nodes: [], seeds: [], film: [] }
          parts.push(part)
        }
        part[kind].push(e)
      }
    }
    for (const signal of SIGNALS) {
      const name = SIGNAL_NAMES.get(signal)
      for (const person of round.attendees)
        if (name === undefined)
          for (const part of yield* contentByPart(round, person)) {
            add(part.part, 'nodes', part.nodes)
            add(part.part, 'seeds', part.seeds)
          }
        else if (signal.forPerson)
          add(name, 'person', yield* signal.forPerson(round, person))
      if (name !== undefined && signal.forFilm)
        add(
          name,
          'film',
          scaledLines(round, signal, yield* signal.forFilm(round)),
        )
    }
    return byFilm
  })

/** A Candidate as `evaluate` reads it in a whole order. */
export interface MeasuredFilm {
  readonly id: string
  readonly key: Key
  readonly evidence: ReadonlyArray<Evidence>
  readonly lines: ReadonlyArray<Evidence>
}

/** One Pessoa's order of every Candidate, and the same without some signals. */
export interface SignalOrders {
  readonly whole: ReadonlyArray<MeasuredFilm>
  /** The films each signal says something of. */
  readonly spokenOf: ReadonlyMap<string, ReadonlySet<string>>
  readonly without: (
    signals: ReadonlySet<string>,
  ) => ReadonlyArray<MeasuredFilm>
}

type LinesByFilm = Effect.Success<ReturnType<typeof linesBySignal>>

/** One film's place from its signals' lines, all of them or all but one's. */
const filmMeasurer =
  (r: Ranking, parts: LinesByFilm, moods: MoodSupport | null) =>
  (id: string, without?: ReadonlySet<string>): MeasuredFilm => {
    const left = (parts.get(id) ?? []).filter((p) => !without?.has(p.signal))
    const seeds = left.flatMap((p) => p.seeds)
    const evidence = [
      // In the order `rank` has them: the content path runs first.
      ...left.flatMap((p) => p.nodes),
      ...(seeds.length > 1 ? strongestSeeds(seeds, r.weights) : seeds),
      ...left.flatMap((p) => p.person),
    ]
    const lines = left.flatMap((p) => p.film)
    const { item } = orderedFilm(
      r,
      {
        byFilm: new Map([[id, evidence]]),
        ofFilm: new Map([[id, lines]]),
        moods,
        adjustment: new Map(),
      },
      id,
    )
    return { id, key: item.key, evidence, lines }
  }

const filmsSpokenOf = (r: Ranking, parts: LinesByFilm) => {
  const spokenOf = new Map<string, Set<string>>()
  for (const [id, lines] of parts)
    if (r.round.candidates.has(id))
      for (const { signal } of lines) {
        const films = spokenOf.get(signal)
        if (films === undefined) spokenOf.set(signal, new Set([id]))
        else films.add(id)
      }
  return spokenOf
}

/** Two orders in one. The key ends in the film's id, so no two are equal. */
const merged = (
  a: ReadonlyArray<MeasuredFilm>,
  b: ReadonlyArray<MeasuredFilm>,
): ReadonlyArray<MeasuredFilm> => {
  const out: MeasuredFilm[] = []
  let next = 0
  for (const film of a) {
    while (next < b.length && byKey(b[next]!, film) < 0) out.push(b[next++]!)
    out.push(film)
  }
  return [...out, ...b.slice(next)]
}

/** The order of every Candidate with every signal, and without each (#3822): the signals run once, and only the films a
 * signal spoke of are ordered again. Before the on-demand sources, so without the critics' score. */
export const signalOrders = (
  db: Connection,
  options: RankOptions,
): RankEffect<SignalOrders> =>
  Effect.gen(function* () {
    const env = yield* Environment
    const { values, links } = yield* attendeeValues(options.attendees)
    const weights = weightsWith(env.weights, values, options.kind ?? 'film')
    const linkWeights = withOverride(links, options.linkWeight)
    return yield* Effect.gen(function* () {
      const r = yield* prepare(db, { ...options, linkWeights })
      const parts = yield* linesBySignal(r.round)
      const moods = yield* moodSupport(r.round)
      const measured = filmMeasurer(r, parts, moods)
      const whole = [...r.round.candidates.keys()]
        .map((id) => measured(id))
        .sort(byKey)
      const spokenOf = filmsSpokenOf(r, parts)
      return {
        whole,
        spokenOf,
        without: (signals: ReadonlySet<string>) => {
          const spoken = new Set(
            [...signals].flatMap((signal) => [...(spokenOf.get(signal) ?? [])]),
          )
          if (spoken.size === 0) return whole
          return merged(
            whole.filter((film) => !spoken.has(film.id)),
            [...spoken].map((id) => measured(id, signals)).sort(byKey),
          )
        },
      }
    }).pipe(Effect.provideService(Environment, { ...env, weights }))
  })

/** Links to add to the engine, each with its weight (#3824). */
export type AddedLinks = ReadonlyArray<readonly [ContentLink, number]>

/** The order of every Candidate today, and with each of `variants` added; `visit` gets them one at a time. */
export const addedOrders = <R>(
  db: Connection,
  options: RankOptions,
  variants: ReadonlyArray<AddedLinks>,
  visit: (
    variant: number,
    order: ReadonlyArray<MeasuredFilm>,
    spoken: ReadonlySet<string>,
  ) => Effect.Effect<void, never, R>,
) =>
  Effect.gen(function* () {
    const { round, ...rest } = yield* prepare(db, options)
    const r: Ranking = { round, ...rest }
    const person = options.attendees[0]!
    const parts = yield* linesBySignal(round)
    const moods = yield* moodSupport(round)
    const measured = filmMeasurer(r, parts, moods)
    const whole = [...round.candidates.keys()]
      .map((id) => measured(id))
      .sort(byKey)
    yield* visit(-1, whole, new Set())
    const lines = new Map<
      ContentLink,
      Effect.Success<ReturnType<typeof newLinkEvidence>>
    >()
    for (const [at, variant] of variants.entries()) {
      for (const [link] of variant)
        if (!lines.has(link))
          lines.set(link, yield* newLinkEvidence(round, person, link))
      const spoken = new Set(
        variant.flatMap(([link]) => [...lines.get(link)!.keys()]),
      )
      const added = new Map(parts)
      const scaled = (e: Evidence, weight: number) => ({
        ...e,
        base: e.base * weight,
      })
      const again: MeasuredFilm[] = []
      for (const id of spoken) {
        if (!round.candidates.has(id)) continue
        added.set(id, [
          ...(parts.get(id) ?? []),
          ...variant.flatMap(([link, weight]) => {
            const of = lines.get(link)!.get(id)
            return of
              ? [
                  {
                    signal: link,
                    person: [],
                    nodes: of.nodes.map((e) => scaled(e, weight)),
                    seeds: of.seeds.map((e) => scaled(e, weight)),
                    film: [],
                  },
                ]
              : []
          }),
        ])
        const film = filmMeasurer(r, added, moods)(id)
        added.delete(id)
        again.push(film)
      }
      yield* visit(
        at,
        merged(
          whole.filter((film) => !spoken.has(film.id)),
          again.sort(byKey),
        ),
        spoken,
      )
      for (const link of lines.keys())
        if (!variants.slice(at + 1).some((v) => v.some(([l]) => l === link)))
          lines.delete(link)
    }
  })

const rankWith = (
  db: Connection,
  options: RankOptions,
): RankEffect<Recommendation> =>
  Effect.gen(function* () {
    const run = yield* Run
    const warningsBefore = (yield* run.warnings).length
    const r = yield* prepare(db, options)
    const removed = yield* keptRemovals(r)
    const signals = yield* signalEvidence(r.round)
    return yield* finishRanking(r, signals, removed, warningsBefore)
  })

const placedFilms = Effect.fnUntraced(function* (
  r: Ranking,
  finish: Finish,
  placement: Placement,
) {
  const films: RecommendedFilm[] = []
  const genres = r.shelf?.genres
  if (genres) {
    const missing = placement.placed
      .map(([, item]) => item.id)
      .filter((id) => !genres.has(id))
    if (missing.length) {
      const found = yield* headerGenres(r.db, missing)
      for (const id of missing) genres.set(id, found.get(id) ?? [])
    }
  }
  for (const [position, item] of placement.placed)
    films.push(yield* recommendedFilm(r, finish, position, item, genres))
  return films
})

const rankingWarnings = Effect.fnUntraced(function* (
  r: Ranking,
  finish: Finish,
  films: readonly RecommendedFilm[],
  removed: ReadonlyMap<string, RemovalCause>,
) {
  const { run, options } = r
  for (const film of films) {
    const off = offMoods(finish.moods, film.id)
    if (off !== null && film.nominatedBy !== undefined)
      yield* run.warn(
        `${film.title} não é ${off}: entrou pela Indicação de ${nominatorNames(film.nominatedBy.map((p) => finish.names.get(p) ?? p))}.`,
      )
  }
  for (const warning of r.asked.listWarnings(films.length, options.count))
    yield* run.warn(warning)
  if (options.regenerate !== undefined)
    for (const [filmId, cause] of removed)
      if (!isNew(options.regenerate, filmId))
        yield* run.warn(keptWarning(options.regenerate, filmId, cause))
})

const retryFilms = Effect.fnUntraced(function* (
  r: Ranking,
  ordered: readonly Ordered[],
  screen: readonly Ordered[],
  retry: VotingRetry,
  size: number,
) {
  const eligible = new Map(
    [...ordered, ...screen]
      .filter((item) => item.tier === 0 && !retry.excluded.has(item.id))
      .map((item) => [item.id, item]),
  )
  const priority = new Set([...retry.unreviewed, ...screen.map(idOf)])
  return yield* fill(
    r,
    [...priority].flatMap((id) => eligible.get(id) ?? []),
    size,
  )
})

// Keep the request's order on screen. For the extra places, maximize the
// lowest individual utility, breaking ties in the recommendation order.
const votingDeckOf = Effect.fnUntraced(function* (
  r: Ranking,
  ordered: readonly Ordered[],
  placement: Placement,
) {
  const size = Math.min(20, 8 + 3 * (r.options.attendees.length - 2))
  const screen = placement.placed.map(([, item]) => item)
  const retry = r.options.forVoting
  const first =
    typeof retry === 'object'
      ? yield* retryFilms(r, ordered, screen, retry, size)
      : screen.filter((item) => item.tier === 0).slice(0, size)
  const shown = new Set([...screen, ...first].map(idOf))
  if (typeof retry === 'object') for (const id of retry.excluded) shown.add(id)
  const pool =
    first.length === size
      ? []
      : ordered.filter(
          (item) => item.tier === 0 && !shown.has(item.id) && !r.kept(item.id),
        )
  const scored = pool.map((item) => ({
    item,
    floor: ruleKey(DEFAULT_RULE, item.utilities)?.[0] ?? -Infinity,
  }))
  scored.sort((a, b) => b.floor - a.floor)
  const extras = yield* fill(
    r,
    scored.map((s) => s.item),
    size - first.length,
    first,
  )
  return [...first, ...extras].map(({ film }, i) => ({
    id: film.id,
    title: film.title,
    position: i + 1,
  }))
})

const finishRanking = (
  r: Ranking,
  signals: Effect.Success<ReturnType<typeof signalEvidence>>,
  removed: Map<string, RemovalCause>,
  warningsBefore: number,
  order?: ReturnType<typeof orderFilms>,
) =>
  Effect.gen(function* () {
    const { db, options } = r
    const { group, adjustment } = yield* satisfactionOf(r)
    const byRule = order ?? orderFilms(r, { ...signals, adjustment })
    const tagRemoved = yield* tagRemovals(r, adjustment, byRule.ordered)
    const { ordered, unweighed, ofFilm } = yield* withCritics(
      r,
      byRule,
      signals.ofFilm,
    )
    const placement = yield* placeFilms(r, ordered, removed)
    const finish: Finish = {
      ofFilm,
      group,
      adjustment,
      ...satisfactionPositions(r, ordered, unweighed, placement),
      names: yield* personNames(
        db,
        adjustment,
        options.regenerate?.nominated !== undefined,
      ),
      betIds: placement.betIds,
      cautiousBets: placement.cautiousBets,
      moods: signals.moods,
    }
    const films = yield* placedFilms(r, finish, placement)
    yield* rankingWarnings(r, finish, films, removed)
    const result = yield* recommendation(r, {
      films,
      removed,
      group,
      warningsBefore,
      tagRemoved,
    })
    if (!options.forVoting || options.attendees.length < 2) return result
    return { ...result, votingDeck: yield* votingDeckOf(r, ordered, placement) }
  })

const meetsCatalogDefaults = (film: Candidate, defaults: Weights['catalog']) =>
  film.kind === 'film' &&
  film.votes >= defaults.min_votes &&
  (film.imdbRating === null || film.imdbRating >= defaults.min_imdb_rating)

const watchlistSelection = Effect.fnUntraced(function* (
  connection: Connection,
  listed: ReadonlySet<string>,
  pool: ReadonlyMap<string, Candidate>,
  weights: Weights,
  defaults: Weights['catalog'],
) {
  if (!listed.size) return undefined
  const films = new Map<string, Candidate>()

  const same =
    defaults.min_votes === weights.catalog.min_votes &&
    defaults.min_imdb_rating === weights.catalog.min_imdb_rating
  const source = same ? pool : yield* catalogFilms(connection, [...listed])
  for (const id of [...listed].sort()) {
    const film = source.get(id)
    if (film && meetsCatalogDefaults(film, defaults)) films.set(id, film)
  }
  return { films, popular: [...films.keys()] }
})

const prepareShelves = Effect.fnUntraced(function* (
  db: Connection,
  options: RankOptions,
  loaded: NonNullable<Parameters<typeof prepare>[2]>,
  moods: readonly string[],
  watchlist: CandidateSelection | undefined,
) {
  const prepareShelf = (mood?: string, selection?: CandidateSelection) =>
    Effect.gen(function* () {
      const constraints = yield* readConstraints({
        unseen: true,
        ...(mood && { onlyMoods: [mood] }),
      })
      return yield* prepare(
        db,
        {
          ...options,
          constraints,
          ...(mood && { moods: [mood] }),
          ...(selection && { selection }),
        },
        loaded,
      )
    })

  const [base, climates, list] = yield* Effect.all(
    [
      prepareShelf(),
      Effect.forEach(moods, (name) => prepareShelf(name), {
        concurrency: 'unbounded',
      }),
      watchlist ? prepareShelf(undefined, watchlist) : Effect.undefined,
    ],
    { concurrency: 'unbounded' },
  )
  return { base, climates, list }
})

const shelfEvidence = Effect.fnUntraced(function* (
  base: Ranking,
  climates: readonly Ranking[],
  list: Ranking | undefined,
) {
  const candidates = new Map(base.round.candidates)
  for (const r of [...climates, list])
    if (r) for (const [id, film] of r.round.candidates) candidates.set(id, film)
  const round = { ...base.round, candidates }
  // One read at a time: `batchReads` would join the reads of every signal and
  // Clima into one statement, which took over a second with a cold disk
  // (#2632).
  const shared = yield* signalEvidence(round)
  const lines = yield* Effect.forEach(climates, (r) =>
    Effect.forEach(r.round.moods, (m) => moodLines(r.round, m)),
  )
  const state: NonNullable<Ranking['shelf']> = {
    round,
    genres: new Map(),
    utilities: new Map(),
  }
  const plain = orderFilms(
    { ...base, shelf: state },
    { ...shared, adjustment: new Map() },
  )
  return { shared, lines, state, plain }
})

const prepareShelfRanking = Effect.fnUntraced(function* (
  connection: Connection,
  person: string,
  moods: readonly string[],
  count: number,
) {
  const env = yield* Environment
  const attendees = [person]
  const { values, links } = yield* attendeeValues(attendees)
  const weights = weightsWith(env.weights, values, 'film')
  const pool = yield* chooseCandidates(connection, weights)
  const db = batchReads(connection)
  const [rows, scale] = yield* Effect.all(
    [
      db.all(
        'SELECT DISTINCT filme_id FROM watchlist WHERE pessoa = ?',
        person,
      ),
      readRatingScale(db, person, weights),
    ],
    { concurrency: 'unbounded' },
  )
  const scales = new Map([[person, scale]])
  const listed = new Set(rows.map((row) => text(row, 'filme_id')))
  const selection = yield* watchlistSelection(
    connection,
    listed,
    pool,
    weights,
    env.weights.catalog,
  )
  const environment = { ...env, weights }
  const { base, climates, list } = yield* prepareShelves(
    db,
    { attendees, count, linkWeights: links },
    { pool, scales },
    moods,
    selection,
  ).pipe(Effect.provideService(Environment, environment))
  const { shared, lines, state, plain } = yield* shelfEvidence(
    base,
    climates,
    list,
  ).pipe(Effect.provideService(Environment, environment))
  return { base, climates, list, shared, lines, state, plain, environment }
})

/** Prepare each shelf's restrictions separately (a Clima may lift a Veto). The union pays for the personal evidence and
 * predictions once. The watchlist keeps the catalog defaults it used before personal settings. */
export const shelfRanker = (
  connection: Connection,
  person: string,
  moods: readonly string[],
  count: number,
) =>
  Effect.gen(function* () {
    const { base, climates, list, shared, lines, state, plain, environment } =
      yield* prepareShelfRanking(connection, person, moods, count)
    return (
      key: 'for_you' | 'mood' | 'watchlist' | 'bet',
      skip: ReadonlySet<string>,
      mood?: string,
      storedPredictions?: ReadonlyMap<string, BetOdds>,
    ) =>
      Effect.gen(function* () {
        const index = moods.indexOf(mood ?? '')
        const shelf =
          key === 'watchlist' ? list : key === 'mood' ? climates[index] : base
        if (!shelf) return []
        const r = {
          ...shelf,
          shelf: state,
          options: {
            ...shelf.options,
            count: count + skip.size,
            bestBets: key === 'bet',
            ...(storedPredictions && { storedPredictions }),
          },
        }
        const signals = signalsForShelf(r, shared, lines[index]?.flat() ?? [])
        const result = yield* finishRanking(
          r,
          signals,
          new Map(),
          0,
          shelf === base ? plain : undefined,
        ).pipe(Effect.provideService(Environment, environment))
        return result.films.filter((f) => !skip.has(f.id)).slice(0, count)
      })
  })

const signalsForShelf = (
  r: Ranking,
  shared: Effect.Success<ReturnType<typeof signalEvidence>>,
  lines: readonly Evidence[],
) => {
  const { candidates, moods } = r.round
  if (!moods.length && !r.options.selection) return shared
  const within = (map: ByFilm) =>
    new Map([...map].filter(([id]) => candidates.has(id)))
  const ofFilm = within(shared.ofFilm)
  // Clima is the first signal. Keep its position for sums and display.
  for (const line of lines)
    ofFilm.set(line.filmId, [line, ...(ofFilm.get(line.filmId) ?? [])])
  return {
    byFilm: within(shared.byFilm),
    ofFilm,
    moods: moods.length
      ? { moods, backed: new Set(lines.map((e) => e.filmId)) }
      : null,
  }
}
