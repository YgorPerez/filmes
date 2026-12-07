// Meu gosto's tabs (#926, map #919): the page was one 3,800 px column, so it
// splits in five, each a link (`?aba=`) that works without the JavaScript.
// Gosto is the page as it opens; Ajustes holds what fine-tunes her taste
// (the Ajustes, the Declarados and the Relatos), once a fold at Gosto's foot
// (#1044); Dados e apps holds the connector, Stremio and her package;
// Avisos, her browsers; Conta, her name, her Perfil, who keeps her, whom she
// blocks and, last, Excluir minha conta.
//
// A form comes back to the tab that posted it without naming it: the
// query it comes back with already says which ficha it was (`em`) or what
// it did (`perfil`, `restauro`, `moderacao`, `stremio`...).

import { MY_TASTE } from './paths'
import { sectionOfSpot } from './person-action'

export const MY_TASTE_TABS = [
  'gosto',
  'afinar',
  'dados',
  'avisos',
  'conta',
] as const
export type MyTasteTab = (typeof MY_TASTE_TABS)[number]

const isTab = (value: unknown): value is MyTasteTab =>
  typeof value === 'string' &&
  (MY_TASTE_TABS as readonly string[]).includes(value)

/** The fichas outside Gosto, by the spot a form comes back to. */
const SPOT_TABS: Partial<Record<string, MyTasteTab>> = {
  nome: 'conta',
  cuidam: 'conta',
  ajustes: 'afinar',
  declarados: 'afinar',
  relatos: 'afinar',
}

/** An item of Ajustes edited in place (`?editar=`, `?item=`): a Declarado
 * or a Relato of her file. */
const isRefineItem = (value: unknown) =>
  typeof value === 'string' && /^(declarados|relatos):/.test(value)

/** What a query that is not a spot says of the tab it came from. */
const ANSWER_TABS: ReadonlyArray<readonly [string, MyTasteTab]> = [
  ['perfil', 'conta'],
  ['moderacao', 'conta'],
  ['moderacao-erro', 'conta'],
  ['restaurar', 'dados'],
  ['restauro', 'dados'],
  ['restauro-erro', 'dados'],
  ['stremio', 'dados'],
]

/** The tab the query opens: `aba` when it names one, else the one the last
 * form posted from, else Gosto. */
export function myTasteTab(search: Record<string, unknown>): MyTasteTab {
  if (isTab(search.aba)) return search.aba
  if (typeof search.em === 'string')
    return SPOT_TABS[sectionOfSpot(search.em)] ?? 'gosto'
  if (isRefineItem(search.editar) || isRefineItem(search.item)) return 'afinar'
  if (search.erro === 'meus-dados') return 'dados'
  const answer = ANSWER_TABS.find(([key]) => search[key] !== undefined)
  return answer?.[1] ?? 'gosto'
}

/** A tab's address; Gosto is Meu gosto's own. With `at`, the ficha in it
 * (`#conector`). */
export const myTastePath = (tab: MyTasteTab, at?: string) =>
  `${tab === 'gosto' ? MY_TASTE : `${MY_TASTE}?aba=${tab}`}${at ? `#${at}` : ''}`
