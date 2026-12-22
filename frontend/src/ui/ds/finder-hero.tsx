import { heroAction, titleFacts } from '@filmes/finder/title-facts'
import {
  trailerAutoplay,
  trailerEmbed,
  type TrailerDevice,
} from '@filmes/finder/home'
import { useState, useSyncExternalStore } from 'react'
import { AppLink } from './button'
import { buttonClass } from './button-class'
import { cx } from './cx'
import type { HomeFilm } from './finder-home'
import { PlayIcon } from './icons'
import { ShadcnSkeleton } from '../shadcn/skeleton'
import { TmdbImage, type ImageLoad } from './tmdb-image'

// The recommendation a home opens with: the first of Para você, large, with Assistir (#1953). `page` is the Casa's,
// from edge to edge, with the trailer; `column` is Início's (#2830), in the site's column, a file of its own so
// Início's chunk leaves the Casa's home out.

/** Each frame's classes: where the picture goes beside the words. */
const FRAMES = {
  page: {
    section: 'md:justify-center',
    still: 'md:min-h-[min(66svh,700px)]',
    art: 'md:absolute md:inset-y-0 md:right-0 md:aspect-auto md:w-[62%] md:rounded-bl-card',
    text: 'px-4 pt-5 pb-2 sm:px-8 md:w-[38%] md:min-w-80 md:py-12 lg:pl-12',
    title: 'lg:text-display-wide',
    sizes: '(min-width: 768px) 62vw, 100vw',
  },
  // From edge to edge on the phone, right under the bar when it is the
  // page's first piece, as in the app; from 900px the text starts where the
  // page's title does, and the picture is 16:9 beside it.
  column: {
    section:
      '-mx-4 first:-mt-6 min-[900px]:mx-0 min-[900px]:justify-center min-[900px]:first:mt-0',
    still: 'min-[900px]:min-h-90',
    art: 'min-[900px]:absolute min-[900px]:inset-y-0 min-[900px]:right-0 min-[900px]:aspect-auto min-[900px]:w-[62%] min-[900px]:rounded-md',
    text: 'px-4 pt-5 min-[900px]:pt-0 min-[900px]:w-[38%] min-[900px]:pr-6 min-[900px]:pl-0',
    title: 'min-[900px]:text-display-wide',
    sizes: '(min-width: 900px) 645px, 100vw',
  },
} as const

type Frame = keyof typeof FRAMES

export const HERO_FOCUS =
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

const ART = 'relative aspect-video w-full overflow-hidden bg-sunken'

function HeroArt({
  film,
  embed,
  frame,
}: {
  film: HomeFilm
  embed: string | null
  frame: Frame
}) {
  return (
    <div aria-hidden="true" className={cx(ART, FRAMES[frame].art)}>
      <Still
        src={film.backdrop ?? film.poster}
        kind={film.backdrop ? 'backdrop' : 'poster'}
        sizes={FRAMES[frame].sizes}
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
export function HeroActions({
  film,
  href,
  ask,
  primary = true,
  reload = true,
}: {
  film: HomeFilm
  /** Where Assistir plays; a series she has not started, its page. */
  href: string
  /** Starts the trailer; none, no button. */
  ask?: () => void
  /** The screen's velvet; off where another button has it. */
  primary?: boolean
  /** Assistir loads the document again, as the Casa's pages need. */
  reload?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-3 pt-2">
      <AppLink
        data-reload={reload || undefined}
        href={href}
        data-home-row={-1}
        className={buttonClass({
          variant: primary ? 'primary' : 'secondary',
          className: HERO_FOCUS,
        })}
      >
        <PlayIcon />
        {heroAction(film).label}
      </AppLink>
      {ask && (
        <button
          type="button"
          data-home-row={-1}
          onClick={ask}
          className={buttonClass({
            variant: 'secondary',
            className: HERO_FOCUS,
          })}
        >
          Ver trailer
        </button>
      )}
    </div>
  )
}

/** What the hero says of its film. "Para você" is the app's opinion, so it
 * takes the aisle light, never the velvet (The Two Lights Rule). */
function HeroWords({
  title,
  film,
  look,
}: {
  title: string
  film: HomeFilm
  /** The title's size on a wide screen. */
  look: string
}) {
  const line = titleFacts(film)
  return (
    <>
      <p className="text-overline text-mark-ink">{title}</p>
      <h2
        id="finder-hero-title"
        className={cx(
          'text-display text-balance text-fg font-stretch-condensed',
          look,
        )}
      >
        {film.title}
      </h2>
      {line && <p className="text-body-m text-fg-2">{line}</p>}
      {film.synopsis && (
        <p className="line-clamp-3 max-w-[60ch] text-body-l text-fg">
          {film.synopsis}
        </p>
      )}
    </>
  )
}

/** The large recommendation: the film's picture, its words and Assistir. */
export function FinderHero({
  title,
  film,
  href,
  frame = 'page',
  primary,
  reload,
  trailerDevice,
}: {
  /** The row it leads: Para você, or the group's. */
  title: string
  film: HomeFilm
  href: string
  frame?: Frame
  primary?: boolean
  reload?: boolean
  /** For a story: the device as given, never the browser's. */
  trailerDevice?: TrailerDevice
}) {
  const device = useDevice(trailerDevice)
  const [asked, ask] = useState(false)
  const embed = trailerEmbed(film.trailer)
  const autoplay = device !== null && trailerAutoplay(film.trailer, device)
  const playing = embed && (asked || autoplay) ? embed : null
  const look = FRAMES[frame]
  // Início never opens on an empty box; the Casa's keeps its ground (#2101).
  const art = frame === 'page' || !!(film.backdrop ?? film.poster)
  return (
    <section
      aria-labelledby="finder-hero-title"
      className={cx('relative flex flex-col', look.section, art && look.still)}
    >
      {art && <HeroArt film={film} embed={playing} frame={frame} />}
      <div
        className={cx(
          'relative flex flex-col gap-3',
          look.text,
          !art && 'min-[900px]:w-full',
        )}
      >
        <HeroWords title={title} film={film} look={look.title} />
        <HeroActions
          film={film}
          href={href}
          primary={primary}
          reload={reload}
          ask={embed && !playing ? () => ask(true) : undefined}
        />
      </div>
    </section>
  )
}

/** Início's hero while its film is chosen: the same box, so the page under
 * it does not move. */
export function FinderHeroSkeleton() {
  const { section, still, art, text } = FRAMES.column
  return (
    <div
      aria-hidden="true"
      data-hero-skeleton=""
      className={cx('relative flex flex-col', section, still)}
    >
      <div className={cx(ART, art)}>
        <ShadcnSkeleton className="size-full" />
      </div>
      <div className={cx('relative flex flex-col gap-3', text)}>
        <ShadcnSkeleton className="h-3 w-1/4" />
        <ShadcnSkeleton className="h-9 w-3/4 min-[900px]:h-12" />
        <ShadcnSkeleton className="h-5 w-1/2" />
        <ShadcnSkeleton className="h-19 w-full" />
        <ShadcnSkeleton shape="md" className="mt-2 h-11 w-32" />
      </div>
    </div>
  )
}
