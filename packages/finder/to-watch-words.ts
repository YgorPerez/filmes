import type { ExploreChoice } from './explore-chrome.ts'
import type { TitleKindName } from '@filmes/engine/title-word'
import { EXPLORE_WORDS } from './explore-words.ts'
import { SORT_LABELS } from './filter-options.ts'
import { anyKind } from './kind-choices.ts'
import type { ShowState } from './show-state.ts'
import type { ToWatchCard, ToWatchFields } from './to-watch.ts'
import { plural } from './words.ts'

// Para ver [to watch] (#3539): its words, its choices and when a card leaves
// it, the same on the site, the phone and the TV. Client-safe.

export const TO_WATCH = {
  title: 'Para ver',
  count: (n: number) => plural(n, 'título', 'títulos'),
  /** What the choice of a situation is about, for a screen reader. */
  situation: 'O que mostrar',
  situations: {
    todos: 'Todos',
    comecados: 'Começados',
    'minha-lista': 'Minha lista',
    pausadas: 'Pausadas',
    larguei: 'Larguei',
  },
  sorts: {
    recentes: 'Mais recentes',
    prevista: SORT_LABELS.prevista,
    curtos: SORT_LABELS.curtos,
    titulo: SORT_LABELS.titulo,
  },
  computing: EXPLORE_WORDS.computing,
  /** The way to the page from the row of its posters. */
  all: 'Ver todos',
  allLabel: 'Ver todos: Para ver',
  /** Nothing saved nor started. */
  empty: {
    title: 'Nada para ver ainda',
    body: 'O que você põe em Minha lista e o que começa a ver aparecem aqui.',
    explore: 'Ir para Explorar',
  },
  /** Nothing but the séries she put aside, each under its own filter. */
  onlyAside:
    'As séries que você pausou ou largou estão em Pausadas e em Larguei.',
  /** The filters leave nothing. */
  filtered: {
    title: EXPLORE_WORDS.none,
    body: 'Tire os filtros para ver tudo o que falta.',
    clear: 'Tirar os filtros',
  },
  pages: {
    more: 'Mais títulos',
    loading: 'Carregando mais títulos…',
    failed: 'Não deu para trazer mais títulos.',
  },
} as const

type Situation = NonNullable<ToWatchFields['situacao']>
type Sort = NonNullable<ToWatchFields['ordem']>

const choice = <T extends string>(
  key: T,
  label: string,
  on: boolean,
  next: ToWatchFields,
): ExploreChoice<ToWatchFields> => ({ key, label, on, next })

/** Todos, Começados, Minha lista, Pausadas or Larguei: one of them, the kinds and the order as they are. */
export function situationChoices(
  fields: ToWatchFields,
): ExploreChoice<ToWatchFields>[] {
  const { situacao: now, ...rest } = fields
  const names = Object.entries(TO_WATCH.situations) as [
    Situation | 'todos',
    string,
  ][]
  return names.map(([key, label]) =>
    choice(
      key,
      label,
      key === (now ?? 'todos'),
      key === 'todos' ? rest : { ...rest, situacao: key },
    ),
  )
}

/** The orders, the default one first, which is never written. */
export function toWatchSorts(
  fields: ToWatchFields,
): ExploreChoice<ToWatchFields>[] {
  const { ordem: now, ...rest } = fields
  const names = Object.entries(TO_WATCH.sorts) as [Sort | 'recentes', string][]
  return names.map(([key, label]) =>
    choice(
      key,
      label,
      key === (now ?? 'recentes'),
      key === 'recentes' ? rest : { ...rest, ordem: key },
    ),
  )
}

/** The kinds its filter offers. */
export const TO_WATCH_KINDS: readonly TitleKindName[] = [
  'film',
  'show',
  'anime',
]

/** Whether a situation or a kind is on; the order leaves nothing out. */
export const toWatchFiltered = (fields: ToWatchFields) =>
  fields.situacao !== undefined || anyKind(fields)

/** The fields with no filter, in the order that is on. */
export const withoutFilters = ({ ordem }: ToWatchFields): ToWatchFields =>
  ordem ? { ordem } : {}

/** What she said of a card in its sheet. */
export type ToWatchSaid = {
  /** She gave it a Já vi or a Nota there, and has not taken it back. */
  readonly seen: boolean
  /** The list of hers it is on now. */
  readonly watchlist?: string | null
  /** She takes it out of Continuar assistindo. */
  readonly removed: boolean
  /** Pausado, Larguei or neither, as it is now; absent, as the card has it. */
  readonly state?: ShowState | null
}

/** What becomes of a card once its sheet closes: it `leaves`, it `stays`, or
 * the page is read again (`read`), as it stays and is no longer a started one. */
export function afterSheet(
  card: Pick<ToWatchCard, 'started' | 'watchlist' | 'state'>,
  { seen, watchlist, removed, state }: ToWatchSaid,
  { situacao }: ToWatchFields = {},
): 'leaves' | 'stays' | 'read' {
  // Each of the two has a filter of its own, and is out of every other.
  if (state !== undefined && state !== (card.state ?? null)) return 'leaves'
  // What else she says of the title takes no Pausado nor Larguei off.
  if (card.state) return 'stays'
  if (seen) return 'leaves'
  const listed = watchlist != null
  if (!card.started) return card.watchlist && !listed ? 'leaves' : 'stays'
  if (!removed) return 'stays'
  return listed && situacao !== 'comecados' ? 'read' : 'leaves'
}
