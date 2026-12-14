import { AppLink } from '#/ui/app-link'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  GALLERY_AGE_RATINGS,
  GALLERY_PATH,
  GALLERY_SORTS,
  filtersOn,
  galleryListState,
  OTHER_FILTERS,
  type OtherFilter,
  gallerySearch,
  offersOf,
  withListState,
  type GallerySearch,
} from '#/content/gallery-search'
import { readGalleryCount } from '#/content/gallery'
import {
  GALLERY_PARAMS,
  LIST_GROUPS,
  triName,
  type ListState,
} from '#/content/list-filter-params'
import type { GalleryView } from '#/platform/gallery'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { buttonClass } from './ds/button-class'
import { Select } from './ds/field'
import { FilterFields } from './ds/filter-fields'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { Icon } from './ds/icons'
import { TriChip } from './ds/tri-chip'
import { GALLERY } from './gallery.copy'
import { GalleryOfferFilters } from './gallery-offer-filters'
import {
  GalleryQuickFilters,
  GallerySortMenu,
  type HrefOf,
} from './gallery-quick-filters'
import { useHydrated } from './kit/mutation-submit'
import { LIST_FILTERS } from './list-filters.copy'
import { listGroups } from './list-filter-groups'
import { SeenAndRating } from './seen-and-rating'
import {
  ListFilterControls,
  useLearned,
  type OtherFilterChip,
} from './list-filters'

// The Galeria's filters (#989, map #985): the band over the grid, with
// "Filtros" and what is on, and the design system's sheet, where every
// list filter takes several values, each included or excluded, the count
// of what they leave on its button. The sheet holds the Galeria's other
// filters too (the order, the IMDb minimums, Já vi?, Na minha lista, Os
// 250 de maior nota). Applying goes to the Galeria of the new query
// (`onSearch`), back on the first page. Before the script runs, or with
// none, "Filtros" is a native disclosure with a GET form to `path`: each
// value a three-way radio (#1294), read over the address's two fields.

const RATINGS = [6, 7, 7.5, 8, 8.5]
const VOTES = [1000, 10000, 100000, 500000]

/** A fixed list's values, with the address's own when it is not one of
 * them (a link may say `nota=6.5`). */
const withCurrent = (values: readonly number[], current?: number) =>
  current === undefined || values.includes(current)
    ? values
    : [...values, current].sort((a, b) => a - b)

const choices = (
  values: readonly number[],
  label: (n: number) => string,
  current?: number,
) => [
  { value: '', label: GALLERY.any },
  ...withCurrent(values, current).map((n) => ({
    value: String(n),
    label: label(n),
  })),
]

type Marks = {
  /** "Já vi?", "Na minha lista" and the streaming services: the rating
   * mode has none of them. */
  readonly marks: boolean
  /** Explorar's quick chips hold the order, the Nota mínima and Já vi
   * (#1478): the sheet leaves them out. */
  readonly quick?: boolean
  /** The shelves are on the page, "Os 250 de maior nota" with them: on,
   * the form carries it along. */
  readonly shelves: boolean
  readonly topRated: number
}

const SORT_OPTIONS = GALLERY_SORTS.map((sort) => ({
  value: sort === 'votos' ? '' : sort,
  label: GALLERY.sorts[sort],
}))

const AGE_RATING_OPTIONS = [
  { value: '', label: GALLERY.any },
  ...GALLERY_AGE_RATINGS.map((rating) => ({
    value: String(rating),
    label: GALLERY.ageRatingOf(rating),
  })),
]

const SEEN_OPTIONS = [
  { value: '', label: GALLERY.seenAny },
  { value: 'sim', label: GALLERY.seenYes },
  { value: 'nao', label: GALLERY.seenNo },
]

/** A select over the draft (`change`), or a plain form's field. */
const selectProps = (
  search: GallerySearch,
  name: 'ordem' | 'nota' | 'votos' | 'classificacao',
  change: ((patch: Record<string, unknown>) => void) | undefined,
) =>
  change
    ? {
        value: search[name] === undefined ? '' : String(search[name]),
        onChange: (event: { target: { value: string } }) =>
          change({ [name]: event.target.value }),
      }
    : {
        name,
        defaultValue: search[name] === undefined ? '' : String(search[name]),
      }

/** "Na minha lista" or "Os 250 de maior nota": a chip over the draft
 * (`change`), or a plain form's box. */
function ExtraToggle({
  search,
  name,
  label,
  change,
}: {
  search: GallerySearch
  name: 'lista' | 'maior_nota'
  label: string
  change: ((patch: Record<string, unknown>) => void) | undefined
}) {
  if (change)
    return (
      <TriChip
        label={label}
        state={search[name] === 'sim' ? 'include' : 'none'}
        onCycle={() =>
          change({ [name]: search[name] === 'sim' ? undefined : 'sim' })
        }
      />
    )
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-control-s">
      <input
        type="checkbox"
        name={name}
        value="sim"
        defaultChecked={search[name] === 'sim'}
        className="size-5 accent-brand"
      />
      {label}
    </label>
  )
}

