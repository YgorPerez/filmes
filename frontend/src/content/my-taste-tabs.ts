// Meu gosto's parts (#926, map #919). Meu gosto holds only her taste, in two
// tabs, each a link (`?aba=`) that works without the JavaScript (#1419,
// map #1209): Gosto is the page as it opens; O que você disse holds what she
// said of her taste (the Vetos, the Declarados and the Relatos), where the
// Ajustes were until they went into Como o app escolhe (#1300). Dados e apps
// (the connector, Stremio and her package) and Conta (her name, her Perfil,
// her browsers' Avisos, who keeps her, whom she blocks and, last, Excluir
// minha conta) are pages of their own, reached from Você's rows: they were
// tabs here too, so the same places were a tap away from two menus.
//
// A form comes back to the page that posted it without naming it: the
// query it comes back with already says which ficha it was (`em`) or what
// it did (`perfil`, `restauro`, `moderacao`, `stremio`...). One that comes
// back to Meu gosto with a ficha of Dados or Conta goes on to that page,
// as the old `?aba=dados` and `?aba=conta` links do.

import { MY_TASTE } from './paths'

/** Meu gosto's tabs. */
export const MY_TASTE_TABS = ['gosto', 'disse'] as const
export type MyTasteTab = (typeof MY_TASTE_TABS)[number]

/** Every part: the two tabs and the two pages that were tabs. */
export type MyTastePart = MyTasteTab | 'dados' | 'conta'

const PARTS: readonly MyTastePart[] = ['gosto', 'disse', 'dados', 'conta']

const isPart = (value: unknown): value is MyTastePart =>
  typeof value === 'string' && (PARTS as readonly string[]).includes(value)

/** The pages Dados e apps and Conta (#1419). */
export const MY_DATA_PAGE = `${MY_TASTE}/dados`
export const ACCOUNT_PAGE = `${MY_TASTE}/conta`

/** The fichas outside Gosto, by the spot a form comes back to. */
const SPOT_PARTS: Partial<Record<string, MyTastePart>> = {
  nome: 'conta',
  cuidam: 'conta',
  vetos: 'disse',
  declarados: 'disse',
  relatos: 'disse',
}

/** An item of O que você disse edited in place (`?editar=`, `?item=`): a
 * Veto, a Declarado or a Relato of her file. */
const isSaidItem = (value: unknown) =>
  typeof value === 'string' && /^(vetos|declarados|relatos):/.test(value)

/** The tabs that went away, and where their links land: the Ajustes tab
 * became O que você disse (#1300), and Avisos went into Conta (#1364). */
const OLD_TABS: Partial<Record<string, MyTastePart>> = {
  afinar: 'disse',
  avisos: 'conta',
}

/** The part an `aba` names, an old name too; undefined for none. */
export const myTasteTabParam = (value: unknown): MyTastePart | undefined =>
  isPart(value)
    ? value
    : typeof value === 'string'
      ? OLD_TABS[value]
      : undefined

/** What a query that is not a spot says of the part it came from. */
const ANSWER_PARTS: ReadonlyArray<readonly [string, MyTastePart]> = [
  ['perfil', 'conta'],
  ['moderacao', 'conta'],
  ['moderacao-erro', 'conta'],
  ['restaurar', 'dados'],
  ['restauro', 'dados'],
  ['restauro-erro', 'dados'],
  ['stremio', 'dados'],
]

/** The part the query opens: `aba` when it names one, else the one the
 * last form posted from, else Gosto. */
export function myTasteTab(search: Record<string, unknown>): MyTastePart {
  const named = myTasteTabParam(search.aba)
  if (named) return named
  if (typeof search.em === 'string') return SPOT_PARTS[search.em] ?? 'gosto'
  if (isSaidItem(search.editar) || isSaidItem(search.item)) return 'disse'
  if (search.erro === 'meus-dados') return 'dados'
  const answer = ANSWER_PARTS.find(([key]) => search[key] !== undefined)
  return answer?.[1] ?? 'gosto'
}

const PART_PATHS: Readonly<Record<MyTastePart, string>> = {
  gosto: MY_TASTE,
  disse: `${MY_TASTE}?aba=disse`,
  dados: MY_DATA_PAGE,
  conta: ACCOUNT_PAGE,
}

/** A part's address: a tab of Meu gosto, or the page Dados or Conta. With
 * `at`, the ficha in it (`#conector`). */
export const myTastePath = (part: MyTastePart, at?: string) =>
  `${PART_PATHS[part]}${at ? `#${at}` : ''}`

/** Where a Meu gosto address that opens Dados or Conta goes now (#1419):
 * the page, with the rest of its query (`?em=nome`, without `aba`); null
 * when it opens one of Meu gosto's tabs. `query` is the address's own,
 * as the browser sent it. */
export function movedPart(query: string): string | null {
  const params = new URLSearchParams(query)
  const part = myTasteTab(Object.fromEntries(params))
  if (part !== 'dados' && part !== 'conta') return null
  params.delete('aba')
  const rest = params.toString()
  return `${PART_PATHS[part]}${rest ? `?${rest}` : ''}`
}
