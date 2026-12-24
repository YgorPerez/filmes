import type { Filters, Group } from '@filmes/finder/discovery'
import { pick } from '@filmes/finder/discovery'
import {
  EXPLORE_HIGHLIGHTS,
  filtersOn,
  moreOn,
  otherChips,
  quickOver,
  topRatedChoice,
  unfiltered,
  type ExploreChoice,
  type ExploreChrome,
} from '@filmes/finder/explore-chrome'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import {
  GALLERY_PARAMS,
  LIST_GROUPS,
  MAIN_GROUPS,
} from '@filmes/finder/filter-fields'
import { LIST_FILTERS } from '@filmes/finder/filter-options'
import {
  discoverySearch,
  galleryListState,
  gallerySearch,
  offerField,
  offersOf,
  withListState,
  type GallerySearch,
  type ListState,
} from '@filmes/finder/filter-query'
import { TitleSearch, titleFilters } from '@filmes/finder/title-search'
import type { ExploreHeadProps } from '@filmes/finder/web-discovery'
import { useQuery } from '@tanstack/react-query'
import {
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { countDraft, lookupOptions } from '#/content/shared-household-actions'
import { TriChip } from './ds/chip'
import { IconButton } from './ds/button'
import { Select, TextField } from './ds/field'
import { useTypedEarly } from './ds/typed-early'
import type { FilterGroup, FilterOption } from './ds/filter-sheet'
import { Segmented } from './ds/segmented'
import {
  ChipLink,
  ExploreHeader,
  DisplayButton,
  FiltersButton,
  HighlightChips,
  KindChips,
  OwnOrder,
  RateToggle,
  ShelfChips,
} from './explore-header'
import { QuickMenu, SeenLink } from './gallery'
import { GALLERY, nounOf } from './gallery-query'
import { ListFilterControls, TriToggle } from './list-filters'
import { GridRating } from './shared-household-viewer'

// Explorar's header in a Casa session (#2831): the site's own two rows and
// Filtros sheet, over the chips and the filters the server sends the phone
// and the TV too (`page.chrome`, `page.groups`). Each choice opens an
// address, or a new Session when a group watches.

type ListGroup = (typeof LIST_GROUPS)[number]
/** The values on of a group that it does not list. */
function unlisted(group: Group | FilterGroup, on: object = {}) {
  const listed = new Set(group.options.map(({ value }) => value))
  return Object.keys(on).filter((value) => !listed.has(value))
}

type Names = Readonly<Record<string, Readonly<Record<string, string>>>>

const MAIN = new Set<string>(MAIN_GROUPS)

/** The groups too large to list, each found by a search. */
const SEARCHES: Partial<Record<ListGroup, string>> = {
  tags: LIST_FILTERS.findTag,
  people: LIST_FILTERS.findPerson,
  sagas: LIST_FILTERS.findSaga,
  composers: LIST_FILTERS.findComposer,
  studios: LIST_FILTERS.findStudio,
}

const SHEET = {
  title: EXPLORE_WORDS.filters,
  size: 'center',
} as const

const serviceOn = (search: GallerySearch) =>
  galleryListState(search).services !== undefined

const find = (person: string, field: string, query: string) =>
  lookupOptions({ data: { person, field, query } })

/** The names of the values on that the page does not list: the ones she
 * just found, and those of the address, asked by their id. */
function useNames(person: string, groups: readonly Group[], state: ListState) {
  const [found, setFound] = useState<Names>({})
  const learn = (group: string, option: FilterOption) =>
    setFound((now) => ({
      ...now,
      [group]: { ...now[group], [option.value]: option.label },
    }))
  const unknown = LIST_GROUPS.flatMap((id) => {
    const field = GALLERY_PARAMS[id].include
    const group = groups.find((g) => g.key === field)
    if (!group?.lookup || id === 'tags') return []
    return unlisted(group, state[id]).map((value) => ({ id, field, value }))
  })
  const asked = useQuery({
    queryKey: ['casa-filter-names', person, unknown],
    enabled: unknown.length > 0,
    queryFn: async (): Promise<Names> => {
      const names: Record<string, Record<string, string>> = {}
      const answers = await Promise.all(
        unknown.map(({ field, value }) => find(person, field, value)),
      )
      unknown.forEach(({ id, value }, i) => {
        const label = answers[i]?.find((o) => o.value === value)?.label
        if (label !== undefined) names[id] = { ...names[id], [value]: label }
      })
      return names
    },
    staleTime: Infinity,
  }).data
  const nameOf = (group: string, value: string) =>
    found[group]?.[value] ?? asked?.[group]?.[value] ?? value
  return { nameOf, learn }
}

/** The server's list groups as the sheet takes them, each with the values
 * on that it does not list. */
function useListGroups(
  person: string,
  groups: readonly Group[],
  search: GallerySearch,
) {
  const { nameOf, learn } = useNames(person, groups, galleryListState(search))
  const listed = useMemo(
    () =>
      LIST_GROUPS.flatMap((id): FilterGroup[] => {
        const field = GALLERY_PARAMS[id].include
        const group = groups.find((g) => g.key === field)
        if (!group) return []
        const label = SEARCHES[id]
        return [
          {
            id,
            title: group.title,
            options: group.options,
            main: MAIN.has(id),
            ...(id === 'services' && {
              hint: LIST_FILTERS.servicesHint,
              uncounted: true,
            }),
            ...(label !== undefined && {
              search: { label, find: (text) => find(person, field, text) },
            }),
          },
        ]
      }),
    [person, groups],
  )
  const named = (state: ListState) =>
    listed.map((group) => ({
      ...group,
      options: [
        ...unlisted(group, state[group.id]).map((value) => ({
          value,
          label: nameOf(group.id, value),
        })),
        ...group.options,
      ],
    }))
  return { named, learn }
}

type Draft = {
  groups: readonly Group[]
  draft: GallerySearch
  set: (next: GallerySearch) => void
}

/** The sheet's controls that are no list, from the server's groups. A
 * group watches without the ones of a single person. */
function Extras({ groups, draft, set, alone }: Draft & { alone: boolean }) {
  const change = (patch: Record<string, unknown>) =>
    set(gallerySearch({ ...draft, ...patch }))
  const groupOf = (key: string) => groups.find((group) => group.key === key)
  const select = (key: 'votos' | 'classificacao') => {
    const group = groupOf(key)
    return (
      group && (
        <Select
          label={group.title}
          clearOnReselect
          value={String(draft[key] ?? '')}
          options={[{ value: '', label: EXPLORE_WORDS.any }, ...group.options]}
          onChange={(event) => change({ [key]: event.target.value })}
        />
      )
    )
  }
  const year = alone ? groupOf('ano') : undefined
  return (
    <>
      {select('votos')}
      {select('classificacao')}
      <ExtraMarks
        draft={draft}
        set={set}
        watchlist={alone ? groupOf('lista')?.title : undefined}
        topLabel={groupOf('maior_nota')?.options[0]?.label}
      />
      {year && (
        <Segmented
          label={year.title}
          showLabel
          options={[{ value: '', label: EXPLORE_WORDS.any }, ...year.options]}
          value={draft.ano ?? ''}
          onReselect={() => change({ ano: undefined })}
          onChange={(value) => change({ ano: value })}
        />
      )}
      {serviceOn(draft) && <Offers groups={groups} draft={draft} set={set} />}
    </>
  )
}

/** Na minha lista, on and off, and the Top 250, with three taps (#3173). */
function ExtraMarks({
  draft,
  set,
  watchlist,
  topLabel,
}: Pick<Draft, 'draft' | 'set'> & {
  watchlist: string | undefined
  topLabel: string | undefined
}) {
  const top = topRatedChoice(draft, 0)
  return (
    <div className="flex flex-wrap gap-2">
      {watchlist && (
        <TriChip
          label={watchlist}
          state={draft.lista === 'sim' ? 'include' : 'none'}
          onCycle={() =>
            set(
              gallerySearch({
                ...draft,
                lista: draft.lista === 'sim' ? undefined : 'sim',
              }),
            )
          }
        />
      )}
      {topLabel && (
        <TriChip
          label={topLabel}
          state={top.state}
          onCycle={() => set(top.next)}
        />
      )}
    </div>
  )
}

/** With a service on, which of its offers count. */
function Offers({ groups, draft, set }: Draft) {
  const group = groups.find(({ key }) => key === 'oferta')
  if (!group) return null
  const on = new Set<string>(offersOf(draft))
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-control-s">{group.title}</legend>
      <div className="flex flex-wrap gap-2">
        {group.options.map(({ value, label }) => (
          <TriChip
            key={value}
            label={label}
            state={on.has(value) ? 'include' : 'none'}
            onCycle={() =>
              set(
                gallerySearch({
                  ...draft,
                  oferta: offerField(
                    on.has(value)
                      ? [...on].filter((offer) => offer !== value)
                      : [...on, value],
                  ),
                }),
              )
            }
          />
        ))}
      </div>
    </fieldset>
  )
}