/** The sheet's controls that are not a list: as a plain form's fields
 * (`set` absent) or over the draft. */
function Extras({
  search,
  set,
  marks,
}: {
  search: GallerySearch
  set?: (next: GallerySearch) => void
  marks: Marks
}) {
  const change = (patch: Record<string, unknown>) =>
    set?.(gallerySearch({ ...search, ...patch }))
  const select = (name: 'ordem' | 'nota' | 'votos' | 'classificacao') =>
    selectProps(search, name, set && change)
  const toggle = (name: 'lista' | 'maior_nota', label: string) => (
    <ExtraToggle
      search={search}
      name={name}
      label={label}
      change={set && change}
    />
  )
  const quick = marks.quick === true && set !== undefined
  const votes = (
    <Select
      label={GALLERY.votes}
      options={choices(VOTES, GALLERY.votesOf, search.votos)}
      {...select('votos')}
    />
  )
  return (
    <>
      {!quick && (
        <Select
          label={GALLERY.sort}
          options={SORT_OPTIONS}
          {...select('ordem')}
        />
      )}
      {quick ? (
        votes
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Select
            label={GALLERY.rating}
            options={choices(RATINGS, GALLERY.ratingOf, search.nota)}
            {...select('nota')}
          />
          {votes}
        </div>
      )}
      <SeenAndRating
        seen={
          marks.marks && !quick
            ? {
                label: GALLERY.seen,
                name: set ? undefined : 'visto',
                options: SEEN_OPTIONS,
                value: search.visto ?? '',
                onChange: (value) => change({ visto: value }),
              }
            : undefined
        }
        rating={
          <Select
            label={GALLERY.ageRating}
            hint={
              // Only a ceiling leaves films out (#1368): "Todos" has no
              // line to say.
              search.classificacao === undefined
                ? undefined
                : GALLERY.ageRatingHint
            }
            options={AGE_RATING_OPTIONS}
            {...select('classificacao')}
          />
        }
      />
      <div className="flex flex-wrap gap-2">
        {marks.marks && toggle('lista', GALLERY.watchlist)}
        {marks.shelves && !set
          ? search.maior_nota === 'sim' && (
              <input type="hidden" name="maior_nota" value="sim" />
            )
          : toggle('maior_nota', GALLERY.topRated(marks.topRated))}
      </div>
    </>
  )
}

/** The fields the form carries as they are (the kind, the rating mode's
 * `pessoa`). */
const Kept = ({ keep }: { keep: Readonly<Record<string, string>> }) =>
  Object.entries(keep).map(([name, value]) => (
    <input key={name} type="hidden" name={name} value={value} />
  ))

/** The filters before the script: a disclosure with the GET form. */
function PlainFilters({
  groups,
  search,
  path,
  keep,
  marks,
  cleared,
  summary,
}: {
  groups: ReturnType<typeof listGroups>
  search: GallerySearch
  path: string
  keep: Readonly<Record<string, string>>
  marks: Marks
  cleared: string
  /** The disclosure's words: Explorar's "Mais filtros" (#1478). */
  summary?: string
}) {
  const on = filtersOn(search)
  return (
    <details className="font-ui text-fg">
      <summary
        className={buttonClass({
          variant: 'secondary',
          className: 'list-none rounded-t-seat-top rounded-b-seat-bottom',
        })}
      >
        <Icon name="filter" size={18} />
        {summary ?? LIST_FILTERS.summary(on)}
      </summary>
      <form
        role="search"
        aria-label={GALLERY.filters}
        method="get"
        action={path}
        className="mt-3 flex flex-col gap-4 rounded-md border border-line bg-raised p-4"
      >
        <Kept keep={keep} />
        {search.lista_id && (
          <input type="hidden" name="lista_id" value={search.lista_id} />
        )}
        <Extras search={search} marks={marks} />
        <GalleryOfferFilters search={search} services={marks.marks} />
        <FilterFields
          groups={groups}
          filters={galleryListState(search)}
          nameOf={(group) =>
            triName(GALLERY_PARAMS, group as keyof typeof GALLERY_PARAMS)
          }
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit">{GALLERY.apply}</Button>
          {on > 0 && (
            <AppLink
              href={cleared}
              className={buttonClass({ variant: 'quiet' })}
            >
              {GALLERY.clear}
            </AppLink>
          )}
        </div>
      </form>
    </details>
  )
}

const asItIs = (draft: GallerySearch) => draft

