import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import { FILTER_WORDS } from '@filmes/finder/filter-navigation'
import type { ReactNode } from 'react'
import {
  FilterGroupSection,
  type FilterGroup,
  type GroupProps,
} from './filter-sheet'

// Filtros' first screen (#2969, D11 of #2937), the same on the phone's full screen (`filter-pages.tsx`) and in the
// desktop's sheet (`filter-sheet-panel.tsx`): Rápidos, the chip row's quick filters
// that have no facet open here (Nota mínima, Já vi; #3131), over the draft; the main facets
// (Gênero, Clima, Década, Onde assistir) open as chips; and Mais filtros, with how many are set there, the facets
// left. The phone gives those a row each, the sheet their chips.

export type FirstScreenProps = {
  /** Rápidos' filters, over the draft. */
  quick?: ReactNode
  /** How many filters are on under Mais filtros. */
  more?: number
}

// The title's 44px stand in the gap over it, so the gap is the one of every
// section (DESIGN.md, One Gap Rule).
const TITLE = '-mt-3 flex min-h-11 items-center gap-2 text-title-s'

export function FilterSections({
  groups,
  quick,
  more = 0,
  onAll,
  children,
  ...props
}: Omit<GroupProps, 'group'> &
  FirstScreenProps & {
    groups: readonly FilterGroup[]
    /** Opens a main facet's own screen. */
    onAll?: (group: string) => void
    /** What Mais filtros holds. */
    children: ReactNode
  }) {
  return (
    <div className="flex flex-col gap-section">
      {quick && (
        <section aria-labelledby="filtros-rapidos">
          <h3 id="filtros-rapidos" className={TITLE}>
            {EXPLORE_WORDS.quick}
          </h3>
          <div className="flex flex-wrap gap-2">{quick}</div>
        </section>
      )}
      {groups
        .filter((group) => group.main)
        .map((group) => (
          <FilterGroupSection
            key={group.id}
            {...props}
            rank="main"
            group={group}
            onAll={onAll && (() => onAll(group.id))}
          />
        ))}
      {/* A list with no facet, the Lançamentos, has Rápidos alone. */}
      {groups.length > 0 && (
        <section aria-labelledby="mais-filtros">
          <h3 id="mais-filtros" className={TITLE}>
            {EXPLORE_WORDS.moreFilters}
            {more > 0 && (
              <span className="text-caption text-fg-2">
                {FILTER_WORDS.moreOn(more)}
              </span>
            )}
          </h3>
          {children}
        </section>
      )}
    </div>
  )
}
