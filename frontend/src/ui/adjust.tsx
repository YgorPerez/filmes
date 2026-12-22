import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  useEffectEvent,
  useReducer,
  type CSSProperties,
  useCallback,
  type KeyboardEvent,
} from 'react'
import {
  SESSION_PARAMS,
  listFieldsOf,
  triName,
  type ListOptions,
  type ListState,
} from '#/content/gallery-search'
import {
  ADJUST,
  SEED_GRID,
  type TagChip,
  TAG_PICKER,
  labelOf,
} from './request-summary'
import { FilterFields } from './ds/filter-fields'
import { FilterGroupSection, type FilterGroup } from './ds/filter-sheet'
import { FILTER_SHEET, clearGroup, type FilterState } from './ds/filter-state'
import { useHydrated } from './post-form'
import { LIST_FILTERS, listGroups, GALLERY } from './gallery-query'
import { useLearned, TriToggle } from './list-filters'
import type {
  SeedGridFilters,
  PanelSlider,
  PopularTag,
  TagMatch,
} from '@filmes/engine'
import type { SeedLoaders } from '#/content/people'
import type { GridTile, TagAnswer } from '#/platform/people'
import { SessionCover } from './session-frame'
import { InlineIcon as Icon, InlineIcon } from './ds/icons'
import type { ChosenFilm } from './film-lookup'
import { QuickMenu, type Choice } from './gallery'
import { FinderCardSkeleton } from './ds/finder-card'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'
import { controlValues } from './session-actions'
import { panelDefaultField, panelField } from '#/content/session-request'
import { DJ_PANEL, stepOfMood, capitalized } from './household-settings'
import { AppLink, Button } from './ds/button'
import { formButtonClass, FIELD } from './ds/button-class'
import { Option } from './ds/option'

// The list filters of Pedir filme and Editar o pedido (#1531, map #1503): the Galeria's filter groups, each in a step
// of its own (the Climas' Só de and Nada de in Clima, the people in Parecido, the services in Onde assistir, the
// genres and decades in Gênero e época, country, language, prize and curated list in Origem e prêmios, the tags in
// Tags), with the Galeria's pieces, so a filter looks and works the same in both places. The Ajustar sheet that held
// them went away. One state holds every group and posts it once, as hidden fields under the names it always posted;
// before the JavaScript, each step's groups are the plain form's three-way fields.

const paramNames = Object.values(SESSION_PARAMS).flatMap((p) => [
  p.include,
  p.exclude,
])

const nameOf = (group: string) =>
  triName(SESSION_PARAMS, group as keyof typeof SESSION_PARAMS)

/** The form's data with `next` in place of the filters it holds, before
 * the hidden fields redraw. */
function formDataWith(form: HTMLFormElement, next: ListState) {
  const data = new FormData(form)
  for (const name of paramNames) data.delete(name)
  for (const [name, value] of listFieldsOf(next, SESSION_PARAMS)) {
    data.append(name, value)
  }
  return data
}

/** A section of a step: its title, then its fields; an `h3` under the
 * step's question. `id` is where a link lands. */
