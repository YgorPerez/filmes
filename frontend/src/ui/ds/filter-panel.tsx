import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Filters, Group, Option } from '@filmes/finder/discovery'
import { CYCLE_WORDS } from '@filmes/finder/filter-cycle'
import {
  FILTER_SCREEN_WORDS as WORDS,
  toggleRow,
} from '@filmes/finder/filter-facets'
import {
  chooseWritten,
  clearPage,
  filterLines,
  filterPage,
  filterRows,
  namedValues,
  pageOn,
  summaryOn,
  type FilterLayout,
  type FilterLine as Line,
  type FilterPage,
  type FilterRow,
} from '@filmes/finder/filter-layout'
import {
  back,
  CLOSED_FILTERS,
  openFacet,
  type FacetSummary,
  type FilterNavigation,
} from '@filmes/finder/filter-navigation'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import type { FindOptions } from '@filmes/finder/filter-page'
import { pick } from '@filmes/finder/discovery'
import { Dialog, DialogContent, DialogTitle } from '../shadcn/dialog'
import { Button, IconButton } from './button'
import { TriChip } from './chip'
import { FilterLine, LineHead } from './filter-line'
import { FilterPageBody } from './filter-page'
import { Icon } from './icons'
import { Segmented } from './segmented'
import { Skeleton } from './skeleton'

// Filtros on the site (#3176, D23 of spec #3166), the same everywhere: the whole screen on a phone, a box in the middle
// from 900px. What goes where is `@filmes/finder/filter-layout`; this draws it: a line of chips for each main filter,
// the rows of Mais filtros with what each has on, and a page of chips for a row or a Ver todos. Limpar stays in the
// header and Ver N títulos at the foot, whatever she scrolled. Nothing she taps moves while it is open. Voltar and Esc
// go up one level, and the focus comes back to what opened the page.

export type FilterPanelProps = {
  layout: FilterLayout
  groups: readonly Group[]
  /** What it opened with: the values on then are the first in view. */
  opened: Filters
  /** The draft. */
  filters: Filters
  /** The names of the values on that no filter lists. */
  found?: readonly Option[]
  hints?: Readonly<Record<string, string>>
  navigation: FilterNavigation
  onNavigate: (next: FilterNavigation) => void
  onChange: (next: Filters, learned?: { group: string; option: Option }) => void
  /** Limpar on the first screen; none, nothing is on. */
  onClear?: () => void
  find: FindOptions
  /** She has yet to exclude something on this device: the foot says how. */
  explain?: boolean
  /** What the button says; null while it is counted. */
  result: { words: string; empty: boolean } | null
  onApply: () => void
}

export function FilterPanel(props: FilterPanelProps) {
  const { layout, groups, filters, navigation, onNavigate } = props
  const page =
    navigation.level === 'facet'
      ? filterPage(layout, groups, navigation.facet, filters)
      : undefined
  const { header, leaving } = useReturnedFocus(page?.key)
  return (
    <Dialog
      open={navigation.level !== 'closed'}
      onOpenChange={(open, details) => {
        if (open) return
        onNavigate(
          details.reason === 'escape-key' ? back(navigation) : CLOSED_FILTERS,
        )
      }}
    >
      <DialogContent>
        <header
          ref={header}
          className="flex min-h-14 shrink-0 items-center gap-1 border-b border-line px-1 py-1"
        >
          <IconButton
            className="size-12 shrink-0"
            icon={page ? 'back' : 'close'}
            label={page ? WORDS.back : WORDS.close}
            onClick={() => onNavigate(back(navigation))}
          />
          <DialogTitle>{page?.title ?? WORDS.title}</DialogTitle>
          <ClearButton {...props} page={page} />
        </header>
        <div className="relative min-h-0 flex-1">
          <Scroller hidden={page !== undefined}>
            <FirstScreen
              {...props}
              onOpen={(key) => {
                leaving()
                onNavigate(openFacet(navigation, key))
              }}
            />
          </Scroller>
          {page && (
            <Scroller key={page.key}>
              <FilterPageBody
                page={page}
                filters={filters}
                found={props.found ?? []}
                hints={props.hints ?? {}}
                find={props.find}
                onTap={(group, value, option) =>
                  props.onChange(
                    pick(filters, group, value),
                    option && { group: group.key, option },
                  )
                }
              />
            </Scroller>
          )}
        </div>
        <Foot {...props} />
      </DialogContent>
    </Dialog>
  )
}

/** The focus goes to the header as a page opens, and back to what opened it
 * as it closes. */
function useReturnedFocus(page: string | undefined) {
  const header = useRef<HTMLElement>(null)
  const opener = useRef<Element | null>(null)
  const shown = useRef(page)
  useLayoutEffect(() => {
    if (shown.current === page) return
    shown.current = page
    const first = header.current?.querySelector('button')
    const target = page === undefined ? opener.current : first
    if (target instanceof HTMLElement && target.isConnected) target.focus()
    else first?.focus()
  }, [page])
  return {
    header,
    /** Call as a page is about to open. */
    leaving: () => {
      opener.current = document.activeElement
    },
  }
}

/** What scrolls. The first screen stays under a page, as she left it. */
function Scroller({
  hidden = false,
  children,
}: {
  hidden?: boolean
  children: ReactNode
}) {
  return (
    <div
      aria-hidden={hidden || undefined}
      className={
        'absolute inset-0 overflow-y-auto overscroll-contain px-gutter py-4' +
        (hidden ? ' invisible' : '')
      }
    >
      {children}
    </div>
  )
}