type Go<S> = { hrefOf: (next: S) => string; go: (next: S) => void }

/** Who else watches, and, with someone, whether the titles one of them saw
 * stay out. */
function GroupChips({
  groups,
  filters,
  hrefOf,
  go,
}: Go<Filters> & { groups: readonly Group[]; filters: Filters }) {
  const people = groups.find((group) => group.key === 'grupo')
  const seen = groups.find((group) => group.key === 'visto')
  if (!people) return null
  const { destaque: _, ...own } = filters
  const on = new Set(filters.grupo?.split(','))
  const everyone = seen && pick(own, seen, 'todos')
  return (
    <>
      <QuickMenu
        name={people.title}
        single={false}
        choices={people.options.map(({ value, label }) => ({
          key: value,
          label,
          on: on.has(value),
          next: pick(own, people, value),
        }))}
        hrefOf={hrefOf}
        go={go}
      />
      {everyone && filters.grupo && (
        <ChipLink
          href={hrefOf(everyone)}
          on={filters.visto !== 'todos'}
          go={() => go(everyone)}
        >
          Só o que ninguém viu
        </ChipLink>
      )}
    </>
  )
}

/** The quick filters: Já vi goes around in place in the row (`next`,
 * #3173) and is written out in Filtros, the rest a menu
 * each; Gênero opens its own screen on the phone. */
