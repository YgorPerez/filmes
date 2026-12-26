import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cx } from './ds/cx'

// The player on an upright phone (#3654, spec #3644): as wide as the screen, at the top of the page or of a title's sheet,
// while the page scrolls under it. Only its box changes place: the video in it is the same element, so it never starts
// again. The page gets as much room at its top as the player takes, and scrolls by as much, so nothing she sees moves and
// what was at the top is still in reach.

type Room = { held: number; owner?: HTMLElement; set: (height: number) => void }

const rooms = new WeakMap<HTMLElement, Room>()

/** The room at the top of what scrolls: the page, or the sheet's body. */
function roomOf(scroller: HTMLElement, padded: HTMLElement) {
  const known = rooms.get(scroller)
  if (known) return known
  const own = parseFloat(getComputedStyle(padded).paddingTop) || 0
  const room: Room = {
    held: 0,
    set(height) {
      if (height === room.held) return
      const top = scroller.scrollTop + height - room.held
      room.held = height
      padded.style.paddingTop = height ? `${own + height}px` : ''
      // What the keyboard, a link or a script scrolls to stops under it.
      scroller.style.scrollPaddingTop = height ? `${height}px` : ''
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
  box.style.top = sheet ? `${sheet.offsetTop}px` : '0px'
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
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    if (stuck) {
      was.current = true
      return stick(element)
    }
    if (!was.current) return
    was.current = false
    // Turned sideways, it is back in its place, which she may have left.
    release(around(element), element)
    element.firstElementChild?.scrollIntoView({ block: 'nearest' })
  }, [stuck])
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