/** Limpar what the screen shows: every filter, or the page's. */
function ClearButton({
  page,
  filters,
  onChange,
  onClear,
}: Pick<FilterPanelProps, 'filters' | 'onChange' | 'onClear'> & {
  page: FilterPage | undefined
}) {
  const clear = page
    ? pageOn(page, filters)
      ? () => onChange(clearPage(page, filters))
      : undefined
    : onClear
  return (
    <Button
      variant="quiet"
      disabled={clear === undefined}
      className="shrink-0"
      onClick={clear}
    >
      {WORDS.clear}
    </Button>
  )
}

type FirstProps = FilterPanelProps & { onOpen: (key: string) => void }

function FirstScreen(props: FirstProps) {
  const { layout, groups, filters, found = [], onOpen } = props
  const rows = filterRows(layout, groups, filters, found)
  return (
    <div className="flex flex-col gap-4">
      {filterLines(layout, groups, filters).map((line) => (
        <section
          key={line.group.key}
          aria-label={line.group.title}
          className="flex flex-col gap-2"
        >
          <LineOf {...props} line={line} />
        </section>
      ))}
      {rows.length > 0 && (
        <section aria-labelledby="mais-filtros" className="pt-2">
          <h3 id="mais-filtros" className="text-control-s text-fg-2">
            {EXPLORE_WORDS.moreFilters}
          </h3>
          <ul className="flex flex-col divide-y divide-line">
            {rows.map((row) => (
              <li key={row.key}>
                <Row row={row} onOpen={() => onOpen(row.key)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** One main filter, in its pattern. */
function LineOf({
  line: { group, pattern, opens },
  ...props
}: FirstProps & { line: Line }) {
  const { filters, opened, found = [], onChange, onOpen } = props
  if (pattern === 'written')
    return (
      <>
        <LineHead title={group.title} />
        <Written group={group} filters={filters} onChange={onChange} />
      </>
    )
  if (pattern === 'switch')
    return (
      <>
        <LineHead title={group.title} />
        <div className="flex">
          <TriChip
            label={WORDS.nobodySaw}
            state={filters[group.key] === 'todos' ? 'none' : 'include'}
            onCycle={() => onChange(toggleRow(group, filters))}
          />
        </div>
      </>
    )
  return (
    <FilterLine
      title={group.title}
      values={namedValues(group, filters, found)}
      opened={
        new Set(
          namedValues(group, opened, found).flatMap(({ value, state }) =>
            state === 'none' ? [] : [value],
          ),
        )
      }
      note={(inView) => summaryOn([group], filters, found, inView)?.text}
      onTap={(value) => onChange(pick(filters, group, value))}
      onAll={
        opens
          ? {
              open: () => onOpen(group.key),
              always: hasMore(props, group),
            }
          : undefined
      }
    />
  )
}

/** Whether a filter's page has more than its values: a service's offers. */
const hasMore = ({ layout, groups, filters }: FirstProps, { key }: Group) =>
  (filterPage(layout, groups, key, filters)?.groups.length ?? 0) > 1

/** The choice written out: Tanto faz, Já vi, Não vi. */
function Written({
  group,
  filters,
  onChange,
}: Pick<FilterPanelProps, 'filters' | 'onChange'> & { group: Group }) {
  const any = 'tanto-faz'
  return (
    <Segmented
      label={group.title}
      options={[{ value: any, label: EXPLORE_WORDS.seenAny }, ...group.options]}
      value={filters[group.key] ?? any}
      onChange={(value) =>
        onChange(chooseWritten(group, filters, value === any ? null : value))
      }
    />
  )
}

/** A row of Mais filtros: its title and what is on in it. */
function Row({ row, onOpen }: { row: FilterRow; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-12 w-full cursor-pointer items-center gap-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="shrink-0 text-control-m">{row.title}</span>
      <span className="ml-auto flex min-w-0 items-center gap-2">
        {row.summary && <Picks {...row.summary} />}
        <Icon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
      </span>
    </button>
  )
}

/** What is picked, the excluded struck through; a screen reader hears "sem"
 * before each of those. */
function Picks({ picks, rest, text }: FacetSummary) {
  return (
    <span className="min-w-0 truncate text-body-m text-brand-ink">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {picks.map(({ label, excluded }, i) => (
          <Fragment key={label}>
            {i > 0 && ', '}
            {excluded ? <s className="text-fg-2">{label}</s> : label}
          </Fragment>
        ))}
        {rest > 0 && ` +${rest}`}
      </span>
    </span>
  )
}

/** The foot: the rule of the taps, until she knows it, and the button that
 * says how many titles the filters leave. */
function Foot({ explain, result, onApply }: FilterPanelProps) {
  return (
    <footer className="flex shrink-0 flex-col gap-2 border-t border-line bg-raised px-gutter pt-3 pb-sheet-foot">
      {explain && (
        <p className="text-center text-caption text-fg-2">{CYCLE_WORDS.hint}</p>
      )}
      <Button
        size="lg"
        disabled={result?.empty}
        aria-busy={result === null}
        onClick={onApply}
      >
        <span aria-live="polite">
          {result?.words ?? (
            <>
              <span className="sr-only">Contando…</span>
              <Skeleton
                tone="on-brand"
                className="inline-block h-4 w-40 align-middle"
              />
            </>
          )}
        </span>
      </Button>
    </footer>
  )
}
