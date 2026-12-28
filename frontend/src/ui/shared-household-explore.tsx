import type { Filters, Group } from '@filmes/finder/discovery'
import { pick } from '@filmes/finder/discovery'
import {
  EXPLORE_HIGHLIGHTS,
  filtersOn,
  otherChips,
  type ExploreChoice,
  type ExploreChrome,
} from '@filmes/finder/explore-chrome'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import { GALLERY_PARAMS, LIST_GROUPS } from '@filmes/finder/filter-fields'
import {
  discoverySearch,
  galleryListState,
  gallerySearch,
  withListState,
  type GallerySearch,
  type ListState,
} from '@filmes/finder/filter-query'
import type { ReadTags } from '@filmes/finder/tag-menu'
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
  lazy,
} from 'react'
import {
  countDraft,
  lookupOptions,
  readCasaTags,
} from '#/content/shared-household-actions'
import { Button, IconButton } from './ds/button'
import { Icon } from './ds/icons'
import { TextField } from './ds/field'
import { useTypedEarly } from './ds/typed-early'
import type { FilterGroup, FilterOption } from './ds/filter-sheet'
import {
  ChipLink,
  ExploreHeader,
  DisplayButton,
  FiltersButton,
  HighlightChips,
  KindChips,
  OwnOrder,
  STAR,
  ShelfChips,
} from './explore-header'
import { QuickMenu, SeenLink } from './gallery-filters'
import { ListFilterControls } from './list-filters'
import { GridRating } from './shared-household-viewer'

// Explorar's header in a Casa session (#2831): the site's own two rows and
// Filtros sheet, over the chips and the filters the server sends the phone
// and the TV too (`page.chrome`, `page.groups`). Each choice opens an
// address, or a new Session when a group watches.

/** The values on of a group that it does not list. */
function unlisted(group: Group | FilterGroup, on: object = {}) {
  const listed = new Set(group.options.map(({ value }) => value))
  return Object.keys(on).filter((value) => !listed.has(value))
}

type Names = Readonly<Record<string, Readonly<Record<string, string>>>>

const find = (
  person: string,
  field: string,
  query: string,
  filters?: Filters,
) => lookupOptions({ data: { person, field, query, filters } })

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
        return [{ id, title: group.title, options: group.options }]
      }),
    [groups],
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

/** The quick filters: Já vi goes around in place (`next`, #3173), the rest a
 * menu each; Gênero opens its own screen on the phone. */
function QuickChips({
  quick,
  hrefOf,
  go,
  openFacet,
}: Go<GallerySearch> & {
  quick: ExploreChrome['quick']
  openFacet: (facet: string) => void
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
    ) : (
      <QuickMenu
        key={chip.id}
        name={chip.name}
        choices={chip.choices}
        single={chip.single}
        foot={chip.foot}
        hrefOf={hrefOf}
        go={go}
        onPhone={chip.id === 'genres' ? () => openFacet('genero') : undefined}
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
        <IconButton
          icon="close"
          label={EXPLORE_WORDS.clearSearch}
          onClick={clear}
        />
      )}
    </form>
  )
}

/** The galeria's query in this address, with the group and its "Só o que
 * ninguém viu" of `filters`. */
const withGroup = (
  next: GallerySearch,
  { grupo, visto }: Filters,
): Filters => ({
  ...Object.fromEntries(
    Object.entries(next).map(([key, value]) => [key, String(value)]),
  ),
  ...(grupo && { grupo, ...(visto === 'todos' && { visto }) }),
})

/** Filters she chose, as the address writes them. */
const written = (filters: Filters) =>
  withGroup(discoverySearch(filters), filters)

/** How the galeria's query reads in this address, and back: the group and
 * its "Só o que ninguém viu" stay as they are. */
function useCasaSearch({ person, filters, hrefOf, open }: ExploreHeadProps) {
  const search = useMemo(() => discoverySearch(filters), [filters])
  const fieldsOf = (next: GallerySearch) => withGroup(next, filters)
  // The services are asked title by title: without them, the count is the
  // most it can be.
  const count = useCallback(
    (draft: Filters) => {
      const { servico: _, 'sem-servico': __, ...counted } = draft
      return countDraft({ person, filters: written(counted) })
    },
    [person],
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

/** Dar notas for the one who chooses, over this page's own grid: the chip
 * of the site's Explorar, lit while it is on (#3174). */
function CasaRate() {
  const { chooser, rating = false, setRating } = use(GridRating)
  return (
    chooser &&
    setRating && (
      <Button
        type="button"
        size="seat"
        selected={rating}
        aria-label={`${EXPLORE_WORDS.rate} · ${chooser.name}`}
        aria-pressed={rating}
        onClick={() => setRating(!rating)}
        className="whitespace-nowrap"
      >
        {rating ? <Icon name="check" size={16} /> : STAR}
        {EXPLORE_WORDS.rate}
      </Button>
    )
  )
}

/** Filtros (#3176), read when she first opens it. */
const CasaPanel = lazy(async () => ({
  default: (await import('./filter-panel')).CasaPanel,
}))

export function CasaExploreHead(props: ExploreHeadProps) {
  const { person, filters, page, open } = props
  const { groups } = page
  const casa = useCasaSearch(props)
  const { search, count, apply } = casa
  const { named, learn } = useListGroups(person, groups, search)
  const lookup = useCallback(
    (key: string, text: string, under?: Filters) =>
      find(person, key, text, under),
    [person],
  )
  const readTags = useCallback<ReadTags>(
    (under, asked) =>
      readCasaTags({ data: { person, filters: under, ...asked } }),
    [person],
  )
  return (
    <ListFilterControls
      applied={search}
      groups={named}
      opener={(openPanel, band) => (
        <ExploreHeader
          search={
            <>
              <Search filters={filters} go={open} />
              <FiltersButton
                on={filtersOn(search)}
                onOpen={() => openPanel()}
              />
              <CasaDisplay head={props} served={casa.served} />
            </>
          }
          rate={<CasaRate />}
          row={headerRow(props, casa, band, openPanel)}
        />
      )}
      listOf={galleryListState}
      withList={withListState}
      onApply={apply}
      others={(applied) => casaChips(applied, groups, !filters.grupo)}
      panel={(opening) => (
        <CasaPanel
          {...opening}
          filters={written(filters)}
          groups={groups}
          named={named}
          onFound={learn}
          count={count}
          find={lookup}
          readTags={readTags}
          onApply={(next) => open(written(next))}
        />
      )}
    />
  )
}