function QuickChips({
  quick,
  hrefOf,
  go,
  openFacet,
}: Go<GallerySearch> & {
  quick: ExploreChrome['quick']
  /** None over Filtros' draft, where Gênero is no quick filter. */
  openFacet?: (facet: string) => void
}) {
  return quick.map((chip) =>
    chip.next ? (
      <SeenLink
        key={chip.id}
        text={chip.text}
        on={chip.on}
        next={chip.next}
        hrefOf={hrefOf}
        go={go}
      />
    ) : chip.id === 'seen' ? (
      <TriToggle
        key={chip.id}
        label={chip.name}
        options={chip.choices.map((choice) => ({
          key: choice.key,
          label: choice.label,
          href: hrefOf(choice.next),
          current: choice.on,
        }))}
        go={(key) => {
          const choice = chip.choices.find((c) => c.key === key)
          if (choice) go(choice.next)
        }}
      />
    ) : (
      <QuickMenu
        key={chip.id}
        name={chip.name}
        choices={chip.choices}
        single={chip.single}
        foot={chip.foot}
        hrefOf={hrefOf}
        go={go}
        onPhone={
          openFacet && chip.id === 'genres'
            ? () => openFacet(chip.id)
            : undefined
        }
      />
    ),
  )
}

/** The search box: Enter searches, since each search opens a page. Every
 * way in, Back too, loads the document, so she may type before React is
 * here: the box keeps that text, which React would put back to the
 * address's, and an Enter that early does nothing (`method="dialog"`). */
function Search({ filters, go }: { filters: Filters; go: Go<Filters>['go'] }) {
  const [text, type] = useState(filters.q ?? '')
  const input = useRef<HTMLInputElement>(null)
  useTypedEarly(input, text, type)
  // A search is the Catálogo's: it leaves a Destaque of its own.
  const { destaque: _, ...own } = filters
  const send = (value: string) => go(titleFilters(own, value))
  const clear = () => {
    type('')
    if (filters.q) send('')
  }
  return (
    <form
      role="search"
      method="dialog"
      className="flex min-w-0 flex-1 items-end gap-1"
      onSubmit={(event) => {
        event.preventDefault()
        send(text)
      }}
    >
      <div className="min-w-0 flex-1">
        <TitleSearch value={text} change={type} submit={send}>
          {(field) => (
            <TextField
              ref={input}
              type="search"
              name="q"
              icon="search"
              label={field.label}
              hideLabel
              placeholder={field.placeholder}
              autoComplete="off"
              enterKeyHint="search"
              value={field.value}
              onChange={(event) => field.change(event.target.value)}
            />
          )}
        </TitleSearch>
      </div>
      {text !== '' && (
        <IconButton icon="close" label={GALLERY.clearSearch} onClick={clear} />
      )}
    </form>
  )
}

/** How the galeria's query reads in this address, and back: the group and
 * its "Só o que ninguém viu" stay as they are. */
function useCasaSearch({ person, filters, hrefOf, open }: ExploreHeadProps) {
  const { grupo, visto } = filters
  const search = useMemo(() => discoverySearch(filters), [filters])
  const fieldsOf = useCallback(
    (next: GallerySearch): Filters => ({
      ...Object.fromEntries(
        Object.entries(next).map(([key, value]) => [key, String(value)]),
      ),
      ...(grupo && { grupo, ...(visto === 'todos' && { visto }) }),
    }),
    [grupo, visto],
  )
  // The services are asked title by title: without them, the count is the
  // most it can be.
  const count = useCallback(
    (draft: GallerySearch) => {
      const { services: _, ...lists } = galleryListState(draft)
      return countDraft({
        person,
        filters: fieldsOf(withListState(draft, lists)),
      })
    },
    [person, fieldsOf],
  )
  // The server's chips carry a child's age limit, which it applies by
  // itself: only the one she asked goes to the address.
  const asked = (next: GallerySearch) =>
    fieldsOf(gallerySearch({ ...next, classificacao: search.classificacao }))
  return {
    search,
    count,
    apply: (next: GallerySearch) => open(fieldsOf(next)),
    own: {
      hrefOf: (next: GallerySearch) => hrefOf(fieldsOf(next)),
      go: (next: GallerySearch) => open(fieldsOf(next)),
    },
    served: {
      hrefOf: (next: GallerySearch) => hrefOf(asked(next)),
      go: (next: GallerySearch) => open(asked(next)),
    },
  }
}

