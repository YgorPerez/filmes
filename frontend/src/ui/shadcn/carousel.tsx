import type { Api } from './embla'
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { IconButton } from '../ds/button'
import { cx } from '../ds/cx'
import { inSheet } from './utils'

// shadcn's Carousel (#1337), on Embla, as `button.tsx` is shadcn's Button:
// the same pieces (Carousel, CarouselContent, CarouselItem and the two
// arrows), redrawn for the room. A sideways row of cards that a mouse can
// move: Embla drags it, the arrows page it, the arrow keys and a sideways
// wheel move it, and a card that takes the focus comes whole into view.
// Embla runs only for a fine pointer (`wrapsWide`: and below 900px): a
// finger keeps the browser's own scroll and its snap, and so does the row
// before the JavaScript, so nothing waits for Embla to be read. The
// content bleeds past its column; the first card starts at the column's
// edge and the last ends there. Embla snaps a card to the viewport's edge,
// which is the bleed's, so each snap moves by the list's padding: every
// page starts at the column's edge, aligned with the row's title, and the
// next cards peek only on the right (#1479; before, a card past the first
// page started in the gutter, cut by the screen's edge).

const FINE_POINTER = '(pointer: fine)'
const NARROW_FINE_POINTER = '(pointer: fine) and (max-width: 899.98px)'

let engine: typeof import('./embla') | undefined
const loadEngine = async () => (engine = await import('./embla'))
const loadPlace = () => import('./row-place')

/** Embla, once `wanted` and loaded. In a state of its own and not in a
 * Suspense: React may hold what one reveals for 300 ms, and the row's first
 * page waited for it (#4428). Drag is an enhancement: when its chunk cannot
 * load (offline, not cached yet), the row goes back to the browser's own
 * scroll instead of failing the page. */
function useEngine(wanted: boolean, giveUp: (dragless: boolean) => void) {
  const [loaded, setLoaded] = useState(() => engine)
  useEffect(() => {
    if (wanted && !loaded)
      loadEngine()
        .then(setLoaded)
        // The browser already told why in its console.
        .catch(() => {
          giveUp(true)
        })
  }, [wanted, loaded, giveUp])
  return wanted && loaded
}

/** Where a row stood at an entry of the browser's history: its page under
 * Embla, else how far it had scrolled. A title opens another document, so the
 * tab's storage keeps it: Back finds the row there, and a new visit starts
 * over (#4428). */
export type Place = { key: string; start: number }

function placeOf(name: string): Place {
  const key = `row ${(history.state as { __TSR_key?: string } | null)?.__TSR_key} ${name}`
  let start = 0
  try {
    start = Number(sessionStorage.getItem(key))
  } catch {
    // The browser refuses storage: the row starts over.
  }
  return { key, start }
}

/** Whether the row can go back and forward. */
type Ends = { canPrev: boolean; canNext: boolean }

const NO_ENDS: Ends = { canPrev: false, canNext: false }

type CarouselState = {
  viewport: (node: HTMLElement | null) => void
  on: boolean
  api: Api | undefined
  showCard: typeof showCard
  /** Null until the row is measured. */
  ends: Ends | null
  prev: () => void
  next: () => void
}

const CarouselContext = createContext<CarouselState | null>(null)

export function useCarousel(): CarouselState {
  const state = useContext(CarouselContext)
  if (!state) throw new Error('a carousel piece outside a Carousel')
  return state
}

/** Whether the media query matches; null on the server, and false where the
 * browser cannot tell (a test's DOM without `matchMedia`). */
function useMedia(query: string): boolean | null {
  const known =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  return useSyncExternalStore(
    (change) => {
      if (!known) return () => {}
      const list = window.matchMedia(query)
      list.addEventListener('change', change)
      return () => list.removeEventListener('change', change)
    },
    () => known && window.matchMedia(query).matches,
    () => null,
  )
}

/** Where the row stands; null until it is measured. */
function useEnds(api: Api, on: boolean, viewport: HTMLElement | null) {
  const [ends, setEnds] = useState<Ends | null>(null)
  useEffect(() => {
    if (!on || !viewport) return
    if (!api) {
      const update = () =>
        setEnds({
          canPrev: false,
          canNext: viewport.scrollWidth > viewport.clientWidth,
        })
      const observer = new ResizeObserver(update)
      observer.observe(viewport)
      return () => observer.disconnect()
    }
    const update = () =>
      setEnds({ canPrev: api.canScrollPrev(), canNext: api.canScrollNext() })
    update()
    api.on('select', update)
    api.on('reInit', update)
    return () => {
      api.off('select', update)
      api.off('reInit', update)
    }
  }, [api, on, viewport])
  return ends
}

/** Brings the focused card whole into the row. Under Embla, the row moves
 * to the card's page and the viewport's own scroll goes back to 0; with
 * the browser's scroll, the card's slot scrolls just enough (#1290). */
