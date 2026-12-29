import { kindFieldsOf, kindStateOf, type KindFields } from './kind-choices.ts'
import type { CardProgress, TitleCard } from './title-card.ts'

// Para ver's view model [to watch] (#3682, ADR 0017): what a Pessoa still has to watch, the same on the site, the
// phone and the TV. The server builds it once (frontend/src/platform/to-watch.ts). Client-safe.

const SITUATIONS = [
  'comecados',
  'minha-lista',
  // The shows she put aside (#4190), each only there.
  'pausadas',
  'larguei',
] as const

/** What an address and a request say of the page; a field left out is every title, the latest touched first. */
export type ToWatchFields = KindFields & {
  readonly situacao?: (typeof SITUATIONS)[number]
  /** Explorar's words. */
  readonly ordem?: 'prevista' | 'curtos' | 'titulo'
}

const oneOf = <T extends string>(words: readonly T[], value: unknown) =>
  words.find((word) => word === value)

/** The fields of an address or of an app's request, without what is none of them. */
export function toWatchFields(
  source: Readonly<Record<string, unknown>>,
): ToWatchFields {
  const situacao = oneOf(SITUATIONS, source.situacao)
  const ordem = oneOf(['prevista', 'curtos', 'titulo'], source.ordem)
  return {
    ...kindFieldsOf(kindStateOf(source)),
    ...(situacao && { situacao }),
    ...(ordem && { ordem }),
  }
}

/** One title. A started one says where she stopped, as Continuar assistindo does, and pressing it resumes; pressing any
 * other opens its page. */
export type ToWatchCard = TitleCard &
  Pick<CardProgress, 'position' | 'lengthMs'> & {
    started?: true
    /** The Casa she played it in. */
    household?: string
    /** The episode to watch, of a started série. */
    episode?: {
      episode: string
      code: string
      season: number | null
      number: number | null
      title: string
    }
  }

export type ToWatchView = {
  films: ToWatchCard[]
  /** How many titles there are under the filters, on every page. */
  total: number
  /** The `cursor` of the next page; null on the last. */
  next: string | null
  /** How many séries she paused or left, when there are any: no filter but theirs has them. */
  aside?: number
  /** In the order of the Nota prevista, while her first one is computed: the page is by votes. */
  computing?: true
}

/** The answer of a route, as an app reads it. */
export function toWatchView(answer: unknown): ToWatchView {
  const view = answer as ToWatchView | null
  if (
    !Array.isArray(view?.films) ||
    typeof view.total !== 'number' ||
    (view.next !== null && typeof view.next !== 'string')
  )
    throw new Error('Invalid to-watch response')
  return view
}

export type EpisodeChoice = { episode: string; code: string; title: string }

export type EpisodeTracking = {
  read: (show: string) => Promise<readonly EpisodeChoice[]>
  save: (
    show: string,
    episode: string,
    through: boolean,
    requestId: string,
  ) => Promise<void>
}
