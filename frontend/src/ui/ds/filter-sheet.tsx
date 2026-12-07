import { useState } from 'react'
import { Button } from './button'
import { cx } from './cx'
import { FILTER_SHEET } from './filter-sheet.copy'
import {
  activeCount,
  clearGroup,
  cycle,
  EMPTY_FILTERS,
  stateOf,
  type FilterState,
} from './filter-state'
import { Sheet } from './sheet'
import { Skeleton } from './skeleton'
import { TriChip } from './tri-chip'

// The filter sheet (#986, map #985): every list filter of a screen (genre,
// Clima, tag, country, language, decade, streaming service, prize, curated
// list, person) on the whole screen, as three-state chips. Several values
// at once in each group, each included or excluded; the footer's button
// says how many results the filters leave, live, and shows them. "Limpar
// tudo" in the header, "Limpar" beside each group that has something on.
// A long group shows its first values and opens the rest in place.

export type FilterOption = { value: string; label: string; count?: number }

export type FilterGroup = {
  id: string
  title: string
  options: readonly FilterOption[]
}

/** How many chips a long group shows before "Ver todos". */
export const GROUP_PREVIEW = 12

function GroupSection({
  group,
  filters,
  onChange,
}: {
  group: FilterGroup
  filters: FilterState
  onChange: (filters: FilterState) => void
}) {
  const [all, setAll] = useState(false)
  const on = activeCount(filters, group.id)
  const long = group.options.length > GROUP_PREVIEW
  // A value that is on stays in view even when the group is folded.
  const shown =
    all || !long
      ? group.options
      : group.options.filter(
          (o, i) =>
            i < GROUP_PREVIEW || stateOf(filters, group.id, o.value) !== 'none',
        )
  const heading = `filtro-${group.id}`
  return (
    <section aria-labelledby={heading} className="py-4 first:pt-0">
      <div className="mb-3 flex min-h-11 items-center gap-2">
        <h3 id={heading} className="text-title-s">
          {group.title}
        </h3>
        {on > 0 && (
          <span className="text-caption text-fg-2">
            {FILTER_SHEET.groupCount(on)}
          </span>
        )}
        {on > 0 && (
          <Button
            variant="quiet"
            className="ml-auto"
            onClick={() => onChange(clearGroup(filters, group.id))}
          >
            {FILTER_SHEET.clearGroup}
            <span className="sr-only"> {group.title}</span>
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {shown.map((option) => (
          <TriChip
            key={option.value}
            label={option.label}
            count={option.count}
            state={stateOf(filters, group.id, option.value)}
            onCycle={() => onChange(cycle(filters, group.id, option.value))}
          />
        ))}
      </div>
      {long && (
        <Button
          variant="quiet"
          className="mt-2"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? FILTER_SHEET.showFewer
            : FILTER_SHEET.showAll(group.options.length)}
        </Button>
      )}
    </section>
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
}: {
  open: boolean
  onClose: () => void
  groups: readonly FilterGroup[]
  filters: FilterState
  onChange: (filters: FilterState) => void
  /** How many results the filters leave; `null` while it is counted. */
  resultCount: number | null
  noun?: { one: string; many: string }
  onApply: () => void
}) {
  const none = activeCount(filters) === 0
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={FILTER_SHEET.title}
      size="full"
      action={
        <Button
          variant="quiet"
          disabled={none}
          onClick={() => onChange(EMPTY_FILTERS)}
        >
          {FILTER_SHEET.clearAll}
        </Button>
      }
      footer={
        <Button
          size="lg"
          disabled={resultCount === 0}
          aria-busy={resultCount === null}
          onClick={onApply}
        >
          <span aria-live="polite">
            {resultCount === null ? (
              <>
                <span className="sr-only">{FILTER_SHEET.counting}</span>
                <Skeleton className="inline-block h-4 w-40 bg-on-brand/30 align-middle" />
              </>
            ) : (
              FILTER_SHEET.apply(resultCount, noun)
            )}
          </span>
        </Button>
      }
    >
      <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-2">
        {FILTER_SHEET.hint}
      </p>
      <div className={cx('divide-y divide-line')}>
        {groups.map((group) => (
          <GroupSection
            key={group.id}
            group={group}
            filters={filters}
            onChange={onChange}
          />
        ))}
      </div>
    </Sheet>
  )
}