function showFocused(api: Api, on: boolean, target: Element) {
  // Pointer focus lands before mouseup. Moving a partially visible card
  // then would send the click outside its link or menu.
  if (!target.matches(':focus-visible')) return
  const slot = target.closest('[data-slot="carousel-item"]')
  if (!slot) return
  if (!api || !on) {
    slot.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
    return
  }
  engine?.showSlot(api, slot)
}

/** Embla's row at the page that has the card. A stable function: a row's
 * opening card depends on it. */
function showCard(api: NonNullable<Api>, index: number) {
  engine?.showCard(api, index)
}

type CarouselProps = {
  /** The row's name on its page: Back finds it where she left it. */
  name?: string
  /** Keep the catalog scrollable without loading the drag engine on entry. */
  deferDrag?: boolean
  /** The row wraps from 900px (the Galeria's links): Embla runs only for a
   * fine pointer below that. */
  wrapsWide?: boolean
  children: ReactNode
}

/** Shows the row's second page with the browser's own scroll. Like Embla's
 * auto grouping, the first page includes the leading padding and allows two
 * pixels of rounding. */
function turnFirstPage(viewport: HTMLElement) {
  const list = viewport.firstElementChild
  if (!(list instanceof HTMLElement)) return
  const cards = [...list.children].filter((card) => card instanceof HTMLElement)
  const edge = list.offsetLeft + list.offsetWidth + 2
  const next = cards.find((card) => card.offsetLeft + card.offsetWidth > edge)
  // With no such card, only the trailing gutter overflows.
  viewport.scrollLeft = next
    ? next.offsetLeft - cards[0]!.offsetLeft
    : viewport.scrollWidth
}

/** Turns the row while the drag engine downloads, and hands the page over
 * before the next paint: to Embla, or to the list's own scroll when the
 * engine cannot load (#4956). */
function usePendingTurn(
  api: Api | undefined,
  on: boolean,
  viewport: HTMLElement | null,
) {
  /** How far the row went by itself; null with no turn waiting. */
  const pending = useRef<number | null>(null)
  useLayoutEffect(() => {
    const turned = pending.current
    if (!on) {
      if (turned) viewport?.firstElementChild?.scrollTo({ left: turned })
      pending.current = null
      return
    }
    if (!api) return
    const target = document.activeElement
    if (turned !== null) {
      api.rootNode().scrollLeft = 0
      api.scrollNext(turned > 0)
    } else if (target && api.rootNode().contains(target))
      showFocused(api, on, target)
    pending.current = null
  }, [api, on, viewport])
  return (turns: boolean) => {
    if (turns && viewport) turnFirstPage(viewport)
    pending.current = turns && viewport ? viewport.scrollLeft : 0
  }
}

export function Carousel({
  name,
  deferDrag = false,
  wrapsWide = false,
  children,
}: CarouselProps) {
  const [dragless, setDragless] = useState(false)
  const drags = useMedia(wrapsWide ? NARROW_FINE_POINTER : FINE_POINTER)
  const on = drags === true && !dragless
  const [viewport, setViewport] = useState<HTMLElement | null>(null)
  // The entry it is drawn at: the next one is there before it leaves.
  const [place] = useState(() =>
    name && !import.meta.env.SSR ? placeOf(name) : undefined,
  )
  const [active, setActive] = useState(!deferDrag || !!place?.start)
  const drag = useEngine(on && active, setDragless)
  const [api, setApi] = useState<Api>()
  useEffect(() => {
    if (!viewport || !place || drags === null || (on && !api)) return
    const gone = new AbortController()
    loadPlace()
      .then(({ followRow }) => followRow(viewport, api, place, gone.signal))
      // Offline: the row moves, and Back starts it over.
      .catch(() => {})
    return () => gone.abort()
  }, [viewport, api, place, drags, on])
  const turnEarly = usePendingTurn(api, on, viewport)
  const measured = useEnds(api, on, viewport)
  const ends = on || drags === null ? measured : NO_ENDS
  const activate = () => {
    if (on) setActive(true)
  }
  const prev = () => api?.scrollPrev()
  const next = () => {
    if (api) api.scrollNext()
    else {
      // A row that Back opens further on waits for Embla's own pages.
      turnEarly(deferDrag && !place?.start)
      activate()
    }
  }
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    // A card's sheet has arrows of its own (the stars).
    if (!on || inSheet(event.target)) return
    if (event.key === 'ArrowLeft') prev()
    else if (event.key === 'ArrowRight') next()
    else return
    event.preventDefault()
  }
  return (
    <CarouselContext.Provider
      value={{ viewport: setViewport, on, api, showCard, ends, prev, next }}
    >
      {drag &&
        createElement(drag.default, {
          viewport,
          start: place?.start,
          ref: setApi,
        })}
      <div
        data-slot="carousel"
        onPointerEnter={activate}
        data-carousel={on ? 'on' : undefined}
        onKeyDownCapture={keys}
        onFocus={(event: FocusEvent<HTMLDivElement>) => {
          activate()
          showFocused(api, on, event.target)
        }}
        className="group/carousel"
      >
        {children}
      </div>
    </CarouselContext.Provider>
  )
}

