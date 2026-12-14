import {
  useEffect,
  useEffectEvent,
  useId,
  useReducer,
  useRef,
  useState,
} from 'react'
import type { SeedGridFilters } from '@filmes/engine'
import type { ListOptions } from '#/content/list-filter-params'
import type { SeedLoaders } from '#/content/seed-grid'
import type { GridTile } from '#/platform/seed-grid'
import { FilmCover } from './session-marks'
import { InlineIcon as Icon } from './ds/icons'
import type { ChosenFilm } from './film-lookup'
import { SEED_GRID } from './seed-grid.copy'
import { GALLERY } from './gallery.copy'
import { QuickMenu, type Choice } from './gallery-quick-filters'
import { listGroups } from './list-filter-groups'
import { TriToggle } from './tri-toggle'
import { PosterCardSkeleton } from './ds/poster-card'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'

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
          <FilmCover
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
        <PosterCardSkeleton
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
