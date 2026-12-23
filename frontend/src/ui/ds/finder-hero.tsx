import { heroAction, HERO_LIST, titleFacts } from '@filmes/finder/title-facts'
import { trailerStart, type TrailerDevice } from '@filmes/finder/home'
import {
  lazy,
  Suspense,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react'
import { Button, AppLink } from './button'
import { buttonClass, HERO_FOCUS } from './button-class'
import { cx } from './cx'
import type { HomeFilm } from './finder-home'
import { Icon, PlayIcon } from './icons'
import { MARK_MIDDLE, MARK_STEM, MARK_TOP } from './logo'
import { ShadcnSkeleton } from '../shadcn/skeleton'
import { TmdbImage } from './tmdb-image'

const HeroTrailer = lazy(async () => ({
  default: (await import('./hero-trailer')).HeroTrailer,
}))

// The recommendation a home opens with: the first of Para você, large, with Assistir (#1953). On a phone, a tall poster
// with the words and the buttons inside it, over its darkened base; from 600px, the backdrop from edge to edge with the
// words over its darkened left (#2943, map #2937, D4 and D5), where a trailer may play (#2971, D6). `page` is the Casa's, with the trailer and the Casa's wide
// margin; `column` is Início's, its words on the page's column. A file of its own so Início's chunk leaves the Casa's
// home out.

/** Where the words stand from side to side, on a wide screen. */
const FRAMES = {
  page: 'min-[600px]:px-gutter min-[900px]:px-gutter-wide',
  column: 'min-[600px]:mx-auto min-[600px]:max-w-page min-[900px]:max-w-wide',
} as const

type Frame = keyof typeof FRAMES

/** The hero's box, the skeleton's too: 2:3 inside the page's margin and
 * never past the tab bar, then a band as wide as the window. The dark room
 * in both themes: its words stand on darkened art. A poster that opens the
 * page keeps the margin over it too. */
const BOX =
  'max-[599px]:first:mt-gutter max-[599px]:[h1+&]:mt-gutter relative isolate mx-gutter flex aspect-[2/3] max-h-[max(26rem,calc(100svh-7rem))] flex-col justify-end overflow-clip rounded-md border border-line bg-sunken text-fg min-[600px]:mx-0 min-[600px]:aspect-auto min-[600px]:max-h-none min-[600px]:min-h-[clamp(30rem,66svh,44rem)] min-[600px]:justify-center min-[600px]:rounded-none min-[600px]:border-0'

/** The words' room: on a phone, the room itself, so they read over a white
 * poster however many lines they take, and the title printed on the poster
 * never shows through them. */
const WORDS =
  'flex flex-col bg-canvas px-gutter pb-gutter min-[600px]:w-full min-[600px]:bg-transparent min-[600px]:py-10'
const LINES =
  'flex flex-col gap-2 min-[600px]:w-[calc(50%-1rem)] min-[600px]:max-w-108'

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

/** Neither a phone upright nor one on its side: only there does a trailer
 * play, or its code load (D6). */
const ROOMY = '(min-width: 600px) and (min-height: 480px)'
const resized = (changed: () => void) => {
  const room = matchMedia(ROOMY)
  room.addEventListener('change', changed)
  return () => room.removeEventListener('change', changed)
}

/** How the film's trailer starts here; never on a phone, nor before the
 * device is read. */
function useTrailerStart(film: HomeFilm, fixed?: TrailerDevice) {
  const read = useSyncExternalStore(once, snapshot, () => null)
  const roomy = useSyncExternalStore(
    resized,
    () => matchMedia(ROOMY).matches,
    () => false,
  )
  const device = fixed ?? read
  return roomy && device ? trailerStart(film.trailer, device) : 'never'
}

/** Where the picture goes. With both, the poster fills the phone's and the
 * backdrop the wide one. A backdrop alone stays whole enough over the words
 * on a phone; a poster alone stands whole at the right of a wide one. */
const pictureClass = (film: HomeFilm, aside: boolean) =>
  aside
    ? 'hero-aside absolute inset-x-0 top-0 h-[62%] w-full object-cover min-[600px]:left-auto min-[600px]:h-full min-[600px]:w-[62%]'
    : cx(
        'absolute inset-x-0 top-0 w-full object-cover',
        film.poster ? 'h-full' : 'h-[62%]',
        film.backdrop
          ? 'min-[600px]:h-full min-[600px]:object-[50%_25%]'
          : 'min-[600px]:inset-x-auto min-[600px]:z-1 min-[600px]:top-8 min-[600px]:right-[9%] min-[600px]:aspect-[2/3] min-[600px]:h-[calc(100%-4rem)] min-[600px]:w-auto min-[600px]:rounded-md',
      )

/** No picture, or one that did not load: the Finder's F, large and faint,
 * where the picture would be. */
function NoPicture() {
  return (
    <svg
      viewBox="2.5 .5 13 15"
      className="absolute top-[7%] left-1/2 h-[46%] -translate-x-1/2 opacity-45 min-[600px]:top-[12%] min-[600px]:right-[12%] min-[600px]:left-auto min-[600px]:h-[76%] min-[600px]:translate-x-0"
    >
      <path className="fill-logo-front" d={MARK_STEM} />
      <path className="fill-logo-fold" d={MARK_TOP + MARK_MIDDLE} />
    </svg>
  )
}

/** The dark the words of a wide hero stand on, on the picture's left. */
const SHADE = (
  <div className="hero-shade absolute inset-0 hidden min-[600px]:block" />
)

/** On a phone, where the picture gives way to the words' room. */
export function HeroFade() {
  return (
    <div
      aria-hidden="true"
      className="h-24 shrink-0 bg-linear-to-t from-canvas to-transparent min-[600px]:hidden"
    />
  )
}

/** The film's picture under a hero's words, or the F with none; a
 * visitor's Início opens on it too (#2989). */
export function HeroArt({
  film,
  aside = false,
}: {
  film: HomeFilm
  /** A backdrop that, from 600px, stands beside the words and not under
   * them, so a narrower file fills it: a visitor's first screen has nothing
   * kept to paint before it. */
  aside?: boolean
}) {
  const [failed, fail] = useState(false)
  const src = film.poster ?? film.backdrop
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-1">
      {!src || failed ? (
        <NoPicture />
      ) : (
        <TmdbImage
          src={src}
          kind={film.poster ? 'poster' : 'backdrop'}
          sizes={
            aside
              ? // Under the real width, so a phone and a common laptop take the
                // 780px file: 25 kB that come with the first paint (#2989).
                '(min-width: 600px) 50vw, 60vw'
              : film.poster
                ? '(min-width: 600px) 40vw, 92vw'
                : '100vw'
          }
          // With no poster it is already the picture: alone, React asks for
          // it at the top of the page, before the styles (#2989).
          wide={film.poster && film.backdrop}
          alt=""
          load="priority"
          onError={() => fail(true)}
          // An image that failed before hydration never calls onError.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) fail(true)
          }}
          className={pictureClass(film, aside)}
        />
      )}
      {(!aside || !src || failed) && SHADE}
    </div>
  )
}

