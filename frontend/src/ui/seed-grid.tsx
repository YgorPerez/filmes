import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react'
import type { SeedLoaders } from '#/content/seed-grid'
import type { GridTile } from '#/platform/seed-grid'
import { FilmCover } from './session-marks'
import { KitIcon as Icon } from './kit/icon'
import type { ChosenFilm } from './film-lookup'
import { SEED_GRID } from './seed-grid.copy'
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
// changes. Above the grid, "Sua escolha" with a badge to let each pick go. A film the search took and
// the grid does not show comes first, with its title on the cover. It
// needs the JavaScript: before it, "Parecido com" is the field of ids.
// The grid asks the server only once its section comes near the screen
// (#888): it is the end of the Painel, which a phone keeps in a closed
// sheet, and the engine takes seconds to measure it.

/** How near the screen the section is when the grid asks for its tiles. */
const NEAR_SCREEN = '400px'

/** Whether the element `watch` is given has come near the screen once:
 * true from the start where the browser cannot tell. */
function useNearScreen() {
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === 'undefined',
  )
  const watch = useCallback((element: HTMLElement | null) => {
    if (element === null || typeof IntersectionObserver === 'undefined')
      return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        setNear(true)
      },
      { rootMargin: NEAR_SCREEN },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { near, watch }
}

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

/** The grid as the server answered it for the Presentes and kind `key`. */
type Answered = { key: string; grid: Loaded | 'refused' }

/** The grid for the Presentes `attendees`, the picks `chosen` first,
 * loaded again when the Presentes change (null while it loads); and the
 * tiles already opened, which start again with each grid. */
function useLoaded(
  attendees: readonly string[],
  chosen: readonly ChosenFilm[],
  loaders: SeedLoaders,
  kind: Kind,
  near: boolean,
) {
  const [answered, setAnswered] = useState<Answered | null>(null)
  const expanded = useRef(new Set<string>())
  const people = attendees.join(',')
  const key = people === '' ? '' : `${kind}:${people}`
  const picks = useEffectEvent(() => chosen.slice(0, 5).map((film) => film.id))
  useEffect(() => {
    if (key === '' || !near) return
    const stale = new AbortController()
    const show = (grid: Answered['grid']) => {
      if (stale.signal.aborted) return
      expanded.current = new Set()
      setAnswered({ key, grid })
    }
    const [asked = 'film', names = ''] = key.split(':')
    loaders
      .grid({
        attendees: names.split(','),
        picked: picks(),
        ...kindParam(asked as Kind),
      })
      .then((answer) => show('tiles' in answer ? answer : 'refused'))
      .catch(() => show('refused'))
    return () => stale.abort()
  }, [key, loaders, near])
  const loaded = answered?.key === key ? answered.grid : null
  const setTiles = (tiles: (now: readonly GridTile[]) => GridTile[]) =>
    setAnswered((now) =>
      now && typeof now.grid === 'object'
        ? { ...now, grid: { ...now.grid, tiles: tiles(now.grid.tiles) } }
        : now,
    )
  return { loaded, setTiles, key, expanded }
}

type SeedGridAsk = {
  attendees: readonly string[]
  chosen: readonly ChosenFilm[]
  take: (film: ChosenFilm) => void
  drop: (id: string) => void
  loaders: SeedLoaders
  /** Films (the default) or Séries de TV (#531). */
  kind?: Kind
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
}: SeedGridAsk) {
  const { near, watch } = useNearScreen()
  const { loaded, setTiles, key, expanded } = useLoaded(
    attendees,
    chosen,
    loaders,
    kind,
    near,
  )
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
    state: gridState(key, loaded),
    tiles: [...pickedTiles(chosen, tiles), ...tiles],
    maxPicks,
    kind,
    /** One Presente: her tiles say "novo pra você" (#966). */
    solo: attendees.length === 1,
    onToggle,
    onRemove: drop,
    watch,
  }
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
          <span className="text-control-s text-fg-2 uppercase">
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

export function SeedGrid({
  state,
  tiles,
  chosen,
  maxPicks,
  onToggle,
  onRemove,
  watch,
  kind,
  solo = false,
}: Omit<ReturnType<typeof useSeedGrid>, 'solo'> & {
  chosen: readonly ChosenFilm[]
  solo?: boolean
}) {
  const heading = useId()
  if (state === 'refused') return null
  const picked = new Set(chosen.map((film) => film.id))
  const full = chosen.length >= maxPicks
  return (
    <section ref={watch} aria-labelledby={heading}>
      <Carousel>
        <div className="flex flex-col gap-lg">
          <div className="flex items-start justify-between gap-md">
            <div className="flex flex-col gap-xs">
              <h3 id={heading} className="text-control-s">
                {kind === 'show' ? SEED_GRID.showTitle : SEED_GRID.title}
              </h3>
              <p className="text-caption text-fg-2">{SEED_GRID.lead}</p>
            </div>
            {state === 'ready' && (
              <div className="flex shrink-0 gap-1">
                <CarouselPrevious />
                <CarouselNext />
              </div>
            )}
          </div>
          <Picks chosen={chosen} onRemove={onRemove} />
          {full && (
            <p className="text-caption font-semibold">
              {SEED_GRID.full(maxPicks)}
            </p>
          )}
          {state === 'ready' ? (
            // A row that scrolls sideways, three covers and a piece of the
            // next (#1158): in the sheet, a grid of 24 was eight rows
            // between the search and the Restrições. The room around the
            // covers keeps a pick's ring from being cut; a mouse drags the
            // row or pages it with the arrows (#1337).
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
          ) : (
            <Waiting state={state} kind={kind} />
          )}
        </div>
      </Carousel>
    </section>
  )
}
