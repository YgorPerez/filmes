// A signal [sinal]: one way a Fato becomes Evidence in the recommendation
// (`recomendacao/sinais/`). A Pessoa signal speaks of one Presente; a film
// signal (Clima, group or alone, IMDb rating) speaks of no one and only adds
// a bonus to the order. Both return Evidence on the round's Candidates only.

import type { Effect } from 'effect'
import { pythonError } from '../../compat/python-error.ts'
import type { Evidence } from '../../evidence/Evidence.ts'
import type { GenreLabel } from '../../catalog/genre-label.ts'
import type { RatingScale } from '../../evidence/ruler.ts'
import type { DataStore } from '../../data/DataStore.ts'
import type { Environment } from '../../runtime/Environment.ts'
import type { EngineError } from '../../runtime/EngineError.ts'
import type { Weights } from '../../runtime/Weights.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { Candidate } from '../candidates.ts'
import type { Mood } from '../moods.ts'
import type { Link } from '../../evidence/strength.ts'
import type { Tag } from '../tag-vocabulary.ts'
import type { SliderName } from '../panel/index.ts'

/** What the signals get (Python's `Rodada`). */
export interface Round {
  readonly db: Connection
  readonly weights: Weights
  /** `YYYY-MM-DD`, the request's. */
  readonly today: string
  /** Left after the Vetos and the Restrições, in id order. */
  readonly candidates: ReadonlyMap<string, Candidate>
  readonly attendees: ReadonlyArray<string>
  /** The Climas asked for, in the order asked. */
  readonly moods: ReadonlyArray<Mood>
  /** Each slider of the Painel and the number of its step (#481), the
   * default one when the request left it out. */
  readonly panel: ReadonlyMap<SliderName, number>
  readonly refillMoods?: {
    readonly moods: ReadonlyArray<Mood>
    readonly kept: (filmId: string) => boolean
  }
  /** The tags asked for (`tags`, #587), in the order asked. */
  readonly tags: ReadonlyArray<Tag>
  /** Each Presente's Escala, read once for the round: every signal reads
   * her Notas on the same scale. */
  readonly scales: ReadonlyMap<string, RatingScale>
  /** The Lista da Casa of the Session's Casa (#502): film → the name of
   * who put it there. */
  readonly householdList?: ReadonlyMap<string, string>
  /** The request speaks of the year (a year Restrição; the Novo ↔
   * Clássico slider of map #455 too): the Época do grupo stays off. */
  readonly yearAsked?: boolean
  /** The Session being redone, which the Trocado recente leaves out. */
  readonly session?: string
  /** Each Presente's elo weights off the default (#1300), by slug: they
   * weigh only her own Evidências. A Presente without an entry, or an elo
   * she left at the default, takes `[path.weight]`. */
  readonly linkWeights?: ReadonlyMap<string, Readonly<Record<string, number>>>
  /** A Wikidata genre's label as an Evidência line says it (#1034,
   * #1058): null when it has no Portuguese words, and the line is left
   * out. Without it, the label as it is. */
  readonly genreLabel?: GenreLabel
  /** A TMDB keyword's label (#1404), or undefined: a keyword with none is
   * never named in a line. Without it, no keyword is named. */
  readonly keywordLabel?: (keyword: string) => string | undefined
}

/** One Pessoa's elo at a weight she has not saved: the preview of an elo
 * weight (#544, #1300). */
export interface LinkWeightOverride {
  readonly person: string
  readonly link: Link
  readonly weight: number
}

/** The Escala of a Presente of the round. */
export const scaleOf = (
  round: Pick<Round, 'scales'>,
  person: string,
): RatingScale => {
  const scale = round.scales.get(person)
  if (scale === undefined) throw pythonError('KeyError', `'${person}'`)
  return scale
}

export type SignalEffect = Effect.Effect<
  ReadonlyArray<Evidence>,
  EngineError | SqliteError,
  Environment | DataStore
>

export interface Signal {
  /** Python's module name: the signals run in its alphabetical order, and
   * that order is the order of the Evidence (R8). */
  readonly module: string
  /** Evidence about one Presente. */
  readonly forPerson?: (round: Round, person: string) => SignalEffect
  /** Film lines, about no one (`person` null). */
  readonly forFilm?: (round: Round) => SignalEffect
  /** Whether the film lines are a request bonus, what the request asked
   * for: the Pedido ↔ Gosto slider multiplies them (#490). */
  readonly requested?: boolean
  /** Whether the film lines are a bonus for the film's acclaim: the
   * Aclamado ↔ Tanto faz slider multiplies them (#1007). */
  readonly acclaim?: boolean
}

const candidateLists = new WeakMap<ReadonlyMap<string, Candidate>, string>()

/** The round's Candidate ids as a JSON list, for
 * `filme_id IN (SELECT value FROM json_each(?))`: a signal asks SQL for
 * the Candidates' rows only instead of handing the whole catalog to JS.
 * Built once per round. */
export const candidatesJson = (round: Round): string => {
  const cached = candidateLists.get(round.candidates)
  if (cached !== undefined) return cached
  const list = JSON.stringify([...round.candidates.keys()])
  candidateLists.set(round.candidates, list)
  return list
}