/** Puts the hero's title on her list or takes it off: the list it is on
 * now, why nothing changed, or nothing while it waits on this device. */
export type ListTitle = (
  film: HomeFilm,
  on: boolean,
) => Promise<{ watchlist: string | null } | { notice: string } | undefined>

/** Minha lista: pressed while the title is on a list of hers, it answers in
 * place. A newer card says its own. */
function ListToggle({ film, list }: { film: HomeFilm; list: ListTitle }) {
  const from = film.watchlist ?? null
  const [said, say] = useState<{ on: string | null; over: string | null }>()
  const [busy, start] = useTransition()
  const [notice, tell] = useState('')
  const now = said?.over === from ? said.on : from
  const toggle = () =>
    start(async () => {
      const answer = await list({ ...film, watchlist: now }, now === null)
      tell(answer && 'notice' in answer ? answer.notice : '')
      if (answer && 'watchlist' in answer)
        say({ on: answer.watchlist, over: from })
    })
  return (
    <>
      <Button
        type="button"
        aria-pressed={now !== null}
        aria-busy={busy}
        data-home-row={-1}
        onClick={busy ? undefined : toggle}
        variant="choice"
        size="hero"
        className="grow min-[600px]:min-h-control-lg min-[600px]:grow-0"
      >
        <Icon name={now === null ? 'plus' : 'check'} size={20} />
        {HERO_LIST}
      </Button>
      <p
        role="status"
        className="order-last w-full text-body-m text-fg empty:hidden"
      >
        {notice}
      </p>
    </>
  )
}

/** Assistir is the poster's width on a phone; the others share a line. */
const FIRST = cx(HERO_FOCUS, 'min-[600px]:w-auto min-[600px]:min-w-44')

/** Assistir, or Continuar de … where she stopped; both play at once as
 * the Continuar assistindo card does (#2101, #2103); and Ver trailer where a
 * trailer waits to be asked for. */
