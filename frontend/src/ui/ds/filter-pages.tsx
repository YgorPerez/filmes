import { useState, type ReactNode } from 'react'
import {
  back,
  CLOSED_FILTERS,
  facetSummary,
  openFacet,
  type FilterNavigation,
} from '@filmes/finder/filter-navigation'
import { Dialog, DialogContent, DialogTitle } from '../shadcn/dialog'
import { Button, IconButton } from './button'
import { TextField } from './field'
import {
  GROUP_PREVIEW,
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
  EMPTY_FILTERS,
  stateOf,
  tapValue,
  type FilterState,
} from './filter-state'
import { Icon } from './icons'
import { Notice } from './notice'
import { Segmented } from './segmented'
import { Skeleton } from './skeleton'

// The filters on a phone (spec #2709 D7, #2717): two full screens over the page, on shadcn's Dialog. The first lists
// the facets, each with a line of what it has on, then the screen's other controls (a minimum, a year); a tap on a
// facet opens its own screen, with every value as a chip, a field that narrows a long list or finds what a large one
// does not list (people, tags), and Incluir/Excluir. Voltar and Esc go up one level, Fechar closes. The foot has the
// one primary, Ver N títulos, live as she taps, and a quiet Limpar for what the screen shows: every facet on the
// first, the facet on the second. Which level shows is `navigation`, the shared state of `@filmes/finder`; from 900px
// the centered sheet (`filter-sheet.tsx`) stays.

type FilterPagesProps = {
  navigation: FilterNavigation
  onNavigate: (next: FilterNavigation) => void
  groups: readonly FilterGroup[]
  filters: FilterState
  onChange: (filters: FilterState) => void
  /** How many results the filters leave; `null` while it is counted. */
  resultCount: number | null
  noun?: { one: string; many: string; none?: string }
  onApply: () => void
  onFound?: (group: string, option: FilterOption) => void
  /** The other controls, under the facets. */
  extra?: ReactNode
  title?: string
  /** An uncounted filter is on outside the facets: the count is "até". */
  upTo?: boolean
  /** Incluir/Excluir over a facet's values, in place of the tap's cycle. */
  toggle?: boolean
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
  toggle = false,
  facet,
}: LevelProps) {
  const [selection, setSelection] = useState<'include' | 'exclude'>('include')
  const chooses = toggle && facet?.includeOnly !== true
  return (
    <div
      // A new screen starts at its top.
      key={facet?.id ?? ''}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-gutter py-4"
    >
      {facet ? (
        <FacetPage
          group={chooses ? { ...facet, selection } : facet}
          filters={filters}
          onChange={onChange}
          onFound={onFound}
          selection={
            chooses ? { value: selection, onChange: setSelection } : undefined
          }
        />
      ) : (
        <>
          <Facets
            groups={groups}
            filters={filters}
            onOpen={(id) => onNavigate(openFacet(navigation, id))}
          />
          {extra && (
            <div className="mt-section flex flex-col gap-4">{extra}</div>
          )}
        </>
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
  upTo: hidden = false,
  facet,
}: LevelProps) {
  const upTo =
    hidden ||
    groups.some(
      (group) => group.uncounted === true && activeCount(filters, group.id) > 0,
    )
  const on = activeCount(filters, facet?.id)
  return (
    <footer className="flex shrink-0 items-center gap-2 border-t border-line bg-raised px-gutter pt-3 pb-sheet-foot">
      {on > 0 && (
        <Button
          variant="quiet"
          onClick={() =>
            onChange(facet ? clearGroup(filters, facet.id) : EMPTY_FILTERS)
          }
        >
          {FILTER_SHEET.clearGroup}
        </Button>
      )}
      <ApplyButton count={resultCount} onApply={onApply}>
        {resultCount !== null &&
          FILTER_SHEET.apply(resultCount, noun, { upTo })}
      </ApplyButton>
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
    <ul className="-mt-2 flex flex-col divide-y divide-line">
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
                {summary && (
                  <span className="truncate text-caption text-brand-ink">
                    {summary}
                  </span>
                )}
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

/** A name without case nor accents, to match what she typed. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Whether `text` has what she typed, `asked` already plain. */
const has = (text: string, asked: string) => plain(text).indexOf(asked) >= 0

/** One facet's screen: its values, the field that narrows or finds them,
 * and Incluir/Excluir. */
function FacetPage({
  group,
  filters,
  onChange,
  onFound,
  selection,
}: {
  group: FilterGroup
  filters: FilterState
  onChange: (filters: FilterState) => void
  onFound?: (group: string, option: FilterOption) => void
  selection?: {
    value: 'include' | 'exclude'
    onChange: (value: 'include' | 'exclude') => void
  }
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
      {selection && (
        <Segmented
          label={FILTER_PAGES.selection}
          options={FILTER_PAGES.selections}
          value={selection.value}
          onChange={selection.onChange}
        />
      )}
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
  if (group.search !== undefined || group.options.length <= GROUP_PREVIEW)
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
  selection: 'Ao marcar um valor',
  selections: [
    { value: 'include', label: 'Incluir' },
    { value: 'exclude', label: 'Excluir' },
  ] as const,
  narrow: (title: string) => `Buscar em ${title}`,
}
