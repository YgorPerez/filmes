import {
  homeHero,
  trailerAutoplay,
  trailerEmbed,
  type HomeRow,
  type TrailerDevice,
} from '@filmes/finder/home'
import { clockText } from '@filmes/finder/live'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Avatar } from './avatar'
import { buttonClass } from './button-class'
import { cx } from './cx'
import { Icon, InlineIcon } from './icons'
import { TmdbImage, type ImageLoad } from './tmdb-image'

// The Finder's home (#1953): a hero with the first of Para você (muted
// trailer where there is one and the device can afford it), then the rows,
// each a track that scrolls sideways. The arrows walk the cards as the
// TV's D-pad does: left and right in a row, up and down between rows, and
// up from the first row to the hero's buttons.

export type HomeFilm = {
  id: string
  title: string
  year?: number | null
  poster?: string | null
  backdrop?: string | null
  synopsis?: string | null
  runtimeMinutes?: number | null
  imdbRating?: number | null
  kind?: 'film' | 'show'
  trailer?: string | null
  /** Continuar assistindo: where she stopped. */
  position?: number
  episode?: { code: string } | null
}

const FOCUS =
  'outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-fg'

/** The device, read after hydration: the server renders no trailer. */
function readDevice(): TrailerDevice {
  const nav = navigator as Navigator & {
    deviceMemory?: number
    connection?: { saveData?: boolean }
  }
  return {
    memory: nav.deviceMemory,
    saveData: nav.connection?.saveData === true,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  }
}
let device: TrailerDevice | null = null
const once = () => () => {}
const snapshot = () => (device ??= readDevice())

function useDevice(fixed?: TrailerDevice) {
  const read = useSyncExternalStore(once, snapshot, () => null)
  return fixed ?? read
}

function facts(film: HomeFilm) {
  return [
    film.kind === 'show' ? 'Série' : null,
    film.year,
    film.runtimeMinutes ? film.runtimeMinutes + ' min' : null,
    film.imdbRating ? 'IMDb ' + film.imdbRating.toLocaleString('pt-BR') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The keys that move focus across the home, as a D-pad does. */
function walk(home: HTMLElement, event: KeyboardEvent) {
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
  }
  const move = moves[event.key]
  const from = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-home-row]',
  )
  if (!move || !from) return
  const row = Number(from.dataset.homeRow) + move[0]
  const column = Number(from.dataset.homeCol) + move[1]
  const cells = [
    ...home.querySelectorAll<HTMLElement>(`[data-home-row="${row}"]`),
  ]
  const target = move[0]
    ? cells[Math.min(column, cells.length - 1)]
    : cells[column]
  if (!target) return
  event.preventDefault()
  target.focus()
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** A TMDB image, or the title on the sunken ground when there is none or it
 * does not load (the fixture has none). */
function Still({
  src,
  kind,
  title,
  sizes,
  load,
}: {
  src?: string | null
  kind: 'poster' | 'backdrop'
  title: string
  sizes: string
  load: ImageLoad
}) {
  const [failed, fail] = useState(false)
  if (!src || failed)
    return (
      <span className="flex size-full items-end p-3 text-title-s text-fg font-stretch-condensed">
        {title}
      </span>
    )
  return (
    <TmdbImage
      src={src}
      kind={kind}
      sizes={sizes}
      alt=""
      load={load}
      onError={() => fail(true)}
      // An image that failed before hydration never calls onError.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) fail(true)
      }}
      className="size-full object-cover"
    />
  )
}

function HeroArt({ film, embed }: { film: HomeFilm; embed: string | null }) {
  return (
    <div
      aria-hidden="true"
      className="relative aspect-video w-full overflow-hidden bg-sunken md:absolute md:inset-y-0 md:right-0 md:aspect-auto md:w-[62%] md:rounded-bl-card"
    >
      <Still
        src={film.backdrop ?? film.poster}
        kind={film.backdrop ? 'backdrop' : 'poster'}
        title={film.title}
        sizes="(min-width: 768px) 62vw, 100vw"
        load="priority"
      />
      {embed && (
        <iframe
          title={'Trailer de ' + film.title}
          src={embed}
          tabIndex={-1}
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          className="pointer-events-none absolute top-1/2 left-1/2 aspect-video h-full min-h-full w-auto min-w-full -translate-x-1/2 -translate-y-1/2 border-0"
        />
      )}
    </div>
  )
}

/** Assistir, and Ver trailer where a trailer waits to be asked for. */
function HeroActions({
  href,
  trailer,
  ask,
}: {
  href: string
  trailer: boolean
  ask: (asked: boolean) => void
}) {
  return (
    <div className="flex flex-wrap gap-3 pt-2">
      <a
        data-reload
        href={href}
        data-home-row={-1}
        data-home-col={0}
        className={buttonClass({ variant: 'primary', className: FOCUS })}
      >
        <InlineIcon name="play" />
        Assistir
      </a>
      {trailer && (
        <button
          type="button"
          data-home-row={-1}
          data-home-col={1}
          onClick={() => ask(true)}
          className={buttonClass({ variant: 'secondary', className: FOCUS })}
        >
          Ver trailer
        </button>
      )}
    </div>
  )
}

