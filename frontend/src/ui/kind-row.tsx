import type { TitleKindName } from '@filmes/engine/title-word'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import {
  kindRow,
  kindStateOf,
  type KindFields,
} from '@filmes/finder/kind-choices'
import { ShelfChips } from './explore-header'

/** The kinds a page's address has on, and the way to others in place. */
export type KindCut = {
  kinds: KindFields
  go: (next: KindFields) => void
}

/** `path` with `kinds` on, beside what its query has. */
export const kindsHref = (path: string, kinds: KindFields) => {
  const query = new URLSearchParams(kinds).toString()
  return query === ''
    ? path
    : `${path}${path.includes('?') ? '&' : '?'}${query}`
}

/** The search of a route with `kinds` in place of the ones it had. */
export const kindSearch =
  (kinds: KindFields) =>
  <S extends object>(now: S) => ({
    ...now,
    tipo: undefined,
    'sem-tipo': undefined,
    ...kinds,
  })

/** Filmes, Séries and Anime over a list of titles (#3189): Explorar's three
 * taps, only for the kinds the list has, and nothing where no kind cuts
 * it. The page keeps them in its address. */
export function KindRow({
  kinds,
  held,
  hrefOf,
  go,
}: KindCut & {
  held: readonly TitleKindName[]
  hrefOf: (next: KindFields) => string
}) {
  const choices = kindRow(kindStateOf(kinds), held)
  if (choices.length === 0) return null
  return (
    <nav aria-label={EXPLORE_WORDS.kinds} className="flex flex-wrap gap-2">
      <ShelfChips choices={choices} hrefOf={hrefOf} go={go} />
    </nav>
  )
}