export function AdjustSection({
  id,
  title,
  lead,
  children,
}: {
  id?: string
  title: string
  lead?: string
  children: ReactNode
}) {
  const heading = useId()
  return (
    <section
      id={id}
      aria-labelledby={heading}
      className="flex scroll-mt-16 flex-col gap-lg"
    >
      <div className="flex flex-col gap-xs">
        <h3 id={heading} className="font-display text-title">
          {title}
        </h3>
        {lead && <p className="text-meta text-ink-2">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

/** The groups as the steps name them: the Climas said as the Session's
 * (#1040), the people as "Com um diretor ou ator?", and the services,
 * under Só o que temos, marked or not (#1645). */
function namedGroups(
  groups: readonly FilterGroup[],
  picked: readonly string[],
): FilterGroup[] {
  const named: Readonly<Record<string, Partial<FilterGroup>>> = {
    moods: {
      title: LIST_FILTERS.sessionMoods,
      hint: LIST_FILTERS.sessionMoodsHint(picked),
      stateLabel: LIST_FILTERS.sessionMoodOf,
    },
    people: { title: ADJUST.people },
    services: { title: ADJUST.services, includeOnly: true },
  }
  return groups.map((group) => ({ ...group, ...named[group.id] }))
}

export type RequestFiltersProps = {
  /** The list filters' options; none, what the request asked rides along
   * as it was. */
  lists?: ListOptions | null
  /** The list filters the request asks already. */
  initial: ListState
  /** The Climas the request asks, for the Climas' group hint. */
  moods?: readonly string[]
  /** The filters changed: the form's data with them (the night on the
   * bar, the summary's lines). */
  onChange?: (data: FormData) => void
}

/** The one state of the list filters, with what the searches found, and
 * the groups as the steps name them. `fields` posts it, inside the
 * form; `groups(ids)` draws some of the groups, where a step shows them. */
export function useRequestFilters({
  lists,
  initial,
  moods = [],
  onChange,
}: RequestFiltersProps) {
  const live = useHydrated()
  const [state, setState] = useState(initial)
  const { learned, learn } = useLearned(state)
  const form = useRef<HTMLFormElement | null>(null)
  const all = namedGroups(lists ? listGroups(lists, state, learned) : [], moods)
  // What the last change left, before the redraw: two changes in one
  // tap build on each other.
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  }, [state])
  const apply = (next: FilterState) => {
    latest.current = next
    setState(next)
    if (form.current !== null) onChange?.(formDataWith(form.current, next))
  }
  /** Takes the values of `groups` out; nothing when none is on. */
  const clear = (groups: readonly string[]) => {
    const next = groups.reduce(
      (filters, group) => clearGroup(filters, group),
      latest.current,
    )
    if (groups.some((group) => latest.current[group] !== undefined)) apply(next)
  }
  // The hidden fields come with the hydration: the form's data is read
  // again once they are there, or the summary misses what a link asked.
  const changed = useRef(onChange)
  useEffect(() => {
    changed.current = onChange
  }, [onChange])
  useEffect(() => {
    if (live && lists && form.current !== null)
      changed.current?.(new FormData(form.current))
  }, [live, lists])
  const fields = (
    <div
      className="contents"
      ref={(node) => {
        form.current = node?.closest('form') ?? null
        const target = form.current
        if (!target || (!live && lists)) return
        const collect = ({ formData }: FormDataEvent) => {
          for (const [name, value] of listFieldsOf(state, SESSION_PARAMS))
            formData.append(name, value)
        }
        target.addEventListener('formdata', collect)
        return () => target.removeEventListener('formdata', collect)
      }}
    />
  )
  // The services' group has values to show (#1645).
  const services = all.some(
    (group) => group.id === 'services' && group.options.length > 0,
  )
  return { state, all, apply, clear, learn, live, fields, services }
}

export type RequestFilters = ReturnType<typeof useRequestFilters>

/** Some of the filter groups, by id, in a step: the Galeria's group with
 * its chips and search, or, before the JavaScript, the plain form's
 * three-way fields. A group the options do not have is left out. */
export function FilterGroups({
  filters,
  ids,
}: {
  filters: RequestFilters
  ids: readonly string[]
}) {
  const wanted = new Set(ids)
  const groups = filters.all.filter((group) => wanted.has(group.id))
  if (groups.length === 0) return null
  if (!filters.live)
    return (
      <FilterFields groups={groups} filters={filters.state} nameOf={nameOf} />
    )
  return (
    <div className="flex flex-col">
      <p className="mb-2 text-caption text-fg-2">
        {groups.every((group) => group.includeOnly)
          ? ADJUST.includeHint
          : FILTER_SHEET.hint}
      </p>
      {groups.map((group) => (
        <FilterGroupSection
          key={group.id}
          group={group}
          filters={filters.state}
          onChange={filters.apply}
          onFound={filters.learn}
          rank="sub"
        />
      ))}
    </div>
  )
}

// The Grade de sementes (#499, map #455): "filmes como o de hoje", poster
// tiles the engine proposes for the Presentes checked (`seedGrid`). A tap
// picks a tile for "Parecido com" (the form's `parecido`, which the grid
// shares with the Catálogo search) and opens, right after it, the 3 most
// similar films (`expandSeed`, once per tile); a second tap lets it go. At
// the engine's maximum (5) the other tiles dim. On a night of Séries de TV
// (the form's `tipo`, #531) the tiles are shows, loaded again when the kind
// changes. Above the grid, "Sua escolha" with a badge to let each pick go,
// the one place a pick shows, the search's too (#1646). A film the search
// took and the grid does not show comes first, with its title on the
// cover. It
// needs the JavaScript: before it, "Parecido com" is the field of ids.
// The grid asks the server as soon as the form opens (#1507), not when
// its step comes near the screen: the engine takes seconds to measure a
// cold grid, and the Dono spends them on the first steps. The covers come
// apart, a few per call, so the titles show while TMDB answers. The form
// keeps each grid by Presentes and kind, and each cover, while the page
// lives: back to Presentes already asked for, the grid is there at once.
// Above it, with the form's list options (#1582), the Galeria's quick
// filters: Já vi (a film anyone in Quem has seen; Não vi, none of them),
// Gênero and Década, one line, and under it a line that says what Já vi
// shows (#1646). Each narrows the engine's grid; the picks, the 5
// maximum and the 3 a pick opens stay as they are. Pedir filme opens on
// Já vi, or on Todos when Já vi would leave the grid empty.

/** How many covers one call asks for: a phone's first row and a piece of
 * the next, so the first covers do not wait for the last. */
const COVERS_PER_CALL = 6
/** How many grids the form keeps, the least recently shown going first. */
const GRIDS_KEPT = 12

/** The picks' label, as the search writes it: "Title (year)". */
const tileLabel = (tile: Pick<GridTile, 'title' | 'year'>) =>
  tile.year === null ? tile.title : `${tile.title} (${tile.year})`

type Loaded = { tiles: readonly GridTile[]; maxPicks: number }

/** The picks the grid does not show, as tiles to lead it. */
const pickedTiles = (
  chosen: readonly ChosenFilm[],
  tiles: readonly GridTile[],
): GridTile[] =>
  chosen
    .filter((film) => !tiles.some((tile) => tile.id === film.id))
    .map((film) => ({
      id: film.id,
      title: film.label ?? film.id,
      year: null,
      poster: null,
      newToThem: false,
    }))

/** `opened` right after the tile `after`, each film once. */
const insertAfter = (
  tiles: readonly GridTile[],
  after: string,
  opened: readonly GridTile[],
) => {
  const fresh = opened.filter((o) => !tiles.some((tile) => tile.id === o.id))
  const at = tiles.findIndex((tile) => tile.id === after) + 1
  return [...tiles.slice(0, at), ...fresh, ...tiles.slice(at)]
}

/** Films or Séries de TV, as the Recomendação the grid seeds (#531). */
type Kind = 'film' | 'show'

/** The kind as the server functions take it: nothing for films. */
const kindParam = (kind: Kind) => (kind === 'show' ? { kind } : {})

/** A grid as the server answered it: its tiles, or refused. */
type Grid = Loaded | 'refused'

/** What a grid is asked for, as one key: the Presentes, the kind and the
 * filters. Empty while nobody is checked. */
const gridKey = (
  attendees: readonly string[],
  kind: Kind,
  filters: SeedGridFilters,
) =>
  attendees.length === 0 ? '' : JSON.stringify({ attendees, kind, filters })

type Asked = {
  attendees: string[]
  kind: Kind
  filters: SeedGridFilters
}

/** The filters as the server takes them: nothing when none is on. */
const filtersParam = (filters: SeedGridFilters) =>
  filters.seen === undefined &&
  (filters.genres ?? []).length === 0 &&
  (filters.decades ?? []).length === 0
    ? {}
    : { filters }

/** The grid as the server answered it for the Presentes and kind `key`. */
type Answered = { key: string; grid: Grid }

/** An answer asked for, and what it was once it came. */
type Kept<A> = { readonly asked: Promise<A>; value?: A }

/** What the form keeps of the server's answers while the page lives: the
 * grids by Presentes and kind, the covers by film. A refused or failed
 * answer is not kept: the next time asks again. */
type Memory = {
  readonly grids: Map<string, Kept<Grid>>
  readonly covers: Map<string, Kept<string | null>>
}

const memories = new WeakMap<SeedLoaders, Memory>()

const memoryOf = (loaders: SeedLoaders): Memory => {
  const kept = memories.get(loaders)
  if (kept !== undefined) return kept
  const memory: Memory = { grids: new Map(), covers: new Map() }
  memories.set(loaders, memory)
  return memory
}

/** The grid for `key`, kept or asked for now. */
function rememberedGrid(
  loaders: SeedLoaders,
  key: string,
  request: Parameters<SeedLoaders['grid']>[0],
): Promise<Grid> {
  const { grids } = memoryOf(loaders)
  const kept = grids.get(key)
  if (kept !== undefined) {
    grids.delete(key)
    grids.set(key, kept)
    return kept.asked
  }
  const asked = loaders.grid(request).then(
    (answer): Grid => ('tiles' in answer ? answer : 'refused'),
    (): Grid => 'refused',
  )
  const entry: Kept<Grid> = { asked }
  grids.set(key, entry)
  for (const oldest of grids.keys()) {
    if (grids.size <= GRIDS_KEPT) break
    grids.delete(oldest)
  }
  return asked.then((grid) => {
    if (grid === 'refused') {
      if (grids.get(key) === entry) grids.delete(key)
    } else entry.value = grid
    return grid
  })
}

/** The covers of `films` not yet kept or asked for, `COVERS_PER_CALL` per
 * call; `came` hears of each call's covers as they come. */
function rememberCovers(
  loaders: SeedLoaders,
  films: readonly string[],
  came: () => void,
) {
  const { covers } = memoryOf(loaders)
  const missing = films.filter((id) => !covers.has(id))
  for (let at = 0; at < missing.length; at += COVERS_PER_CALL) {
    const chunk = missing.slice(at, at + COVERS_PER_CALL)
    const asked = loaders.covers({ films: chunk }).catch(() => null)
    for (const id of chunk) {
      const entry: Kept<string | null> = {
        asked: asked.then((posters) => {
          if (posters === null) covers.delete(id)
          else entry.value = posters[id] ?? null
          return entry.value ?? null
        }),
      }
      covers.set(id, entry)
    }
  }
  for (const id of films) void covers.get(id)?.asked.then(came)
}

/** A tile with the cover kept for it, when it came without one. */
const withKeptCover = (memory: Memory, tile: GridTile): GridTile => {
  const poster = tile.poster ?? memory.covers.get(tile.id)?.value ?? null
  return poster === tile.poster ? tile : { ...tile, poster }
}

/** The grid for the Presentes `attendees`, the picks `chosen` first,
 * loaded again when the Presentes or the filters change (null while it
 * loads), each
 * tile with its cover as it comes; and the tiles already opened, which
 * start again with each grid. */
function useLoaded(
  attendees: readonly string[],
  chosen: readonly ChosenFilm[],
  loaders: SeedLoaders,
  kind: Kind,
  filters: SeedGridFilters,
) {
  const [answered, setAnswered] = useState<Answered | null>(null)
  const [, coversCame] = useReducer((n: number) => n + 1, 0)
  const expanded = useRef(new Set<string>())
  const key = gridKey(attendees, kind, filters)
  const picks = useEffectEvent(() => chosen.slice(0, 5).map((film) => film.id))
  useEffect(() => {
    if (key === '') return
    const stale = new AbortController()
    const asked = JSON.parse(key) as Asked
    void rememberedGrid(loaders, key, {
      attendees: asked.attendees,
      picked: picks(),
      ...kindParam(asked.kind),
      ...filtersParam(asked.filters),
    }).then((grid) => {
      if (stale.signal.aborted) return
      expanded.current = new Set()
      setAnswered({ key, grid })
      if (grid === 'refused') return
      const bare = grid.tiles.filter((tile) => tile.poster === null)
      rememberCovers(
        loaders,
        bare.map((tile) => tile.id),
        () => !stale.signal.aborted && coversCame(),
      )
    })
    return () => stale.abort()
  }, [key, loaders])
  const memory = memoryOf(loaders)
  const grid =
    answered?.key === key
      ? answered.grid
      : (memory.grids.get(key)?.value ?? null)
  const loaded =
    grid === null || grid === 'refused'
      ? grid
      : {
          ...grid,
          tiles: grid.tiles.map((tile) => withKeptCover(memory, tile)),
        }
  const setTiles = (tiles: (now: readonly GridTile[]) => GridTile[]) =>
    setAnswered((now) =>
      now && typeof now.grid === 'object'
        ? { ...now, grid: { ...now.grid, tiles: tiles(now.grid.tiles) } }
        : now,
    )
  return { loaded, setTiles, key, expanded }
}

/** The filters with Já vi in the state `seen`. */
const withSeen = (
  filters: SeedGridFilters,
  seen: SeedGridFilters['seen'],
): SeedGridFilters => {
  const { seen: _gone, ...rest } = filters
  return seen === undefined ? rest : { ...rest, seen }
}

type SeedGridAsk = {
  attendees: readonly string[]
  chosen: readonly ChosenFilm[]
  take: (film: ChosenFilm) => void
  drop: (id: string) => void
  loaders: SeedLoaders
  /** Films (the default) or Séries de TV (#531). */
  kind?: Kind
  /** The filters the grid opens with (#1582): Pedir filme's open on the
   * films the group has seen; none when absent. */
  startFilters?: SeedGridFilters
}

/** Where the grid stands: nobody to ask for, on its way, refused or
 * there. */
const gridState = (key: string, loaded: unknown) =>
  key === ''
    ? ('noAttendees' as const)
    : loaded === null
      ? ('loading' as const)
      : loaded === 'refused'
        ? ('refused' as const)
        : ('ready' as const)

export function useSeedGrid({
  attendees,
  chosen,
  take,
  drop,
  loaders,
  kind = 'film',
  startFilters = {},
}: SeedGridAsk) {
  // Until the Dono touches the row, the grid stands on the start filters,
  // or on them without Já vi where Já vi left it empty: nobody in Quem has
  // seen a film of the kind (a night of Séries, a new account), and the
  // grid is never empty before she asks for it.
  const [touched, setTouched] = useState<SeedGridFilters | null>(null)
  const [emptyStarts, addEmptyStart] = useReducer(
    (keys: ReadonlySet<string>, key: string) =>
      keys.has(key) ? keys : new Set([...keys, key]),
    new Set<string>(),
  )
  const startKey = gridKey(attendees, kind, startFilters)
  const filters =
    touched ??
    (startFilters.seen === 'seen' && emptyStarts.has(startKey)
      ? withSeen(startFilters, undefined)
      : startFilters)
  const setFilters = (next: SeedGridFilters) => setTouched(next)
  const { loaded, setTiles, key, expanded } = useLoaded(
    attendees,
    chosen,
    loaders,
    kind,
    filters,
  )
  const emptyStart =
    touched === null &&
    startFilters.seen === 'seen' &&
    key === startKey &&
    typeof loaded === 'object' &&
    loaded !== null &&
    loaded.tiles.length === 0
  useEffect(() => {
    if (emptyStart) addEmptyStart(startKey)
  }, [emptyStart, startKey])
  const tiles = typeof loaded === 'object' && loaded ? loaded.tiles : []
  const maxPicks = typeof loaded === 'object' && loaded ? loaded.maxPicks : 5
  const open = (tile: GridTile) => {
    if (expanded.current.has(tile.id)) return
    expanded.current.add(tile.id)
    const shown = tiles.map((t) => t.id)
    loaders
      .expand({
        attendees: [...attendees],
        filmId: tile.id,
        shown,
        ...kindParam(kind),
      })
      .then(
        (answer) => {
          if (!('tiles' in answer)) return
          setTiles((now) => insertAfter(now, tile.id, answer.tiles))
        },
        () => undefined,
      )
  }
  const onToggle = (tile: GridTile) => {
    if (chosen.some((film) => film.id === tile.id)) return drop(tile.id)
    if (chosen.length >= maxPicks) return
    take({ id: tile.id, label: tileLabel(tile) })
    open(tile)
  }
  return {
    // The empty start is on its way to Todos: it waits, not "empty".
    state: emptyStart ? ('loading' as const) : gridState(key, loaded),
    tiles: [...pickedTiles(chosen, tiles), ...tiles],
    maxPicks,
    kind,
    /** One Presente: her tiles say "novo pra você" (#966). */
    solo: attendees.length === 1,
    onToggle,
    onRemove: drop,
    filters,
    setFilters,
  }
}

type FilterGroupName = 'genres' | 'decades'

/** The filters with a group's values, or without the group when none. */
const withGroup = (
  filters: SeedGridFilters,
  group: FilterGroupName,
  values: readonly string[],
): SeedGridFilters => {
  const { [group]: _gone, ...rest } = filters
  if (values.length === 0) return rest
  return group === 'genres'
    ? { ...rest, genres: [...values] }
    : { ...rest, decades: values.map(Number) }
}

/** A group's values as the menu's choices, "Tanto faz" first, as the
 * Galeria's quick filters have them. */
function groupChoices(
  lists: ListOptions | null,
  filters: SeedGridFilters,
  group: FilterGroupName,
): Choice<SeedGridFilters>[] {
  if (lists === null) return []
  const [listed] = listGroups(lists, {}, {}, [group])
  const values = (filters[group] ?? []).map(String)
  const chosen = new Set(values)
  const choices = (listed?.options ?? []).map((option) => {
    const on = chosen.has(option.value)
    return {
      key: option.value,
      label: option.label,
      on,
      next: withGroup(
        filters,
        group,
        on
          ? values.filter((v) => v !== option.value)
          : [...values, option.value],
      ),
    }
  })
  if (choices.length === 0) return []
  return [
    {
      key: 'tanto-faz',
      label: GALLERY.listAny,
      on: values.length === 0,
      next: withGroup(filters, group, []),
      any: true,
    },
    ...choices,
  ]
}

/** What a closed Gênero or Década chip says: the value on ("Drama", or
 * "Drama +1"), or the group's name with none (#1646). */
function chipWords<S>(name: string, choices: readonly Choice<S>[]) {
  const on = choices.filter((choice) => choice.on && !choice.any)
  const [first] = on
  return first === undefined ? name : SEED_GRID.chip(first.label, on.length - 1)
}

/** Já vi's three states: anyone in Quem has seen it, none of them, or
 * either. */
const SEEN_STATES = [
  ['tanto-faz', undefined, SEED_GRID.seenAny],
  ['sim', 'seen', GALLERY.seenYes],
  ['nao', 'unseen', GALLERY.seenNo],
] as const

/** The grid's menus link here: the grid needs the JavaScript, which keeps
 * a tap on the page. */
const HERE = () => '#parecido'

/** The row over the grid (#1582): Já vi, Gênero and Década, on one line
 * (#1646): the chips give way, their words cut short. */
function SeedFilters({
  lists,
  filters,
  onChange,
}: {
  /** Gênero's and Década's values; null when the engine gave none: Já vi
   * alone. */
  lists: ListOptions | null
  filters: SeedGridFilters
  onChange: (next: SeedGridFilters) => void
}) {
  const genres = groupChoices(lists, filters, 'genres')
  const decades = groupChoices(lists, filters, 'decades')
  return (
    <div
      role="group"
      aria-label={SEED_GRID.filters}
      className="flex min-w-0 items-center gap-xs"
    >
      <TriToggle
        label={SEED_GRID.seenLabel}
        dense
        options={SEEN_STATES.map(([key, value, label]) => ({
          key,
          label,
          href: HERE(),
          current: filters.seen === value,
        }))}
        go={(key) => {
          const state = SEEN_STATES.find(([k]) => k === key)
          if (state) onChange(withSeen(filters, state[1]))
        }}
      />
      <QuickMenu<SeedGridFilters>
        name={GALLERY.genre}
        words={chipWords(GALLERY.genre, genres)}
        choices={genres}
        single={false}
        go={onChange}
        hrefOf={HERE}
        dense
      />
      <QuickMenu<SeedGridFilters>
        name={GALLERY.decade}
        words={chipWords(GALLERY.decade, decades)}
        choices={decades}
        single={false}
        go={onChange}
        hrefOf={HERE}
        dense
      />
    </div>
  )
}

/** The line over the tiles (#1646): what Já vi's state shows, or why no
 * tile passes the filters. */
function SeenHint({
  filters,
  empty,
}: {
  filters: SeedGridFilters
  empty: boolean
}) {
  const { seenHint } = SEED_GRID
  return (
    <p className="text-caption text-fg-2">
      {empty
        ? SEED_GRID.empty(filters.seen === 'seen')
        : filters.seen === undefined
          ? seenHint.any
          : seenHint[filters.seen]}
    </p>
  )
}

/** "Sua escolha · N": each pick with its badge to let it go. */
function Picks({
  chosen,
  onRemove,
}: {
  chosen: readonly ChosenFilm[]
  onRemove: (id: string) => void
}) {
  if (chosen.length === 0) return null
  return (
    <div className="flex flex-col gap-xs">
      <span className="text-control-s">{SEED_GRID.chosen(chosen.length)}</span>
      <ul
        aria-label={SEED_GRID.chosen(chosen.length)}
        className="flex flex-wrap gap-sm"
      >
        {chosen.map((film) => {
          const label = film.label ?? film.id
          return (
            <li
              key={film.id}
              className="flex min-h-touch items-center gap-xs rounded-full border border-fg bg-raised pl-md text-caption font-semibold"
            >
              {label}
              <button
                type="button"
                onClick={() => onRemove(film.id)}
                aria-label={SEED_GRID.remove(label)}
                className="grid min-h-touch min-w-touch place-items-center"
              >
                <Icon name="close" className="size-4" />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** A tile: the cover, a ring and a check once picked, dim when the picks
 * are full; the title under it, and "novo pra vocês" when no Presente has
 * seen it ("novo pra você" when she is alone, #966). */
function Tile({
  tile,
  picked,
  dim,
  solo,
  onToggle,
}: {
  tile: GridTile
  picked: boolean
  dim: boolean
  solo: boolean
  onToggle: (tile: GridTile) => void
}) {
  const label = tileLabel(tile)
  return (
    <CarouselItem className="w-[30%] max-w-32 min-w-24">
      <div className="flex flex-col gap-xs">
        <button
          type="button"
          aria-pressed={picked}
          aria-disabled={dim || undefined}
          onClick={() => !dim && onToggle(tile)}
          className={`relative flex flex-col gap-xs rounded-md text-left ${picked ? 'ring-4 ring-ink ring-offset-2 ring-offset-surface' : ''} ${dim ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
        >
          <SessionCover
            poster={tile.poster}
            title={tile.title}
            sizes="128px"
            className="w-full"
          />
          {picked && (
            <span
              aria-hidden
              className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-ink text-surface"
            >
              <Icon name="check" className="size-4" />
            </span>
          )}
          <span className="text-caption leading-tight font-semibold [overflow-wrap:anywhere]">
            {label}
          </span>
        </button>
        {tile.newToThem && (
          <span className="text-control-s text-fg-2">
            {SEED_GRID.newTo(solo)}
          </span>
        )}
      </div>
    </CarouselItem>
  )
}

/** The grid's state as the Dono reads it, before the tiles: why there is
 * none yet, or the row of covers while they come (#1237), with the
 * waiting words only for the screen reader. */
function Waiting({
  state,
  kind,
}: {
  state: 'noAttendees' | 'loading'
  kind: Kind
}) {
  const shows = kind === 'show'
  if (state === 'noAttendees')
    return (
      <p className="text-caption text-fg-2">
        {shows ? SEED_GRID.showNoAttendees : SEED_GRID.noAttendees}
      </p>
    )
  return (
    <div
      aria-busy="true"
      className="-mx-1 flex gap-md overflow-hidden px-1 py-1.5"
    >
      <p role="status" className="sr-only">
        {shows ? SEED_GRID.showLoading : SEED_GRID.loading}
      </p>
      {Array.from({ length: 4 }, (_, i) => (
        <FinderCardSkeleton
          key={i}
          className="flex w-[30%] max-w-32 min-w-24 shrink-0 flex-col"
        />
      ))}
    </div>
  )
}

/** The tiles, a row that scrolls sideways, three covers and a piece of
 * the next (#1158): in the sheet, a grid of 24 was eight rows between the
 * search and the Restrições. The room around the covers keeps a pick's
 * ring from being cut; a mouse drags the row or pages it with the arrows
 * (#1337). */
function Tiles({
  tiles,
  chosen,
  full,
  solo,
  onToggle,
  heading,
}: {
  tiles: readonly GridTile[]
  chosen: readonly ChosenFilm[]
  full: boolean
  solo: boolean
  onToggle: (tile: GridTile) => void
  heading: string
}) {
  const picked = new Set(chosen.map((film) => film.id))
  return (
    <CarouselContent aria-labelledby={heading} variant="seeds">
      {tiles.map((tile) => (
        <Tile
          key={tile.id}
          tile={tile}
          picked={picked.has(tile.id)}
          dim={full && !picked.has(tile.id)}
          solo={solo}
          onToggle={onToggle}
        />
      ))}
    </CarouselContent>
  )
}

/** The grid's head: the title and its lead, the arrows once the tiles
 * are there. */
function Head({
  heading,
  kind,
  ready,
}: {
  heading: string
  kind: Kind
  ready: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-md">
      <div className="flex flex-col gap-xs">
        <h3 id={heading} className="text-control-s">
          {kind === 'show' ? SEED_GRID.showTitle : SEED_GRID.title}
        </h3>
        <p className="text-caption text-fg-2">{SEED_GRID.lead}</p>
      </div>
      {ready && (
        <div className="flex shrink-0 gap-1">
          <CarouselPrevious />
          <CarouselNext />
        </div>
      )}
    </div>
  )
}

export function SeedGrid({
  state,
  tiles,
  chosen,
  maxPicks,
  onToggle,
  onRemove,
  kind,
  solo = false,
  filters,
  setFilters,
  lists,
}: Omit<ReturnType<typeof useSeedGrid>, 'solo'> & {
  chosen: readonly ChosenFilm[]
  solo?: boolean
  /** The form's list options: with them, the filter row (#1582); null
   * keeps the row with Já vi alone. */
  lists?: ListOptions | null
}) {
  const heading = useId()
  // The picks show here alone (#1646), a refused grid's too.
  const picks = <Picks chosen={chosen} onRemove={onRemove} />
  if (state === 'refused') return picks
  const full = chosen.length >= maxPicks
  const asked = state !== 'noAttendees'
  return (
    <section aria-labelledby={heading}>
      <Carousel>
        <div className="flex flex-col gap-md">
          <Head heading={heading} kind={kind} ready={state === 'ready'} />
          {picks}
          {full && (
            <p className="text-caption font-semibold">
              {SEED_GRID.full(maxPicks)}
            </p>
          )}
          {lists !== undefined && asked && (
            <SeedFilters
              lists={lists}
              filters={filters}
              onChange={setFilters}
            />
          )}
          {asked && (
            <SeenHint
              filters={filters}
              empty={state === 'ready' && tiles.length === 0}
            />
          )}
          {state !== 'ready' ? (
            <Waiting state={state} kind={kind} />
          ) : tiles.length > 0 ? (
            <Tiles
              tiles={tiles}
              chosen={chosen}
              full={full}
              solo={solo}
              onToggle={onToggle}
              heading={heading}
            />
          ) : null}
        </div>
      </Carousel>
    </section>
  )
}

/** The chips' state, as the Painel keeps it. */
function useTagChips(initial: () => TagChip[]) {
  const [chips, setChips] = useState(initial)
  return {
    chips,
    add: (tag: Pick<TagMatch, 'name' | 'label'>) =>
      setChips((now) =>
        now.some((chip) => chip.name === tag.name)
          ? now
          : [...now, { name: tag.name, label: labelOf(tag) }],
      ),
    remove: (name: string) =>
      setChips((now) => now.filter((chip) => chip.name !== name)),
  }
}

type TagChips = ReturnType<typeof useTagChips>

// The tag picker (#588, map #455): "Subgênero ou tag" in the Painel. The field autocompletes from the engine's
// `searchTags` as the Dono types, each result with its pt-BR label and the English name under it; a result or one of
// the popular tags under the field (`popularTags`) becomes a chip, which pulls the order and posts `tags`. Keeping
// only a tag's films, or turning a tag away, is the filter sheet's (#989). Before the JavaScript the popular tags are
// checkboxes that post `tags`, and the sentence reads any other.

const DEBOUNCE_MS = 300

const MIN_LENGTH = 2

/** The answer to what the field holds, searched once the Dono stops
 * typing; null with nothing to search, and "curta" under 2 letters. */
function useTagSearch(
  query: string,
  search: (text: string) => Promise<TagAnswer>,
) {
  const text = query.trim()
  const short = text.length < MIN_LENGTH
  const [found, setFound] = useState<TagAnswer | null>(null)
  const [searching, setSearching] = useState(false)
  const latest = useRef(0)
  useEffect(() => {
    const run = ++latest.current
    if (short) return
    const land = (answer: TagAnswer) => {
      if (run !== latest.current) return
      setFound(answer)
      setSearching(false)
    }
    const timer = setTimeout(() => {
      setSearching(true)
      search(text).then(land, () =>
        land({ query: text, refused: 'indisponivel' }),
      )
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, short, search])
  if (text === '') return { answer: null, searching: false }
  if (short)
    return {
      answer: { query: text, refused: 'curta' } as TagAnswer,
      searching: false,
    }
  return { answer: found, searching }
}

/** A chosen tag: its label and Tirar; posts `tags`. The chosen look of
 * `ds/chosen.ts`, always on (#1283). */
function Chosen({ chip, chips }: { chip: TagChip; chips: TagChips }) {
  return (
    <li
      ref={controlValues({ tags: chip.name })}
      className="inline-flex max-w-full items-center gap-sm rounded-pill border-(length:--border-width-stroke) border-brand bg-brand-tint py-xs pl-lg font-bold text-fg"
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{chip.label}</span>
      <button
        type="button"
        aria-label={TAG_PICKER.remove(chip.label)}
        onClick={() => chips.remove(chip.name)}
        className="grid min-h-touch min-w-touch shrink-0 place-items-center"
      >
        <Icon name="close" className="size-4" />
      </button>
    </li>
  )
}

/** A result to pick: the pt-BR label, the English name under it. */
function Result({ tag, onPick }: { tag: TagMatch; onPick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-label={TAG_PICKER.add(labelOf(tag))}
        className="flex min-h-touch w-full flex-col items-start rounded-nav-row px-lg py-sm text-left hover:bg-surface-2"
      >
        <span className="font-semibold">{labelOf(tag)}</span>
        {tag.label !== null && (
          <span lang="en" className="text-meta text-ink-2">
            {tag.name}
          </span>
        )}
      </button>
    </li>
  )
}

/** What the search says: the tags not chosen yet, or why none. */
function Results({
  answer,
  chosen,
  onPick,
}: {
  answer: TagAnswer
  chosen: ReadonlySet<string>
  onPick: (tag: TagMatch) => void
}) {
  if ('refused' in answer)
    return (
      <p role="status" className="text-meta text-ink-2">
        {answer.refused === 'curta' ? TAG_PICKER.short : TAG_PICKER.failed}
      </p>
    )
  const tags = answer.found.filter((tag) => !chosen.has(tag.name))
  if (tags.length === 0)
    return (
      <p role="status" className="text-meta text-ink-2">
        {TAG_PICKER.none}
      </p>
    )
  return (
    <ul className="flex flex-col rounded-card border border-rule bg-surface">
      {tags.map((tag) => (
        <Result key={tag.name} tag={tag} onPick={() => onPick(tag)} />
      ))}
    </ul>
  )
}

/** The popular tags not chosen yet, each a button that adds it. */
function Popular({
  popular,
  chosen,
  onPick,
}: {
  popular: readonly PopularTag[]
  chosen: ReadonlySet<string>
  onPick: (tag: PopularTag) => void
}) {
  const left = popular.filter((tag) => !chosen.has(tag.name))
  if (left.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <span className="font-display text-label text-ink-2 uppercase">
        {TAG_PICKER.popular}
      </span>
      {left.map((tag) => (
        <button
          key={tag.name}
          type="button"
          onClick={() => onPick(tag)}
          aria-label={TAG_PICKER.add(labelOf(tag))}
          className="inline-flex min-h-touch items-center gap-xs rounded-pill border border-rule px-lg text-meta font-semibold"
        >
          <Icon name="plus" className="size-3.5 shrink-0" />
          {labelOf(tag)}
        </button>
      ))}
    </div>
  )
}

/** Before the JavaScript: the popular tags as checkboxes. */
function PlainPopular({
  popular,
  chosen,
}: {
  popular: readonly PopularTag[]
  chosen: ReadonlySet<string>
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      {popular.map((tag) => (
        <Option
          key={tag.name}
          name="tags"
          value={tag.name}
          defaultChecked={chosen.has(tag.name)}
        >
          {labelOf(tag)}
        </Option>
      ))}
    </div>
  )
}

type TagPickerProps = {
  /** The tags of the most Candidatos (`popularTags`). */
  popular: readonly PopularTag[]
  /** The chips' state (`useTagChips`). */
  chips: TagChips
  /** The tag vocabulary's search (`searchTags`). */
  search: (text: string) => Promise<TagAnswer>
  /** The JavaScript runs: the field searches and the chips show. */
  live: boolean
  /** The line under the field, when not the plain one: Pedir filme's
   * Tags step says where the "só" and the "sem" of a tag are. */
  hint?: string
}

export function TagPicker({
  popular,
  chips,
  search,
  live,
  hint: said = TAG_PICKER.hint,
}: TagPickerProps) {
  const field = useId()
  const hint = useId()
  const [query, setQuery] = useState('')
  const { answer, searching } = useTagSearch(live ? query : '', search)
  const chosen = new Set(chips.chips.map((chip) => chip.name))
  const pick = (tag: Pick<TagMatch, 'name' | 'label'>) => {
    chips.add(tag)
    setQuery('')
  }
  if (!live)
    return (
      <div
        role="group"
        aria-label={TAG_PICKER.label}
        className="flex flex-col gap-sm"
      >
        <span className="font-display text-field-label">
          {TAG_PICKER.label}
        </span>
        <PlainPopular popular={popular} chosen={chosen} />
      </div>
    )
  return (
    <div className="flex flex-col gap-sm">
      <label htmlFor={field} className="font-display text-field-label">
        {TAG_PICKER.label}
      </label>
      {chips.chips.length > 0 && (
        <ul aria-label={TAG_PICKER.label} className="flex flex-wrap gap-sm">
          {chips.chips.map((chip) => (
            <Chosen key={chip.name} chip={chip} chips={chips} />
          ))}
        </ul>
      )}
      <input
        id={field}
        type="search"
        value={query}
        placeholder={TAG_PICKER.placeholder}
        aria-describedby={hint}
        aria-busy={searching}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
        autoComplete="off"
        enterKeyHint="search"
        className={`${FIELD} w-full`}
      />
      <p id={hint} className="text-meta text-ink-2">
        {searching ? TAG_PICKER.searching : said}
      </p>
      {answer && <Results answer={answer} chosen={chosen} onPick={pick} />}
      <Popular popular={popular} chosen={chosen} onPick={pick} />
    </div>
  )
}

/** The step of each slider, by its name in code. */
type PanelSteps = Readonly<Record<string, number>>

type SliderRowProps = {
  slider: PanelSlider
  step: number
  onStep: (slider: string, step: number) => void
  form?: boolean
}

/** One slider: its name, the step it is at, the range, the words of its
 * two ends and a mark under its default step. Words only (#933): the
 * engine's numbers say nothing to the Dono. `form` false leaves its fields
 * unnamed: the Cartaz (#495) sends the panel in its text, not as fields. */
export function SliderRow({
  slider,
  step,
  onStep,
  form = true,
}: SliderRowProps) {
  const label = useId()
  const at = slider.steps[step - 1]
  const atDefault = step === slider.defaultStep
  return (
    <div
      role="group"
      ref={
        form
          ? controlValues({
              [panelDefaultField(slider.name)]: slider.defaultStep,
            })
          : undefined
      }
      aria-labelledby={label}
      className="flex flex-col gap-xs pb-lg"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-md">
        <span id={label} className="font-display text-field-label">
          {slider.label}
        </span>
        <span aria-hidden className="text-meta font-semibold">
          {at && capitalized(at.label)}
          {atDefault && (
            <span className="font-normal text-ink-2">
              {' · '}
              {DJ_PANEL.defaultStep}
            </span>
          )}
        </span>
      </div>
      <input
        type="range"
        name={form ? panelField(slider.name) : undefined}
        min={1}
        max={slider.steps.length}
        step={1}
        value={step}
        onChange={(e) => onStep(slider.name, Number(e.target.value))}
        aria-label={spokenName(slider.label)}
        aria-valuetext={
          at &&
          (atDefault
            ? `${capitalized(at.label)}, ${DJ_PANEL.defaultStep}`
            : capitalized(at.label))
        }
        className="panel-range min-h-touch w-full cursor-pointer"
        style={fillOf(slider, step)}
      />
      <Scale slider={slider} />
    </div>
  )
}

/** Where a step sits under the range, as a share of its width. */
const placeOf = (slider: PanelSlider, step: number) =>
  slider.steps.length > 1 ? (step - 1) / (slider.steps.length - 1) : 0.5

/** The slider's name as a screen reader says it (#971): its régua with
 * the two ends joined by "ou", never the arrow read aloud. */
const spokenName = (label: string) => label.replace(/\s*↔\s*/u, ' ou ')

/** The ink of the track (#971): from the default's step to the chosen
 * one, whichever side, so a two-sided scale never reads as progress; none
 * at the default. */
const fillOf = (slider: PanelSlider, step: number) => {
  const from = placeOf(slider, slider.defaultStep)
  const to = placeOf(slider, step)
  return {
    '--fill-from': String(Math.min(from, to)),
    '--fill-to': String(Math.max(from, to)),
  } as CSSProperties
}

/** Under the range: a tick where the default's step sits, the same on
 * every slider, then the words of the two ends, whole (never broken mid
 * word, #933). The word "padrão" was written under all seven sliders; the
 * tick and the track's ink, which starts at the default (#971), say it in
 * less room (#1035), and the screen reader hears "padrão" in the slider's
 * value. The range is a touch target taller than its track: the scale
 * climbs into the space under the thumb, and the row ends with room before
 * the next slider's title, so the end words read as this slider's (#1097). */
function Scale({ slider }: { slider: PanelSlider }) {
  const first = slider.steps[0]
  const last = slider.steps.at(-1)
  const place = placeOf(slider, slider.defaultStep)
  return (
    <div
      aria-hidden
      className="pointer-events-none -mt-4 flex flex-col gap-1 text-caption leading-tight"
    >
      <div className="relative h-1.5">
        <span
          className="absolute top-0 h-1.5 w-0.5 rounded-full bg-line-strong"
          style={{
            left: `${place * 100}%`,
            translate: `${-place * 100}% 0`,
          }}
        />
      </div>
      <div className="flex justify-between gap-3 text-fg-2">
        <span className="max-w-[45%] hyphens-auto">{first?.label}</span>
        <span className="max-w-[45%] text-right hyphens-auto">
          {last?.label}
        </span>
      </div>
    </div>
  )
}

// The Painel (#493, map #455), as the DJ of Wave: one slider per entry of the engine's `panelSliders()`, snapped to
// its 5 steps, in words only with the default marked (#933), then the tag picker (#588) and the Grade de sementes.
// The Climas sit on the page, outside it (#933); a Clima that is a step of a slider (conhecido, desconhecido: the
// label of a step is the Clima's name) is no chip at all, only that step. The sliders are native ranges, so a plain
// form posts them (`painel-<slider>`, next to its default) and the arrows move one step. On a phone, once the
// JavaScript runs, the panel is a sheet "Ajustar o Painel" opens, its scroll kept inside and Pronto at its foot;
// elsewhere it stays in the page.

/** Each slider's step to start with: the one asked, or the one a Clima
 * asked names, or its default. */
function startingSteps(
  sliders: readonly PanelSlider[],
  panel: PanelSteps | undefined,
  moods: readonly string[] | undefined,
): PanelSteps {
  const steps: Record<string, number> = {}
  for (const slider of sliders) steps[slider.name] = slider.defaultStep
  for (const mood of moods ?? []) {
    const at = stepOfMood(sliders, mood)
    if (at) steps[at.slider] = at.step
  }
  return { ...steps, ...panel }
}

/** The panel's state: each slider's step, the tag chips (those `tags`
 * gives to start with), and whether the sheet is open. */
export function usePanel(
  sliders: readonly PanelSlider[],
  panel: PanelSteps | undefined,
  moods: readonly string[] | undefined,
  tags: () => TagChip[] = () => [],
) {
  const [steps, setSteps] = useState(() => startingSteps(sliders, panel, moods))
  const chips = useTagChips(tags)
  const [open, setOpen] = useState(false)
  const setStep = useCallback(
    (slider: string, step: number) =>
      setSteps((now) => ({ ...now, [slider]: step })),
    [],
  )
  return {
    steps,
    setStep,
    chips,
    open,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
  }
}

/** The sheet's classes on a phone, open and closed; none before the
 * JavaScript, when the panel stays in the page. */
const SHEET_OPEN =
  'max-[899px]:fixed max-[899px]:inset-x-0 max-[899px]:bottom-0 max-[899px]:z-40 max-[899px]:max-h-[85dvh] max-[899px]:overflow-y-auto max-[899px]:overscroll-contain max-[899px]:rounded-b-none max-[899px]:pt-0 max-[899px]:pb-0'
const SHEET_CLOSED = 'max-[899px]:hidden'

/** The head's classes in the phone's sheet: stuck to its top as the
 * réguas scroll under it (#1227), on the sheet's own surface. */
const HEAD_STUCK =
  'max-[899px]:sticky max-[899px]:top-0 max-[899px]:z-10 max-[899px]:-mx-xl max-[899px]:border-b max-[899px]:border-rule max-[899px]:bg-surface max-[899px]:px-xl max-[899px]:pt-xl max-[899px]:pb-md'

/** The panel's title; in the open sheet, stuck to its top. */
function PanelHead({
  heading,
  level,
  stuck,
}: {
  heading: string
  level: 2 | 3
  stuck: boolean
}) {
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <div className={`flex flex-col gap-xs ${stuck ? HEAD_STUCK : ''}`}>
      <Heading id={heading} className="font-display text-title">
        {DJ_PANEL.title}
      </Heading>
      <p className="text-meta text-ink-2">{DJ_PANEL.lead}</p>
    </div>
  )
}

/** Pronto at the sheet's foot, in reach of the thumb however far the
 * Dono scrolled (#933); only on a phone, once the JavaScript runs. */
function PanelFoot({ onClose }: { onClose: () => void }) {
  return (
    <div className="sticky bottom-0 -mx-xl border-t border-rule bg-surface px-xl pt-sm pb-tab-safe min-[900px]:hidden">
      <Button size="lg" onClick={onClose}>
        {DJ_PANEL.done}
      </Button>
    </div>
  )
}

/** "Ajustar o Painel", by the Clima chips (#933): a button, with what the
 * Painel holds off its defaults under it. A link to the panel before the
 * JavaScript; then it opens the panel (a sheet on a phone). */
export function PanelButton({
  panel,
  summary,
  onOpen,
}: {
  /** The panel's id. */
  panel: string
  /** The steps off the default, the tags and the films of the Parecido. */
  summary: readonly string[]
  onOpen?: () => void
}) {
  const text = summary.join(' · ')
  return (
    <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
      <AppLink
        href={`#${panel}`}
        onClick={
          onOpen &&
          ((e) => {
            e.preventDefault()
            onOpen()
          })
        }
        className={formButtonClass({ variant: 'commit', className: 'gap-sm' })}
      >
        <InlineIcon name="tools" className="size-4 shrink-0" />
        {DJ_PANEL.adjust}
      </AppLink>
      <span className="min-w-0 text-meta text-ink-2">
        {text === '' ? DJ_PANEL.allDefault : text}
      </span>
    </div>
  )
}

/** The dim behind the sheet on a phone; a tap on it closes the sheet. */
const Scrim = ({ onClose }: { onClose: () => void }) => (
  <div
    aria-hidden
    onClick={onClose}
    className="fixed inset-0 z-30 bg-case/55 min-[900px]:hidden"
  />
)

type DjPanelProps = {
  /** For the summary line's link (`#id`). */
  id: string
  sliders: readonly PanelSlider[]
  /** The tag picker's popular tags and search (#588); none, no picker
   * (a Casa's Padrões, which keep no tag, #1040). */
  tags?: {
    popular: readonly PopularTag[]
    search: (text: string) => Promise<TagAnswer>
  }
  /** The panel's state (`usePanel`). */
  panel: ReturnType<typeof usePanel>
  /** The JavaScript runs: on a phone, the panel is a sheet. */
  live: boolean
  /** The Grade de sementes, last (#499). */
  seeds?: ReactNode
  /** The heading's level: 3 inside a section of its own (the Padrões). */
  level?: 2 | 3
}

export function DjPanel({
  id,
  sliders,
  tags,
  panel: { steps, setStep: onStep, chips, open, onClose },
  live,
  seeds,
  level = 2,
}: DjPanelProps) {
  const heading = useId()
  const sheet = useRef<HTMLElement>(null)
  useEffect(() => {
    if (open) sheet.current?.focus()
  }, [open])
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
  }
  return (
    <>
      {live && open && <Scrim onClose={onClose} />}
      <section
        id={id}
        ref={sheet}
        tabIndex={-1}
        aria-labelledby={heading}
        onKeyDown={live ? closeOnEscape : undefined}
        className={`flex scroll-mt-2xl flex-col gap-xl rounded-card border border-rule bg-surface p-xl outline-none ${live ? (open ? SHEET_OPEN : SHEET_CLOSED) : ''}`}
      >
        <PanelHead heading={heading} level={level} stuck={live && open} />
        {sliders.map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            onStep={onStep}
          />
        ))}
        {tags && (
          <TagPicker
            popular={tags.popular}
            chips={chips}
            search={tags.search}
            live={live}
          />
        )}
        {seeds}
        {live && <PanelFoot onClose={onClose} />}
      </section>
    </>
  )
}