function FinderHero({
  film,
  href,
  trailerDevice,
}: {
  film: HomeFilm
  href: string
  /** For a story: the device as given, never the browser's. */
  trailerDevice?: TrailerDevice
}) {
  const device = useDevice(trailerDevice)
  const [asked, ask] = useState(false)
  const embed = trailerEmbed(film.trailer)
  const autoplay = device !== null && trailerAutoplay(film.trailer, device)
  const playing = embed && (asked || autoplay) ? embed : null
  const line = facts(film)
  return (
    <section
      aria-labelledby="finder-hero-title"
      className="relative flex flex-col md:min-h-[min(66svh,700px)] md:justify-center"
    >
      <HeroArt film={film} embed={playing} />
      <div className="relative flex flex-col gap-3 px-4 pt-5 pb-2 sm:px-8 md:w-[38%] md:min-w-80 md:py-12 lg:pl-12">
        <p className="text-overline text-brand-ink">Para você</p>
        <h2
          id="finder-hero-title"
          className="text-display text-fg font-stretch-condensed lg:text-display-wide"
        >
          {film.title}
        </h2>
        {line && <p className="text-body-m text-fg-2">{line}</p>}
        {film.synopsis && (
          <p className="line-clamp-3 max-w-[60ch] text-body-l text-fg">
            {film.synopsis}
          </p>
        )}
        <HeroActions href={href} trailer={!!embed && !playing} ask={ask} />
      </div>
    </section>
  )
}

/** How much of the film she saw, for the bar under a Continuar assistindo
 * still; none for an episode or a film without its runtime. */
function watchedPercent({ position, runtimeMinutes, episode }: HomeFilm) {
  if (!position || !runtimeMinutes || episode) return null
  const percent = Math.round((position / (runtimeMinutes * 60_000)) * 100)
  return Math.min(Math.max(percent, 2), 98)
}

/** Where she stopped: the episode and the time, for Continuar assistindo. */
function progressText({ position, episode }: HomeFilm) {
  if (position === undefined) return null
  const time = position > 0 ? clockText(position) : null
  return [episode?.code, time].filter(Boolean).join(' · ')
}

function WideStill({ film, priority }: { film: HomeFilm; priority: boolean }) {
  const watched = watchedPercent(film)
  return (
    <span className="relative block aspect-video overflow-hidden rounded-md bg-sunken">
      <Still
        src={film.backdrop ?? film.poster}
        kind={film.backdrop ? 'backdrop' : 'poster'}
        title={film.title}
        sizes="320px"
        load={priority ? 'eager' : 'lazy'}
      />
      {watched !== null && (
        <span className="absolute right-0 bottom-0 left-0 h-1 bg-line">
          <span
            className="block h-full bg-brand"
            style={{ width: watched + '%' }}
          />
        </span>
      )}
    </span>
  )
}

function Card({
  film,
  href,
  wide,
  row,
  column,
  priority,
}: {
  film: HomeFilm
  href: string
  wide?: boolean
  row: number
  column: number
  priority: boolean
}) {
  const progress = progressText(film)
  return (
    <li
      className={cx(
        'shrink-0 snap-start',
        wide ? 'w-64 sm:w-72 lg:w-80' : 'w-28 sm:w-36 lg:w-40',
      )}
    >
      <a
        data-reload
        href={href}
        data-home-row={row}
        data-home-col={column}
        aria-label={[film.title, film.year, progress]
          .filter(Boolean)
          .join(', ')}
        className={cx(
          'group flex flex-col gap-2 rounded-md text-fg no-underline motion-safe:transition-transform motion-safe:focus-visible:scale-105',
          FOCUS,
        )}
      >
        {wide ? (
          <WideStill film={film} priority={priority} />
        ) : (
          <span className="block aspect-[2/3] overflow-hidden rounded-md bg-sunken">
            <Still
              src={film.poster}
              kind="poster"
              title={film.title}
              sizes="(min-width: 1024px) 160px, (min-width: 640px) 144px, 112px"
              load={priority ? 'eager' : 'lazy'}
            />
          </span>
        )}
        <span aria-hidden="true" className="line-clamp-2 text-body-m">
          {film.title}
        </span>
        {progress && (
          <span aria-hidden="true" className="text-caption text-fg-2">
            {progress}
          </span>
        )}
      </a>
    </li>
  )
}