export function HeroActions({
  film,
  href,
  trailer,
  list,
  primary = true,
  reload = true,
}: {
  film: HomeFilm
  /** Where Assistir plays; a series she has not started, its page. */
  href: string
  /** The trailer that waits for her; none, no button. */
  trailer?: { on: boolean; turn: (on: boolean) => void }
  /** Minha lista; none, no button. */
  list?: ListTitle
  /** The screen's velvet; off where another button has it. */
  primary?: boolean
  /** Assistir loads the document again, as the Casa's pages need. */
  reload?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2.5 pt-2 min-[600px]:gap-3">
      <AppLink
        data-reload={reload || undefined}
        href={href}
        data-home-row={-1}
        className={buttonClass({
          variant: primary ? 'primary' : 'secondary',
          size: 'lg',
          className: FIRST,
        })}
      >
        <PlayIcon />
        {heroAction(film).label}
      </AppLink>
      {list && <ListToggle key={film.id} film={film} list={list} />}
      {trailer && (
        <Button
          type="button"
          data-home-row={-1}
          onClick={() => trailer.turn(!trailer.on)}
          variant="secondary"
          size="hero"
          className="grow min-[600px]:min-h-control-lg min-[600px]:grow-0"
        >
          {trailer.on ? 'Parar trailer' : 'Ver trailer'}
        </Button>
      )}
    </div>
  )
}

/** What the hero says of its film. "Para você" is the app's opinion, so it
 * takes the aisle light, never the velvet (The Two Lights Rule). */
function HeroWords({ title, film }: { title: string; film: HomeFilm }) {
  const line = titleFacts(film)
  return (
    <>
      <p className="text-overline text-mark-ink">{title}</p>
      <h2
        id="finder-hero-title"
        className={cx(
          'line-clamp-4 text-display text-balance text-fg font-stretch-condensed',
          // A long one stays at the phone's size, four lines at most.
          film.title.length <= 40 && 'min-[900px]:text-display-wide',
        )}
      >
        {film.title}
      </h2>
      {line && <p className="text-body-m text-fg">{line}</p>}
      {film.synopsis && (
        <p className="line-clamp-3 text-body-l text-fg max-[599px]:hidden">
          {film.synopsis}
        </p>
      )}
    </>
  )
}

type FinderHeroProps = {
  /** The row it leads: Para você, or the group's. */
  title: string
  film: HomeFilm
  href: string
  frame?: Frame
  list?: ListTitle
  primary?: boolean
  reload?: boolean
  /** For a story: the device as given, never the browser's. */
  trailerDevice?: TrailerDevice
}

/** The large recommendation: the film's picture with its words, Assistir and
 * Minha lista inside it. */
export function FinderHero({
  title,
  film,
  href,
  frame = 'page',
  list,
  primary,
  reload,
  trailerDevice,
}: FinderHeroProps) {
  const start = useTrailerStart(film, trailerDevice)
  const [asked, ask] = useState(false)
  return (
    <section
      aria-labelledby="finder-hero-title"
      data-theme="dark"
      className={BOX}
    >
      <HeroArt key={film.id} film={film} />
      <HeroFade />
      <div className={cx(WORDS, FRAMES[frame])}>
        <div className={LINES}>
          <HeroWords title={title} film={film} />
          <HeroActions
            film={film}
            href={href}
            list={list}
            primary={primary}
            reload={reload}
            trailer={start === 'asked' ? { on: asked, turn: ask } : undefined}
          />
        </div>
      </div>
      {(start === 'itself' || (start === 'asked' && asked)) && (
        <Suspense>
          <HeroTrailer
            key={film.id}
            film={film}
            asked={asked}
            stoppable={start === 'itself'}
            failed={() => ask(false)}
          >
            {SHADE}
          </HeroTrailer>
        </Suspense>
      )}
    </section>
  )
}

/** Início's hero while its film is chosen: the same box, so the page under
 * it does not move. */
export function FinderHeroSkeleton() {
  return (
    <div
      aria-hidden="true"
      data-hero-skeleton=""
      data-theme="dark"
      className={BOX}
    >
      <ShadcnSkeleton className="absolute inset-0 -z-1" />
      <div className={cx(WORDS, 'pt-gutter', FRAMES.column)}>
        <div className={LINES}>
          <ShadcnSkeleton className="h-3 w-1/4" />
          <ShadcnSkeleton className="h-9 w-3/4 min-[900px]:h-12" />
          <ShadcnSkeleton className="h-5 w-1/2" />
          <ShadcnSkeleton className="h-19 w-full max-[599px]:hidden" />
          <ShadcnSkeleton
            shape="md"
            className="mt-2 h-control-lg w-full min-[600px]:w-44"
          />
          <ShadcnSkeleton
            shape="md"
            className="h-control w-full min-[600px]:hidden"
          />
        </div>
      </div>
    </div>
  )
}
