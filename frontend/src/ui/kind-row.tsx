import type { TitleKindName } from '@filmes/engine/title-word'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import {
  kindRow,
  kindStateOf,
  type KindFields,
} from '@filmes/finder/kind-choices'
import type { KindCut } from '#/content/kinds-address'
import { ShelfChips } from './explore-header'

/** Filmes, Séries and Anime over a list of titles (#3189): Explorar's three
 * taps, only for the kinds the list has, and nothing where no kind cuts
 * it. The page keeps them in its address. */
export function KindRow({
  kinds,
  held,
  hrefOf,
  onKinds,
}: KindCut & {
  held: readonly TitleKindName[]
  hrefOf: (next: KindFields) => string
}) {
  const choices = kindRow(kindStateOf(kinds), held)
  if (choices.length === 0) return null
  return (
    <nav aria-label={EXPLORE_WORDS.kinds} className="flex flex-wrap gap-2">
      <ShelfChips choices={choices} hrefOf={hrefOf} go={onKinds} />
    </nav>
  )
}
