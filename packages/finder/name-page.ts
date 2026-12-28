import type { TitleKindName } from '@filmes/engine/title-word'
import type { Discovery } from './discovery'
import type { FacetCounts } from './facet-page.ts'
import { SORT_LABELS } from './filter-options.ts'
import type { NameSearch } from './name-search.ts'

// The page of a person in the app (#4518), `/nome/<id>`: what the server says of her, the filters of its address and
// what a press on one leads to. The site's page has the same ones (`frontend/src/content/name-grid.ts`).

/** Whether `id` is a person's: the Catálogo's, or TMDB's (ADR 0022). */
export const isNameId = (id: unknown): id is string =>
  typeof id === 'string' && /^(Q|tmdb-person-)\d{1,12}$/.test(id)

/** What the page says of the whole of her, whatever is filtered. */
export type NameHeader = FacetCounts & {
  /** The Catálogo's id of her, also when an old address asked. */
  readonly id: string
  readonly name: string
  readonly photo: string | null
  /** "Nasceu em 3 de novembro de 1971, em Recife." */
  readonly born: string | null
  /** The first lines, whether there is more to read, and the language of all
   * of it: English when TMDB has none in Portuguese. */
  readonly biography: {
    readonly text: string
    readonly more: boolean
    readonly language: string
  } | null
  /** Each role she has a title in, by its word in the address. */
  readonly roles: readonly { readonly key: string; readonly label: string }[]
  /** The kinds worth a filter. */
  readonly kinds: readonly TitleKindName[]
  /** What the profile said of her, and what her Elo weighs, in words. */
  readonly yours: readonly string[]
  /** Whether a Sessão can ask for her. */
  readonly withPeople: boolean
  readonly attributions: readonly string[]
}

/** What the server answers; `page` comes with the first titles alone, and is
 * null when nobody the profile may see has the id. */
export type NameAnswer = Pick<Discovery, 'films' | 'next'> & {
  readonly page?: NameHeader | null
  /** How many the filters leave. */
  readonly total: number
}

/** From how many titles on the page has an order. */
export const ORDERED_FROM = 7

const rolesOn = ({ papel }: NameSearch) => papel?.split(',') ?? []

/** Her roles as filters, none when she has only one. The ones that are on add up. */
export function roleChips(
  roles: NameHeader['roles'],
  { papel, ...rest }: NameSearch,
) {
  if (roles.length < 2) return []
  const on = rolesOn({ papel })
  return roles.map(({ key, label }) => {
    const next = roles
      .map((role) => role.key)
      .filter((one) => (one === key) !== on.includes(one))
      .join(',')
    return {
      key,
      label,
      on: on.includes(key),
      next: { ...rest, ...(next && { papel: next }) } satisfies NameSearch,
    }
  })
}

/** The two orders, the page's own first. */
export const orderChips = ({ ordem, ...rest }: NameSearch) =>
  (['ano', 'votos'] as const).map((order) => ({
    key: order,
    label: SORT_LABELS[order],
    on: order === (ordem ?? 'ano'),
    next: (order === 'ano'
      ? rest
      : { ...rest, ordem: order }) satisfies NameSearch,
  }))

export const NAME_WORDS = {
  you: 'Você e este nome',
  titles: 'Títulos',
  count: (n: number) => (n === 1 ? '1 título' : `${n} títulos`),
  newSession: (name: string) => `O que assistir com ${name}?`,
  /** The rest of the biography, in place (#3837). */
  more: 'Ler mais',
  less: 'Ler menos',
  biographyFailed: 'A biografia não carregou. Tente de novo.',
  unknown: 'Esse nome não está no Catálogo',
  unknownLead:
    'Ninguém com esse endereço fez um filme do Catálogo, ou o endereço veio cortado.',
} as const

/** The app's words for filters that leave no title; the site has its own. */
export const NAME_FILTERED = {
  nothingLeft: 'Nenhum título com esses filtros',
  hint: 'Tire um filtro para ver os outros títulos.',
} as const

/** What the app asks for: whose page, for which profile, with what filters. */
export type NameAsked = {
  person: string
  name: string
  /** Everyone watching, when there is more than one: the youngest of them
   * limits the titles. */
  attendees?: readonly string[]
  filters?: NameSearch
}

/** The body of the read of her first titles, which also names the kept page. */
export const nameBody = ({ person, name, attendees, filters }: NameAsked) => ({
  person,
  part: 'name',
  name,
  ...(attendees && attendees.length > 1 && { attendees }),
  ...(filters && Object.keys(filters).length > 0 && { filters }),
})