/** Lançamentos, the Destaque that is a list of its own, inside the Casa. */
const highlighted = (choices: ExploreChrome['highlights']) =>
  choices.map((choice): ExploreChoice<Filters> => {
    const { destaque } = choice.next
    return { ...choice, next: destaque ? { destaque } : {} }
  })

/** The row's chips: kinds, Destaques, quick filters and what is on. */
function headerRow(
  { filters, page: { groups, chrome }, hrefOf, open }: ExploreHeadProps,
  { search, own, served }: ReturnType<typeof useCasaSearch>,
  band: ReactNode,
  openFacet: (facet: string) => void,
) {
  return {
    kinds: <KindChips search={search} none={!!filters.destaque} {...own} />,
    highlights: chrome && !search.q && (
      <HighlightChips lists={false} arrivals={false}>
        <ShelfChips
          choices={highlighted(chrome.highlights)}
          hrefOf={hrefOf}
          go={open}
        />
        <ShelfChips choices={chrome.shelves} {...served} />
      </HighlightChips>
    ),
    quick: (
      <>
        <GroupChips
          groups={groups}
          filters={filters}
          hrefOf={hrefOf}
          go={open}
        />
        {chrome && (
          <QuickChips quick={chrome.quick} openFacet={openFacet} {...served} />
        )}
      </>
    ),
    active: band,
  }
}

/** The chips of what is on that is no list's value, the server's own words
 * for the highest rated. */
function casaChips(
  applied: GallerySearch,
  groups: readonly Group[],
  alone: boolean,
) {
  const topRated = groups.find((group) => group.key === 'maior_nota')
    ?.options[0]?.label
  return otherChips(applied, 0, alone).map((chip) =>
    ['maior_nota', 'sem-maior_nota'].includes(chip.key) &&
    topRated !== undefined
      ? { ...chip, label: topRated }
      : chip,
  )
}

/** Ordenar, or in Lançamentos the order they have (#2970); a group has
 * none. */
function CasaDisplay({
  head: { page, filters, hrefOf },
  served,
}: { head: ExploreHeadProps } & Pick<
  ReturnType<typeof useCasaSearch>,
  'served'
>) {
  const sort = page.chrome?.sort
  if (sort) return <DisplayButton choices={sort.choices} {...served} />
  const own = EXPLORE_HIGHLIGHTS.find((key) => key === filters.destaque)
  return (
    own && (
      <OwnOrder order={EXPLORE_WORDS.ownOrder[own]} href={hrefOf(filters)} />
    )
  )
}

/** Dar notas for the one who chooses, over this page's own grid. */
function CasaRate() {
  const { chooser, rating = false, setRating } = use(GridRating)
  return (
    chooser &&
    setRating && (
      <RateToggle
        name={chooser.name}
        rating={rating}
        onToggle={() => setRating(!rating)}
      />
    )
  )
}

export function CasaExploreHead(props: ExploreHeadProps) {
  const { person, filters, page, open } = props
  const { groups, chrome } = page
  const casa = useCasaSearch(props)
  const { search, count, apply } = casa
  const { named, learn } = useListGroups(person, groups, search)
  const alone = !filters.grupo
  return (
    <ListFilterControls
      applied={search}
      groups={named}
      inline
      pages
      opener={(openSheet, on, band) => (
        <ExploreHeader
          search={
            <>
              <Search filters={filters} go={open} />
              <FiltersButton on={on} onOpen={() => openSheet()} />
              <CasaDisplay head={props} served={casa.served} />
            </>
          }
          rate={<CasaRate />}
          row={headerRow(props, casa, band, openSheet)}
        />
      )}
      sheet={SHEET}
      listOf={galleryListState}
      withList={withListState}
      count={count}
      onApply={apply}
      onFound={learn}
      noun={nounOf(search)}
      on={filtersOn}
      others={(applied) => casaChips(applied, groups, alone)}
      more={moreOn}
      clear={unfiltered}
      quick={
        chrome &&
        ((draft, set) => (
          <QuickChips
            quick={quickOver(chrome.quick, draft)}
            hrefOf={casa.own.hrefOf}
            go={set}
          />
        ))
      }
      extra={(draft, set) => (
        <Extras groups={groups} draft={draft} set={set} alone={alone} />
      )}
    />
  )
}
