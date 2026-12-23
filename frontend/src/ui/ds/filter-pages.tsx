import { Fragment, useState, type ReactNode } from 'react'
import {
  back,
  CLOSED_FILTERS,
  facetSummary,
  openFacet,
  OPEN_VALUES,
  type FacetSummary,
  type FilterNavigation,
} from '@filmes/finder/filter-navigation'
import { Dialog, DialogContent, DialogTitle } from '../shadcn/dialog'
import { Button, IconButton } from './button'
import { TextField } from './field'
import {
  GroupSearch,
  useFound,
  ValueChip,
  type FilterGroup,
  type FilterOption,
} from './filter-sheet'
import {
  activeCount,
  FILTER_SHEET,
  clearGroup,
  stateOf,
  tapValue,
  type FilterState,
} from './filter-state'
import { FilterSections, type FirstScreenProps } from './filter-sections'
import { Icon } from './icons'
import { Notice } from './notice'
import { Skeleton } from './skeleton'

// The filters on a phone (spec #2709 D7, #2717): two full screens over the page, on shadcn's Dialog. The first (#2969,
// `filter-sections.tsx`) has Rápidos, the main facets open as chips and, under Mais filtros, a row per facet left with
// a line of what it has on, then the screen's other controls (a minimum, a year); a tap on a row opens its own screen, with every value as a chip, a field that narrows a long list or finds what a large one
// does not list (people, tags); each tap is a step of the cycle (#2941: include, exclude, off). Voltar and Esc go up one level, Fechar closes. The foot has the
// one primary, Ver N títulos, live as she taps, the cycle's rule over it, and a quiet Limpar for what the screen shows: every facet on the
// first, the facet on the second. Which level shows is `navigation`, the shared state of `@filmes/finder`; from 900px
// the centered sheet (`filter-sheet.tsx`) stays.

type FilterPagesProps = FirstScreenProps & {
  navigation: FilterNavigation
  onNavigate: (next: FilterNavigation) => void
  groups: readonly FilterGroup[]
  filters: FilterState
  onChange: (filters: FilterState) => void
  /** How many results the filters leave; `null` while it is counted. */
  resultCount: number | null
  noun?: { one: string; many: string; none?: string }
  onApply: () => void
  /** Limpar on the first screen; none, nothing is on. */
  onClear?: () => void
  onFound?: (group: string, option: FilterOption) => void
  /** The other controls, under the facets. */
  extra?: ReactNode
  title?: string
  /** An uncounted filter is on outside the facets: the count is "até". */
  upTo?: boolean
}

export function FilterPages(props: FilterPagesProps) {
  const { navigation, onNavigate, groups, title = FILTER_SHEET.title } = props
  const facet =
    navigation.level === 'facet'
      ? groups.find((group) => group.id === navigation.facet)
      : undefined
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
        <header className="flex min-h-14 shrink-0 items-center gap-1 border-b border-line px-1 py-1">
          <IconButton
            className="size-12 shrink-0"
            icon={facet ? 'back' : 'close'}
            label={facet ? 'Voltar' : 'Fechar'}
            onClick={() => onNavigate(back(navigation))}
          />
          <DialogTitle>{facet?.title ?? title}</DialogTitle>
        </header>
        <PagesBody {...props} facet={facet} />
        <PagesFoot {...props} facet={facet} />
      </DialogContent>
    </Dialog>
  )
}

type LevelProps = FilterPagesProps & {
  /** The facet open, none on the facets' screen. */
  facet: FilterGroup | undefined
}

/** What scrolls: the facets and the other controls, or one facet. */
function PagesBody({
  navigation,
  onNavigate,
  groups,
  filters,
  onChange,
  onFound,
  extra,
  quick,
  more,
  facet,
}: LevelProps) {
  const open = (id: string) => onNavigate(openFacet(navigation, id))
  return (
    <div
      // A new screen starts at its top.
      key={facet?.id ?? ''}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-gutter py-4"
    >
      {facet ? (
        <FacetPage
          group={facet}
          filters={filters}
          onChange={onChange}
          onFound={onFound}
        />
      ) : (
        <FilterSections
          groups={groups}
          filters={filters}
          onChange={onChange}
          quick={quick}
          more={more}
          onAll={open}
        >
          <Facets
            groups={groups.filter((group) => !group.main)}
            filters={filters}
            onOpen={open}
          />
          {extra && <div className="mt-4 flex flex-col gap-4">{extra}</div>}
        </FilterSections>
      )}
    </div>
  )
}