/** A chip's words for a filter that is no list's value (#1102). */
function chipLabel(
  key: OtherFilter,
  search: GallerySearch,
  topRated: number,
): string {
  switch (key) {
    case 'nota':
      return GALLERY.chips.nota(search.nota ?? 0)
    case 'votos':
      return GALLERY.chips.votos(search.votos ?? 0)
    case 'classificacao':
      return GALLERY.chips.classificacao(search.classificacao ?? 'L')
    case 'oferta':
      return GALLERY.chips.oferta(offersOf(search))
    case 'ano':
      return GALLERY.chips.ano[search.ano ?? 'este']
    case 'visto':
      return search.visto === 'sim' ? GALLERY.seenYes : GALLERY.seenNo
    case 'lista_id':
      return GALLERY.filmList
    case 'lista':
      return GALLERY.watchlist
    case 'maior_nota':
      return GALLERY.topRated(topRated)
  }
}

/** Every filter on that is no list's value, each a chip with the query
 * without it (#1102): before, "Não vi" and "nota 8+" were only in the
 * sheet. */
const otherChips = (
  search: GallerySearch,
  topRated: number,
  quick: boolean,
): ReadonlyArray<OtherFilterChip<GallerySearch>> =>
  OTHER_FILTERS.filter(
    // Explorar's Já vi toggle says it in the row already (#1594): a chip
    // too showed the same filter twice.
    (key) => search[key] !== undefined && !(quick && key === 'visto'),
  ).map((key) => {
    const { [key]: _gone, ...without } = search
    return {
      key,
      label: chipLabel(key, search, topRated),
      without: without as GallerySearch,
    }
  })

/** The list groups Explorar's quick chips hold (#1478). */
const QUICK_GROUPS: readonly string[] = ['genres', 'decades', 'services']

/** How many filters are on that the quick chips do not show: Mais
 * filtros' count. */
function moreOn(search: GallerySearch): number {
  const state = galleryListState(search)
  const quick =
    QUICK_GROUPS.reduce(
      (n, group) =>
        n + Object.keys(state[group as keyof ListState] ?? {}).length,
      0,
    ) +
    (search.nota === undefined ? 0 : 1) +
    (search.visto === undefined ? 0 : 1)
  return filtersOn(search) - quick
}

/** Explorar's row of chips. On the phone it is one row that scrolls
 * sideways (#1558), so the first posters come up; from 560px it wraps.
 * The scroller is not positioned: a chip's menu, absolute, takes the
 * outer box as its containing block, so the scroller never clips it.
 * An edge that hides more chips fades (#1594, the segmented links' mask),
 * so a chip cut there reads as more to scroll; while a menu is open the
 * mask comes off, since it would cut the menu too. Before the script
 * (`wrap`: the server's page, and the first render) it wraps only where
 * the browser runs no script, so the plain form opens under its
 * disclosure, in the row; with the script on, the phone's row is one line
 * from the first paint, and the posters under it do not jump up when the
 * page hydrates (#1599: the wrapped row put the first poster 47px lower,
 * below the middle of the screen). */
function QuickRow({
  children,
  wrap = false,
}: {
  children: ReactNode
  wrap?: boolean
}) {
  const { ref, edges } = useHiddenEdges<HTMLDivElement>(!wrap)
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    const row = ref.current
    if (wrap || !row) return
    // `toggle` does not bubble: listen in the capture phase.
    const toggled = () => setMenu(row.querySelector('details[open]') !== null)
    row.addEventListener('toggle', toggled, true)
    return () => row.removeEventListener('toggle', toggled, true)
  }, [ref, wrap])
  return (
    <div className="relative">
      <div
        ref={ref}
        data-more={edges ?? undefined}
        style={menu ? undefined : fadeOf(edges)}
        className={cx(
          'flex items-start gap-2 py-2',
          wrap
            ? 'flex-wrap max-[559px]:scripting:-mx-4 max-[559px]:scripting:flex-nowrap max-[559px]:scripting:overflow-x-auto max-[559px]:scripting:px-4 max-[559px]:scripting:[scrollbar-width:none] max-[559px]:scripting:[&>*]:shrink-0'
            : 'overflow-x-auto [scrollbar-width:none] max-[559px]:-mx-4 max-[559px]:px-4 min-[560px]:flex-wrap min-[560px]:overflow-visible [&>*]:shrink-0',
        )}
      >
        {children}
      </div>
    </div>
  )
}

/** "Mais filtros": the sheet with everything the chips do not hold. */
function MoreFilters({ on, onOpen }: { on: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-sm border-(length:--border-width-stroke) px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        on > 0
          ? 'border-brand-ink bg-brand-tint text-brand-ink'
          : 'border-line-strong bg-raised text-fg hover:border-fg',
      )}
    >
      <Icon name="filter" size={18} />
      {GALLERY.moreFilters}
      {on > 0 && <span className="tabular-nums">· {on}</span>}
    </button>
  )
}