function FinderRow({
  row,
  index,
  href,
}: {
  row: HomeRow<HomeFilm>
  index: number
  href: (id: string) => string
}) {
  const id = 'finder-row-' + row.key
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="px-4 text-title-m text-fg sm:px-8 lg:px-12">
        {row.title}
      </h2>
      <ol className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 py-2 [scrollbar-width:none] sm:scroll-px-8 sm:px-8 lg:scroll-px-12 lg:px-12">
        {row.films.map((film, column) => (
          <Card
            key={film.id}
            film={film}
            href={href(film.id)}
            wide={row.wide}
            row={index}
            column={column}
            priority={index < 2 && column < 6}
          />
        ))}
      </ol>
    </section>
  )
}

type BarViewer = {
  name: string
  avatar?: { initial: string; color?: number }
}

/** Whether a click leaves the menu: outside it, or on a choice in it. */
function leaves(menu: HTMLElement, target: EventTarget | null) {
  if (!(target instanceof Element) || !menu.contains(target)) return true
  return target.closest('a') !== null
}

/** Closes the menu on Escape, a tap outside it or a choice inside it. */
function useMenuClose() {
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const click = (event: MouseEvent) => {
      const node = menu.current
      if (node?.open && leaves(node, event.target)) node.open = false
    }
    const key = (event: KeyboardEvent) => {
      const node = menu.current
      if (event.key !== 'Escape' || !node?.open) return
      node.open = false
      node.querySelector('summary')?.focus()
    }
    document.addEventListener('click', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('click', click)
      document.removeEventListener('keydown', key)
    }
  }, [])
  return menu
}

/** The avatars that open the menu; a person on the picker, before anyone
 * is chosen. */
function MenuFace({ viewers }: { viewers: readonly BarViewer[] }) {
  if (!viewers.length) return <Icon name="you" />
  return (
    <span className="flex -space-x-1.5">
      {viewers.slice(0, 3).map((viewer) => (
        <Avatar
          key={viewer.name}
          person={{
            name: viewer.name,
            initial: viewer.avatar?.initial ?? viewer.name.slice(0, 1),
            color: viewer.avatar?.color ?? 1,
          }}
        />
      ))}
    </span>
  )
}

/** A row of the avatar menu. */
export const FINDER_MENU_ITEM =
  'flex min-h-11 items-center rounded-md px-3 text-body-m text-fg no-underline hover:bg-sunken aria-[current=page]:text-brand-ink ' +
  FOCUS

/** The bar's actions: Explorar (search and filters) on the home, and the
 * viewers' avatars, which open the menu with what the caller puts in it:
 * Trocar perfis and the settings. */
export function FinderBarActions({
  explore,
  viewers,
  label,
  children,
}: {
  explore?: string
  viewers: readonly BarViewer[]
  /** The menu's name for a screen reader. */
  label: string
  children: ReactNode
}) {
  const menu = useMenuClose()
  return (
    <div className="flex items-center gap-1">
      {explore && (
        <a
          data-reload
          href={explore}
          aria-label="Explorar"
          className={cx(
            'inline-flex size-11 items-center justify-center rounded-round text-fg hover:bg-sunken',
            FOCUS,
          )}
        >
          <Icon name="search" />
        </a>
      )}
      <details ref={menu} className="relative">
        <summary
          aria-label={label}
          className={cx(
            'inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-round px-2 text-fg hover:bg-sunken [&::-webkit-details-marker]:hidden',
            FOCUS,
          )}
        >
          <MenuFace viewers={viewers} />
          <Icon name="chevronDown" size={16} className="text-fg-2" />
        </summary>
        <div className="absolute top-full right-0 z-20 mt-2 flex w-64 flex-col rounded-lg border border-line bg-raised p-2 text-fg">
          {children}
        </div>
      </details>
    </div>
  )
}

export function FinderHome({
  rows,
  href,
  heading,
  empty,
  trailerDevice,
}: {
  rows: readonly HomeRow<HomeFilm>[]
  href: (id: string) => string
  /** The page's name for a screen reader: whose home it is. */
  heading: ReactNode
  /** What an empty home says. */
  empty: ReactNode
  trailerDevice?: TrailerDevice
}) {
  const hero = homeHero(rows)
  const home = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = home.current
    if (!node) return
    // The arrows only move focus between the links inside, as a D-pad
    // does; each link is reachable by Tab too.
    const keys = (event: KeyboardEvent) => walk(node, event)
    node.addEventListener('keydown', keys)
    return () => node.removeEventListener('keydown', keys)
  }, [])
  return (
    <div ref={home} className="flex flex-col gap-6 pb-12">
      <h1 className="sr-only">{heading}</h1>
      {hero ? (
        <FinderHero
          film={hero}
          href={href(hero.id)}
          trailerDevice={trailerDevice}
        />
      ) : (
        <div className="px-4 pt-8 sm:px-8 lg:px-12">{empty}</div>
      )}
      <div className="flex flex-col gap-6">
        {rows.map((row, index) => (
          <FinderRow key={row.key} row={row} index={index} href={href} />
        ))}
      </div>
    </div>
  )
}