/** The foot: Limpar what the screen shows, and Ver N títulos. */
function PagesFoot({
  groups,
  filters,
  onChange,
  resultCount,
  noun = { one: 'filme', many: 'filmes' },
  onApply,
  onClear,
  upTo: hidden = false,
  facet,
}: LevelProps) {
  const upTo =
    hidden ||
    groups.some(
      (group) => group.uncounted === true && activeCount(filters, group.id) > 0,
    )
  const clear = !facet
    ? onClear
    : activeCount(filters, facet.id) > 0
      ? () => onChange(clearGroup(filters, facet.id))
      : undefined
  return (
    <footer className="flex shrink-0 flex-col gap-2 border-t border-line bg-raised px-gutter pt-3 pb-sheet-foot">
      {groups.length > 0 && !facet?.includeOnly && (
        <p className="text-center text-caption text-fg-2">
          {FILTER_SHEET.hint}
        </p>
      )}
      <div className="flex items-center gap-2">
        {clear && (
          <Button variant="quiet" onClick={clear}>
            {FILTER_SHEET.clearGroup}
          </Button>
        )}
        <ApplyButton count={resultCount} onApply={onApply}>
          {resultCount !== null &&
            FILTER_SHEET.apply(resultCount, noun, { upTo })}
        </ApplyButton>
      </div>
    </footer>
  )
}

/** The first screen's list: a row per facet, its title and what is on. */
function Facets({
  groups,
  filters,
  onOpen,
}: {
  groups: readonly FilterGroup[]
  filters: FilterState
  onOpen: (id: string) => void
}) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {groups.map((group) => {
        const summary = facetSummary(group.options, filters[group.id] ?? {})
        return (
          <li key={group.id}>
            <button
              type="button"
              onClick={() => onOpen(group.id)}
              className="flex min-h-14 w-full cursor-pointer items-center gap-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-control-m">{group.title}</span>
                {summary && <Picks {...summary} />}
              </span>
              <Icon
                name="chevronRight"
                size={20}
                className="shrink-0 text-fg-2"
              />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** What is picked in a facet, the excluded struck through; a screen reader
 * hears "sem" before each of those. */
function Picks({ picks, rest, text }: FacetSummary) {
  return (
    <span className="truncate text-caption text-brand-ink">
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

/** A name without case nor accents, to match what she typed. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Whether `text` has what she typed, `asked` already plain. */
const has = (text: string, asked: string) => plain(text).indexOf(asked) >= 0

/** One facet's screen: its values, and the field that narrows or finds
 * them. */
function FacetPage({
  group,
  filters,
  onChange,
  onFound,
}: {
  group: FilterGroup
  filters: FilterState
  onChange: (filters: FilterState) => void
  onFound?: (group: string, option: FilterOption) => void
}) {
  const [narrow, setNarrow] = useState('')
  const search = useFound(group.search, group.options)
  const asked = plain(narrow.trim())
  const shown = asked
    ? group.options.filter((option) => has(option.label, asked))
    : group.options
  return (
    <div className="flex flex-col gap-4">
      {group.hint && <p className="text-caption text-fg-2">{group.hint}</p>}
      <NarrowField group={group} value={narrow} onChange={setNarrow} />
      <GroupSearch
        group={group}
        filters={filters}
        onChange={onChange}
        onFound={onFound}
        search={search}
      />
      <div className="flex flex-wrap gap-2">
        {shown.map((option) => (
          <ValueChip
            key={option.value}
            group={group}
            option={option}
            state={stateOf(filters, group.id, option.value)}
            onCycle={() => onChange(tapValue(group, filters, option.value))}
          />
        ))}
      </div>
      {group.note && <Notice>{group.note}</Notice>}
    </div>
  )
}

/** The field that narrows a long list; none for a short one, nor for a
 * group that finds its values by a search of its own. */
function NarrowField({
  group,
  value,
  onChange,
}: {
  group: FilterGroup
  value: string
  onChange: (value: string) => void
}) {
  if (group.search !== undefined || group.options.length <= OPEN_VALUES)
    return null
  const label = FILTER_PAGES.narrow(group.title)
  return (
    <TextField
      type="search"
      icon="search"
      label={label}
      hideLabel
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** The foot's primary: how many results the filters leave, or that it
 * counts. */
function ApplyButton({
  count,
  onApply,
  children,
}: {
  count: number | null
  onApply: () => void
  children: ReactNode
}) {
  return (
    <Button
      size="lg"
      className="flex-1"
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
              className="inline-block h-4 w-32 align-middle"
            />
          </>
        ) : (
          children
        )}
      </span>
    </Button>
  )
}

const FILTER_PAGES = {
  narrow: (title: string) => `Buscar em ${title}`,
}