// Each row's room. The viewport bleeds past the column, by the page's gutter (16px), by a focus ring (4px) or by a pick's ring and its gap (6px); the
// list's padding puts the first card at the column's edge, and under Embla the last slot's margin ends the last one
// there. The Galeria's links wrap from 900px.
const GUTTER = {
  viewport: '-mx-gutter',
  list: 'scroll-px-gutter px-gutter group-data-[carousel=on]/carousel:[&>li:last-child]:mr-gutter',
}
const RING = {
  viewport: '-mx-1',
  list: 'scroll-px-1 px-1 group-data-[carousel=on]/carousel:[&>li:last-child]:mr-1',
}
const WRAPS = {
  viewport: 'min-[900px]:mx-0',
  list: 'min-[900px]:flex-wrap min-[900px]:px-0',
}

const VARIANTS = {
  /** A shelf of poster cards (Hoje, the Galeria). */
  // The 8px a card's focus ring needs under it is not the shelf's room.
  shelf: {
    viewport: `${GUTTER.viewport} -mb-2`,
    list: `${GUTTER.list} gap-group pb-2`,
  },
  /** The cast on the film's page. */
  cast: {
    viewport: GUTTER.viewport,
    list: `${GUTTER.list} gap-3 overscroll-x-contain pb-1`,
  },
  /** The cast in a card's Ficha técnica. */
  compact: { viewport: RING.viewport, list: `${RING.list} gap-2.5 pb-1.5` },
  /** The Grade de sementes: room for a pick's ring, and between two. */
  seeds: {
    viewport: '-mx-1.5',
    list: 'scroll-px-1.5 gap-3 px-1.5 py-1.5 group-data-[carousel=on]/carousel:[&>li:last-child]:mr-1.5',
  },
  /** The Galeria's editorial shelves, as links. */
  links: {
    viewport: `${GUTTER.viewport} ${WRAPS.viewport}`,
    list: `${GUTTER.list} ${WRAPS.list} gap-2 pb-1`,
  },
  /** The Galeria's streaming services, as logos. */
  logos: {
    viewport: `${GUTTER.viewport} ${WRAPS.viewport}`,
    list: `${GUTTER.list} ${WRAPS.list} items-center gap-1 py-2`,
  },
} as const

/** The row: the viewport and the list of slots. */
export function CarouselContent({
  variant,
  children,
  ...aria
}: {
  variant: keyof typeof VARIANTS
  children: ReactNode
  'aria-label'?: string
  'aria-labelledby'?: string
}) {
  const { viewport } = useCarousel()
  return (
    <div
      ref={viewport}
      data-slot="carousel-content"
      className={cx(
        'group-data-[carousel=on]/carousel:overflow-hidden',
        VARIANTS[variant].viewport,
      )}
    >
      <ul
        {...aria}
        className={cx(
          'flex snap-x overflow-x-auto [scrollbar-width:none] group-data-[carousel=on]/carousel:overflow-visible',
          VARIANTS[variant].list,
        )}
      >
        {children}
      </ul>
    </div>
  )
}

/** One slot: a card that does not shrink, snapping at the start.
 * `relative`, so nothing absolute in a card escapes the row's clip and
 * widens the page (#1279). */
export function CarouselItem({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <li
      data-slot="carousel-item"
      className={cx('relative min-w-0 shrink-0 snap-start', className)}
    >
      {children}
    </li>
  )
}

const ARROW =
  'hidden disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent pointer-fine:inline-flex'

function Arrow({
  icon,
  label,
  can,
  onClick,
}: {
  icon: 'back' | 'chevronRight'
  label: string
  can: keyof Ends
  onClick: () => void
}) {
  const { ends } = useCarousel()
  if (ends && !ends.canPrev && !ends.canNext) return null
  return (
    <IconButton
      icon={icon}
      label={label}
      disabled={!ends?.[can]}
      onClick={onClick}
      className={cx(ARROW, !ends && 'invisible')}
    />
  )
}

/** The arrow back, only for a fine pointer, off at the row's start;
 * none while the row fits. Its room is kept until the row is measured: what
 * stands before it would move from under a press (#3018). */
export function CarouselPrevious({ label = 'Anteriores' }: { label?: string }) {
  const { prev } = useCarousel()
  return <Arrow icon="back" label={label} can="canPrev" onClick={prev} />
}

/** The arrow forward, only for a fine pointer, off at the row's end. */
export function CarouselNext({ label = 'Próximos' }: { label?: string }) {
  const { next } = useCarousel()
  return (
    <Arrow icon="chevronRight" label={label} can="canNext" onClick={next} />
  )
}
