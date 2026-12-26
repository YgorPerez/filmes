import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import { cx } from './ds/cx'

// The player on an upright phone (#3654, spec #3644): as wide as the screen, at the top of the page or of a title's sheet,
// while the page scrolls under it. Only its box changes place: the video in it is the same element, so it never starts
// again. The page gets as much room at its top as the player takes, and scrolls by as much, so nothing she sees moves and
// what was at the top is still in reach.

type Room = {
  held: number
  owner?: HTMLElement
  set: (height: number) => void
  scroller: HTMLElement
}

const rooms = new WeakMap<HTMLElement, Room>()

const noPad = (_height: number) => {}

/** What gives the room, of the page she is on: a slim header (#3674) keeps
 * the very top, and the room comes after it. */
function padOf(scroller: HTMLElement, padded: HTMLElement) {
  const header =
    padded === scroller
      ? null
      : document.querySelector<HTMLElement>('[data-slim-header]')
  if (header?.offsetHeight)
    return (height: number) => {
      header.style.marginBottom = height ? `${height}px` : ''
    }
  const own = parseFloat(getComputedStyle(padded).paddingTop) || 0
  return (height: number) => {
    padded.style.paddingTop = height ? `${own + height}px` : ''
  }
}

/** The room at the top of what scrolls: the page, or the sheet's body. */
function roomOf(scroller: HTMLElement, padded: HTMLElement) {
  const known = rooms.get(scroller)
  if (known) return known
  let pad = noPad
  const room: Room = {
    held: 0,
    scroller,
    set(height) {
      if (height === room.held) return
      const top = scroller.scrollTop + height - room.held
      room.held = height
      if (pad === noPad) pad = padOf(scroller, padded)
      pad(height)
      if (!height) pad = noPad
      // What the keyboard, a link or a script scrolls to stops under it.
      // Under a slim header (`--page-top`, base.css), where there is one.
      scroller.style.scrollPaddingTop = height
        ? `calc(var(--page-top, 0px) + ${height}px)`
        : ''
      // What sticks in the page does under it (film-tabs.tsx); in a sheet, the
      // padding already moves it.
      if (padded !== scroller)
        scroller.style.setProperty('--player-top', height ? `${height}px` : '')
      scroller.scrollTo({ top, behavior: 'instant' })
    },
  }
  rooms.set(scroller, room)
  return room
}

/** What scrolls around `box`, with the sheet it is in, if any. */
function around(box: HTMLElement) {
  const sheet = box.closest<HTMLElement>('[data-sheet-body]')
  return {
    sheet,
    dialog: sheet?.closest('dialog'),
    room: roomOf(sheet ?? document.documentElement, sheet ?? document.body),
  }
}

/** Gives the page its top back, unless another player has it. */
function release(
  { dialog, room }: ReturnType<typeof around>,
  box: HTMLElement,
) {
  if (room.owner !== box) return
  room.owner = undefined
  room.set(0)
  if (dialog) dialog.style.willChange = ''
}

/** Puts `box` at the top of what scrolls, and gives what undoes it. */
function stick(box: HTMLElement) {
  const { sheet, dialog, room } = around(box)
  // The sheet is what the box is fixed to, also while a finger drags it.
  if (dialog) dialog.style.willChange = 'transform'
  box.style.top = sheet ? `${sheet.offsetTop}px` : 'var(--page-top, 0px)'
  room.owner = box
  const measure = () => {
    if (room.owner === box) room.set(box.offsetHeight)
  }
  measure()
  // Hidden with the part of the page it is in, it takes no room.
  const resized = new ResizeObserver(measure)
  resized.observe(box)
  return () => {
    resized.disconnect()
    box.style.top = ''
  }
}

/** While the player is at the top of the screen, its place in the page stays
 * as tall as it was: gives the ref of the box around it. */
export function useKeptHeight(away: boolean) {
  const height = useRef(0)
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = place.current
    if (!element) return
    if (away) element.style.minHeight = `${height.current}px`
    else height.current = element.offsetHeight
    return () => {
      element.style.minHeight = ''
    }
  })
  return place
}

/** Where she was in the page as the phone turned sideways, which shows the
 * player's place, until she scrolls there: upright again, she is back. */
function useKeptScroll() {
  const kept = useRef<number>(undefined)
  const forget = useCallback(() => {
    kept.current = undefined
  }, [])
  const keep = useCallback(({ scrollTop }: HTMLElement) => {
    kept.current = scrollTop
  }, [])
  const restore = useCallback(
    (scroller: HTMLElement) => {
      const top = kept.current
      forget()
      if (top !== undefined) scroller.scrollTo({ top, behavior: 'instant' })
    },
    [forget],
  )
  useEffect(() => {
    const moves = ['touchmove', 'wheel'] as const
    for (const move of moves) addEventListener(move, forget, { passive: true })
    return () => {
      for (const move of moves) removeEventListener(move, forget)
    }
  }, [forget])
  return { keep, restore }
}

/** The player's box, at the top of the page while `stuck`. */
export function StuckPlayer({
  stuck,
  children,
}: {
  stuck: boolean
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const was = useRef(false)
  const { keep, restore } = useKeptScroll()
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    if (stuck) {
      was.current = true
      const letGo = stick(element)
      restore(around(element).room.scroller)
      return letGo
    }
    if (!was.current) return
    was.current = false
    // Turned sideways, it is back in its place, which she may have left.
    const place = around(element)
    keep(place.room.scroller)
    release(place, element)
    element.firstElementChild?.scrollIntoView({ block: 'nearest' })
  }, [stuck, keep, restore])
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const place = around(element)
    // Another episode's player may take the place before the next frame.
    return () => {
      requestAnimationFrame(() => release(place, element))
    }
  }, [])
  return (
    <div
      ref={box}
      data-stuck={stuck || undefined}
      className={cx(
        'w-full',
        stuck && 'fixed left-0 z-10 min-h-[56.25vw] bg-canvas',
      )}
    >
      {children}
    </div>
  )
}
