import { seenRating } from '@filmes/finder/title-card'
import { heroAction, titleFacts } from '@filmes/finder/title-facts'
import {
  heroRow,
  trailerAutoplay,
  trailerEmbed,
  type HomeRow,
  type TrailerDevice,
} from '@filmes/finder/home'
import { cardInfo, cardLabel, type CardProgress } from '@filmes/finder/home'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Poster } from './poster'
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

export type HomeFilm = CardProgress & {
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
  /** The Casa she stopped in, which Remover names (#2030). */
  household?: string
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

/** A TMDB image, or the sunken ground when there is none or it does not
 * load (the fixture has none). The ground stays bare: the caption or the
 * heading beside it already names the title (#2101). */
function Still({
  src,
  kind,
  sizes,
  load,
}: {
  src?: string | null
  kind: 'poster' | 'backdrop'
  sizes: string
  load: ImageLoad
}) {
  const [failed, fail] = useState(false)
  if (!src || failed) return null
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

/** Assistir, or Continuar de … where she stopped; both play at once as
 * the Continuar assistindo card does (#2101, #2103); and Ver trailer where a
 * trailer waits to be asked for. */
function HeroActions({
  film,
  href,
  trailer,
  ask,
}: {
  film: HomeFilm
  href: string
  trailer: boolean
  ask: (asked: boolean) => void
}) {
  const action = heroAction(film)
  return (
    <div className="flex flex-wrap gap-3 pt-2">
      <a
        data-reload
        href={action.playsAtOnce ? href + '&continuar=sim' : href}
        data-home-row={-1}
        data-home-col={0}
        className={buttonClass({ variant: 'primary', className: FOCUS })}
      >
        <InlineIcon name="play" />
        {action.label}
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
  title,
  film,
  href,
  trailerDevice,
}: {
  title: string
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
  const line = titleFacts(film)
  return (
    <section
      aria-labelledby="finder-hero-title"
      className="relative flex flex-col md:min-h-[min(66svh,700px)] md:justify-center"
    >
      <HeroArt film={film} embed={playing} />
      <div className="relative flex flex-col gap-3 px-4 pt-5 pb-2 sm:px-8 md:w-[38%] md:min-w-80 md:py-12 lg:pl-12">
        <p className="text-overline text-brand-ink">{title}</p>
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
        <HeroActions
          film={film}
          href={href}
          trailer={!!embed && !playing}
          ask={ask}
        />
      </div>
    </section>
  )
}

/** The Finder's one title card (#1973): the poster with her Já vi (#2151),
 * a thin bar along its bottom edge for what she saw and the episode tag of
 * a series, then the title and the year with the previsto and the IMDb
 * rating. The link around it carries the
 * words (`cardLabel`). A page whose heading already names the title
 * draws it without the caption. */
export function FinderCard({
  film,
  priority = false,
  caption = true,
  heading,
  sizes,
  open,
}: {
  film: HomeFilm
  priority?: boolean
  caption?: boolean
  heading?: 'h2' | 'h3'
  sizes?: string
  open?: boolean
}) {
  const facts = cardInfo(film)
  const { percent } = facts
  return (
    <div className="@container title-card flex min-w-0 flex-col gap-1.5">
      <div aria-hidden="true" className="relative">
        <Poster
          src={film.poster}
          title={film.title}
          sizes={
            sizes ??
            '(min-width: 1024px) 160px, (min-width: 640px) 144px, 112px'
          }
          priority={priority}
          fraction={percent > 0 ? percent / 100 : undefined}
          className={cx(
            'transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]',
            open && 'outline-2 outline-offset-2 outline-brand-ink',
          )}
        />
        <span className="absolute bottom-1.5 left-1.5 flex flex-col items-start gap-1">
          {film.episode && (
            <span className="rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums">
              {film.episode.code}
            </span>
          )}
          {film.seen != null && (
            <span className="inline-flex items-center gap-1 rounded-xs border border-line bg-raised px-1.5 py-0.5 font-ui text-overline whitespace-nowrap text-fg tabular-nums">
              <Icon name="check" size={12} />
              {seenRating(film.seen)}
            </span>
          )}
        </span>
      </div>
      {caption && (
        <CardCaption title={film.title} heading={heading} facts={facts} />
      )}
    </div>
  )
}

function CardCaption({
  title,
  heading,
  facts,
}: {
  title: string
  heading?: 'h2' | 'h3'
  facts: ReturnType<typeof cardInfo>
}) {
  const Title = heading ?? 'span'
  const { when, prediction, confidence, imdb } = facts
  return (
    <>
      <Title
        aria-hidden={Title === 'span'}
        className="text-title-s font-semibold leading-tight text-fg wrap-anywhere"
      >
        {title}
      </Title>
      <span
        aria-hidden="true"
        data-card-fact
        className="flex flex-wrap gap-x-1.5 text-caption leading-snug text-fg-2 tabular-nums wrap-anywhere"
      >
        {when && <span className="hidden @min-[6.9rem]:inline">{when}</span>}
        {prediction && (
          <span className="font-semibold text-mark-ink">
            {prediction}
            <span className="hidden @min-[5.8rem]:inline"> · {confidence}</span>
          </span>
        )}
        {imdb && (
          <span
            className={prediction ? 'hidden @min-[4.9rem]:inline' : undefined}
          >
            {imdb}
          </span>
        )}
      </span>
    </>
  )
}

/** The ⋯ of a Continuar assistindo card, on a 44px target: the title's
 * page, where Remover lives. */
function MoreButton({ href, title }: { href: string; title: string }) {
  return (
    <a
      data-reload
      className={cx(
        'absolute top-0 right-0 grid place-items-center rounded-round text-fg no-underline',
        FOCUS,
      )}
      href={href}
      style={{ width: 44, height: 44 }}
      aria-label={'Detalhes e remover: ' + title}
    >
      <span className="grid size-8 max-h-full max-w-full place-items-center rounded-round bg-canvas hover:bg-sunken">
        <Icon name="more" size={20} />
      </span>
    </a>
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
          <li
            key={film.id}
            className="relative shrink-0 snap-start"
            style={{ width: 'clamp(112px, 22.5vw, 160px)' }}
          >
            <a
              data-reload
              href={
                href(film.id) +
                (row.key === 'continuar' ? '&continuar=sim' : '')
              }
              data-home-row={index}
              data-home-col={column}
              aria-label={
                cardLabel(film) +
                (row.key === 'continuar' ? ', continuar assistindo' : '')
              }
              className={cx(
                'block rounded-md no-underline motion-safe:transition-transform motion-safe:focus-visible:scale-105',
                FOCUS,
              )}
            >
              <FinderCard film={film} priority={index < 2 && column < 6} />
            </a>
            {row.key === 'continuar' && (
              <MoreButton href={href(film.id)} title={film.title} />
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

type BarViewer = {
  name: string
  avatar?: { initial: string; color?: number; id?: string }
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
            ...(viewer.avatar?.id && { id: viewer.avatar.id }),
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

/** The viewers' avatars open profile switching and settings. */
export function FinderBarActions({
  viewers,
  children,
}: {
  viewers: readonly BarViewer[]
  children: ReactNode
}) {
  const menu = useMenuClose()
  return (
    <details ref={menu} className="relative">
      <summary
        aria-label="Menu do perfil"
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
  const lead = heroRow(rows)
  const hero = lead?.films[0]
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
      {lead && hero ? (
        <FinderHero
          title={lead.title}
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
