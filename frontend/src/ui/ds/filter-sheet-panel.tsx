import { useState, type ReactNode } from 'react'
import { Segmented } from './segmented'
import { Button } from './button'
import { cx } from './cx'
import {
  FILTER_SHEET,
  activeCount,
  EMPTY_FILTERS,
  type FilterState,
} from './filter-state'
import { Sheet } from './sheet'
import { Skeleton } from './skeleton'
import {
  FilterGroupSection,
  type FilterGroup,
  type FilterOption,
} from './filter-sheet'

// The filter sheet itself (`filter-sheet.tsx` says what it is), in a module of its own: the screens that only show
// the band load it, with the sheet and its segmented control, the first time she opens the filters (#2747).

/** The sheet's foot: the rule of the taps over the button, which says
 * how many results the filters leave (`children`), or that it counts. */
function SheetFoot({
  count,
  onApply,
  children,
  toggle,
}: {
  count: number | null
  toggle: boolean
  onApply: () => void
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-center text-caption text-fg-2">
        {toggle ? 'Toque de novo para desmarcar.' : FILTER_SHEET.hint}
      </p>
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

export type FilterSheetProps = {
  toggle?: boolean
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
  /** A value a group's search found and she tapped: the parent adds it
   * to the group's options, to keep its name. */
  onFound?: (group: string, option: FilterOption) => void
  /** What the screen filters besides the lists (an order, a minimum),
   * above the groups. */
  extra?: ReactNode
  /** The sheet fills a form (Nova Sessão), where nothing is shown yet:
   * the button says "Usar filtros". */
  use?: boolean
  /** The sheet's title: "Filtros", or Explorar's "Mais filtros". */
  title?: string
  /** `full` by default; Explorar's sits in the middle (#1478). */
  size?: 'full' | 'center'
  /** An uncounted filter is on that the sheet does not show (Explorar's
   * Onde assistir chip): the count is "até". */
  upTo?: boolean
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
  onFound,
  extra,
  use = false,
  title = FILTER_SHEET.title,
  size = 'full',
  upTo: hidden = false,
  toggle = false,
}: FilterSheetProps) {
  const [selection, setSelection] = useState<'include' | 'exclude'>('include')

  const none = activeCount(filters) === 0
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
        none ? undefined : (
          <Button variant="quiet" onClick={() => onChange(EMPTY_FILTERS)}>
            {FILTER_SHEET.clearAll}
          </Button>
        )
      }
      footer={
        <SheetFoot toggle={toggle} count={resultCount} onApply={onApply}>
          {resultCount !== null &&
            FILTER_SHEET.apply(resultCount, noun, { use, upTo })}
        </SheetFoot>
      }
    >
      {extra && <div className="mb-4 flex flex-col gap-4">{extra}</div>}
      {toggle && (
        <Segmented
          label="Ao marcar um valor"
          options={[
            { value: 'include', label: 'Incluir' },
            { value: 'exclude', label: 'Excluir' },
          ]}
          value={selection}
          onChange={setSelection}
        />
      )}
      <div className={cx('divide-y divide-line')}>
        {groups.map((group) => (
          <FilterGroupSection
            key={group.id}
            group={toggle ? { ...group, selection } : group}
            filters={filters}
            onChange={onChange}
            onFound={onFound}
          />
        ))}
      </div>
    </Sheet>
  )
}