export type GalleryFilterBarProps = {
  options: GalleryView['options']
  search: GallerySearch
  onSearch?: (next: GallerySearch) => void
  /** Where the plain form goes: the rating mode's own page (#569). */
  path?: string
  /** Fields the form carries as they are (the kind, `pessoa`). */
  keep?: Readonly<Record<string, string>>
  /** Whose films the count is about, in the rating mode. */
  person?: string
  /** "Já vi?", "Na minha lista" and the streaming services. */
  marks?: boolean
  /** The shelves are on the page, "Os 250 de maior nota" with them. */
  shelves?: boolean
  /** What the count asks about a draft: the rating mode's "não vi". A
   * module's function, so the count is not asked again each render. */
  countOf?: (draft: GallerySearch) => GallerySearch
  noun?: { one: string; many: string; none?: string }
  /** Explorar's bar (#1478): Mais filtros first (#1558), which opens the
   * sheet in the middle with everything else, then the five quick chips. */
  quick?: boolean
  /** Ordenar (#1543) at the row's end: the rating mode's. Explorar puts
   * it beside the count (#1558). */
  sort?: boolean
  /** The address of a quick chip's choice: the rating mode's (#1508). */
  hrefOf?: HrefOf
}

export function GalleryFilterBar({
  options,
  search,
  onSearch,
  path = GALLERY_PATH,
  keep = {},
  person,
  marks = true,
  shelves = false,
  countOf = asItIs,
  noun,
  quick = false,
  sort = false,
  hrefOf,
}: GalleryFilterBarProps): ReactNode {
  const live = useHydrated() && onSearch !== undefined
  const { learned, learn } = useLearned(galleryListState(search))
  const only = marks ? LIST_GROUPS : LIST_GROUPS.filter((g) => g !== 'services')
  const namedOf = (state: ListState) =>
    listGroups(options, state, learned, only).map((group) =>
      group.id === 'services'
        ? { ...group, hint: GALLERY.servicesHint }
        : group,
    )
  const groupsOf = quick
    ? (state: ListState) =>
        namedOf(state).filter((group) => !QUICK_GROUPS.includes(group.id))
    : namedOf
  const flags: Marks = {
    marks,
    quick,
    shelves,
    topRated: options.topRated.size,
  }
  const count = useCallback(
    (draft: GallerySearch) =>
      readGalleryCount({
        data: { search: countOf(draft), ...(person && { pessoa: person }) },
      }),
    [person, countOf],
  )
  const kept = new URLSearchParams(keep).toString()
  if (!live) {
    // The plain form sends every filter, the quick ones too: a GET form
    // replaces the whole query.
    const plain = (
      <PlainFilters
        groups={namedOf(galleryListState(search))}
        search={search}
        path={path}
        keep={keep}
        marks={{ ...flags, quick: false }}
        cleared={kept === '' ? path : `${path}?${kept}`}
        summary={quick ? GALLERY.moreFilters : undefined}
      />
    )
    if (!quick) return plain
    return (
      <QuickRow wrap>
        {plain}
        <GalleryQuickFilters
          options={options}
          search={search}
          hrefOf={hrefOf}
          marks={marks}
        />
        {sort && <GallerySortMenu search={search} hrefOf={hrefOf} />}
      </QuickRow>
    )
  }
  return (
    <ListFilterControls
      applied={search}
      groups={groupsOf}
      named={namedOf}
      opener={
        quick
          ? (open) => (
              <QuickRow>
                <MoreFilters on={moreOn(search)} onOpen={open} />
                <GalleryQuickFilters
                  options={options}
                  search={search}
                  go={onSearch}
                  hrefOf={hrefOf}
                  marks={marks}
                />
                {sort && (
                  <GallerySortMenu
                    search={search}
                    go={onSearch}
                    hrefOf={hrefOf}
                  />
                )}
              </QuickRow>
            )
          : undefined
      }
      sheet={
        quick
          ? {
              title: GALLERY.moreFilters,
              size: 'center',
              upTo: (draft) =>
                Object.keys(galleryListState(draft).services ?? {}).length > 0,
            }
          : undefined
      }
      listOf={galleryListState}
      withList={withListState}
      count={count}
      onApply={onSearch}
      onFound={learn}
      noun={noun}
      on={filtersOn}
      others={(applied) => otherChips(applied, options.topRated.size, quick)}
      extra={(draft, set) => (
        <>
          <Extras search={draft} set={set} marks={flags} />
          <GalleryOfferFilters search={draft} set={set} services={marks} />
        </>
      )}
    />
  )
}
