import type { ReactNode } from 'react'
import { Button } from './button'
import { FILTER_SHEET, activeCount, type FilterState } from './filter-state'
import { FilterSections, type FirstScreenProps } from './filter-sections'
import { Sheet } from './sheet'
import { Skeleton } from './skeleton'
import {
  FilterGroupSection,
  type FilterGroup,
  type FilterOption,
} from './filter-sheet'

// The filter sheet itself (`filter-sheet.tsx` says what it is), in a module of its own: the screens that only show
// the band load it, with the sheet, the first time she opens the filters (#2747).

/** The sheet's foot: the rule of the taps over the button, which says
 * how many results the filters leave (`children`), or that it counts. */
function SheetFoot({
  count,
  onApply,
  children,
}: {
  count: number | null
  onApply: () => void
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-center text-caption text-fg-2">{FILTER_SHEET.hint}</p>
      <Button
        size="lg"
        disabled={count === 0}
        aria-busy={count === null}
        onClick={onApply}
      >
        <span aria-live="polite">
          {count === null ? (
            <>
              <span className="sr-only">{FILTER_SHEET.counting}</span>
              <Skeleton
                tone="on-brand"
                className="inline-block h-4 w-40 align-middle"
              />
            </>
          ) : (
            children
          )}
        </span>
      </Button>
    </div>
  )
}

export type FilterSheetProps = FirstScreenProps & {
  open: boolean
  onClose: () => void
  groups: readonly FilterGroup[]
  filters: FilterState
  onChange: (filters: FilterState) => void
  /** How many results the filters leave; `null` while it is counted. */
  resultCount: number | null
  /** The results' word; `none` when "Nenhum" does not fit it. */
  noun?: { one: string; many: string; none?: string }
  onApply: () => void
  /** Limpar tudo; none, nothing is on. */
  onClear?: () => void
  /** A value a group's search found and she tapped: the parent adds it
   * to the group's options, to keep its name. */
  onFound?: (group: string, option: FilterOption) => void
  /** What the screen filters besides the lists (an order, a minimum),
   * under Mais filtros. */
  extra?: ReactNode
  /** The sheet fills a form (Nova Sessão), where nothing is shown yet:
   * the button says "Usar filtros". */
  use?: boolean
  /** The sheet's title: "Filtros" when absent. */
  title?: string
  /** `full` by default; Explorar's sits in the middle (#1478). */
  size?: 'full' | 'center'
  /** An uncounted filter is on that the sheet does not show (Explorar's
   * Onde assistir chip): the count is "até". */
  upTo?: boolean
}

/** What scrolls: the first sections, and every other group with its chips
 * under Mais filtros. */
function SheetBody({
  extra,
  groups,
  ...props
}: Pick<
  FilterSheetProps,
  'groups' | 'filters' | 'onChange' | 'onFound' | 'extra' | 'quick' | 'more'
>) {
  const { quick: _, more: __, ...group } = props
  return (
    <FilterSections {...props} groups={groups}>
      {extra && <div className="mb-4 flex flex-col gap-4">{extra}</div>}
      <div className="divide-y divide-line">
        {groups
          .filter(({ main }) => !main)
          .map((item) => (
            <FilterGroupSection
              key={item.id}
              rank="sub"
              group={item}
              {...group}
            />
          ))}
      </div>
    </FilterSections>
  )
}

export function FilterSheet({
  open,
  onClose,
  groups,
  filters,
  onChange,
  resultCount,
  noun = { one: 'filme', many: 'filmes' },
  onApply,
  onClear,
  onFound,
  extra,
  quick,
  more,
  use = false,
  title = FILTER_SHEET.title,
  size = 'full',
  upTo: hidden = false,
}: FilterSheetProps) {
  const upTo =
    hidden ||
    groups.some(
      (group) => group.uncounted === true && activeCount(filters, group.id) > 0,
    )
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      size={size}
      // Nothing to clear, no Limpar tudo: disabled, it read as a pink
      // link (#1035).
      action={
        onClear && (
          <Button variant="quiet" onClick={onClear}>
            {FILTER_SHEET.clearAll}
          </Button>
        )
      }
      footer={
        <SheetFoot count={resultCount} onApply={onApply}>
          {resultCount !== null &&
            FILTER_SHEET.apply(resultCount, noun, { use, upTo })}
        </SheetFoot>
      }
    >
      <SheetBody
        groups={groups}
        filters={filters}
        onChange={onChange}
        onFound={onFound}
        extra={extra}
        quick={quick}
        more={more}
      />
    </Sheet>
  )
}
