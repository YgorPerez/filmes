import { useEffect, useState, type ReactNode } from 'react'
import { Button } from './button'
import { TextField } from './field'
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
// says how many results the filters leave, live, and shows them, with the
// rule of the taps right over it, in view wherever she scrolled (#1040).
// "Limpar tudo" in the header, "Limpar" beside each group that has
// something on. A long group shows its first values and opens the rest in
// place. The chips carry no count of their own: one counted over the
// whole Catálogo disagreed with the button's, which counts the selection
// (#1040).

export type FilterOption = { value: string; label: string }

export type FilterGroup = {
  id: string
  title: string
  options: readonly FilterOption[]
  /** A line under the title: what the group counts, a source. */
  hint?: string
  /** The count leaves the group out (the streaming services, asked film
   * by film): with a value on, the button says "até". */
  uncounted?: boolean
  /** A group too large to list (people, tags): a field that finds values
   * as she types, shown as chips under it. */
  search?: {
    label: string
    find: (text: string) => Promise<readonly FilterOption[]>
  }
}

/** How long the search waits after the last key. */
const SEARCH_DELAY = 250

/** The values `find` gives for what she typed, the ones the group lists
 * left out; none under two letters. */
function useFound(
  search: FilterGroup['search'],
  listed: readonly FilterOption[],
) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<{
    text: string
    options: readonly FilterOption[]
  } | null>(null)
  const asked = text.trim()
  useEffect(() => {
    if (search === undefined || asked.length < 2) return
    const stale = new AbortController()
    const timer = setTimeout(() => {
      search.find(asked).then(
        (options) => {
          if (!stale.signal.aborted) setFound({ text: asked, options })
        },
        () => undefined,
      )
    }, SEARCH_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [search, asked])
  const known = new Set(listed.map((o) => o.value))
  const shown = asked.length >= 2 && found?.text === asked ? found.options : []
  return { text, setText, found: shown.filter((o) => !known.has(o.value)) }
}

/** How many chips a long group shows before "Ver todos". */
export const GROUP_PREVIEW = 12

/** How a group stands where it is drawn: `group`, one of the Filtros
 * sheet's, an `h3` under the sheet's title; `sub`, a group inside a
 * section of Nova Sessão's Ajustar (#1157), an `h4` under the section's
 * `h3`; `section`, a group that is a section of Ajustar by itself (who
 * made the film), with a section's title and room (#1158). */
const RANKS = {
  group: { heading: 'h3', title: 'text-title-s', box: 'py-4 first:pt-0' },
  sub: { heading: 'h4', title: 'text-title-s', box: 'py-4 first:pt-0' },
  section: {
    heading: 'h3',
    title: 'scroll-mt-16 font-display text-title',
    box: 'py-8 first:pt-0 last:pb-0',
  },
} as const

/** One group of the sheet: its title, its chips and its search. On its own
 * in Nova Sessão's Ajustar sheet (#1157). */
export function FilterGroupSection({
  group,
  filters,
  onChange,
  onFound,
  rank = 'group',
}: {
  group: FilterGroup
  filters: FilterState
  onChange: (filters: FilterState) => void
  onFound?: (group: string, option: FilterOption) => void
  rank?: keyof typeof RANKS
}) {
  const { heading: Heading, title, box } = RANKS[rank]
  const [all, setAll] = useState(false)
  const search = useFound(group.search, group.options)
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
    <section aria-labelledby={heading} className={box}>
      <div className="mb-3 flex min-h-11 items-center gap-2">
        <Heading id={heading} className={title}>
          {group.title}
        </Heading>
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
      {group.hint && (
        <p className="-mt-2 mb-3 text-caption text-fg-2">{group.hint}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {shown.map((option) => (
          <TriChip
            key={option.value}
            label={option.label}
            state={stateOf(filters, group.id, option.value)}
            onCycle={() => onChange(cycle(filters, group.id, option.value))}
          />
        ))}
      </div>
      {group.search && (
        <div className="mt-3 flex flex-col gap-2">
          <TextField
            type="search"
            icon="search"
            label={group.search.label}
            hideLabel
            placeholder={group.search.label}
            value={search.text}
            onChange={(event) => search.setText(event.target.value)}
          />
          {search.found.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {search.found.map((option) => (
                <TriChip
                  key={option.value}
                  label={option.label}
                  state="none"
                  onCycle={() => {
                    onFound?.(group.id, option)
                    onChange(cycle(filters, group.id, option.value))
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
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
  onFound,
  extra,
  use = false,
}: {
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
}) {
  const none = activeCount(filters) === 0
  const upTo = groups.some(
    (group) => group.uncounted === true && activeCount(filters, group.id) > 0,
  )
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={FILTER_SHEET.title}
      size="full"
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
        <div className="flex flex-col gap-2">
          <p className="text-center text-caption text-fg-2">
            {FILTER_SHEET.hint}
          </p>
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
                FILTER_SHEET.apply(resultCount, noun, { use, upTo })
              )}
            </span>
          </Button>
        </div>
      }
    >
      {extra && <div className="mb-4 flex flex-col gap-4">{extra}</div>}
      <div className={cx('divide-y divide-line')}>
        {groups.map((group) => (
          <FilterGroupSection
            key={group.id}
            group={group}
            filters={filters}
            onChange={onChange}
            onFound={onFound}
          />
        ))}
      </div>
    </Sheet>
  )
}
