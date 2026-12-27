import { useSyncExternalStore } from 'react'

// The player over the whole screen (#3779): the browser's full screen or, where it says no, `data-expanded`, which fills
// what is visible of the page. What goes whole is `WholePlayer` (whole-player.tsx), a box around every tree that draws
// the player's frame: the loading screen and each source draw a new one, and full screen would end with the frame it was
// asked for.

/** A phone held upright. */
export const UPRIGHT = '(pointer: coarse) and (orientation: portrait)'

/** An iPhone has full screen for a video alone. */
type PhoneVideo = Partial<{
  webkitPresentationMode: 'fullscreen' | 'inline'
  webkitSetPresentationMode: (mode: 'fullscreen' | 'inline') => void
}>

const videoOf = (whole: Element) =>
  whole.querySelector('[data-player] video') as PhoneVideo | null

/** The box that goes whole, from anything in the player; a frame out of it is
 * its own. */
const wholeOf = (from: Element) =>
  from.closest<HTMLElement>('[data-whole]') ??
  from.closest<HTMLElement>('[data-player]')

const isNative = (whole: Element) =>
  Boolean(document.fullscreenElement) ||
  videoOf(whole)?.webkitPresentationMode === 'fullscreen'

function collapse(whole: Element) {
  if (!whole.hasAttribute('data-expanded')) return false
  whole.removeAttribute('data-expanded')
  whole.removeAttribute('popover')
  return true
}

// A manual popover escapes the sheet's clipping without moving the video.
function expand(whole: HTMLElement) {
  if (!whole.isConnected) return
  whole.dataset.expanded = 'true'
  if (whole.showPopover) {
    whole.popover = 'manual'
    try {
      whole.showPopover()
    } catch {
      // It fills the page without it, unless a sheet clips it.
      whole.removeAttribute('popover')
    }
  }
}

async function leaveNative(whole: Element) {
  if (document.fullscreenElement) await document.exitFullscreen()
  else videoOf(whole)?.webkitSetPresentationMode?.('inline')
}

/** Asks the browser for full screen, and fills the page where it says no. */
async function goWhole(whole: HTMLElement, wants = () => true) {
  // A visible popover cannot enter native fullscreen.
  collapse(whole)
  try {
    if (document.fullscreenEnabled) await whole.requestFullscreen()
    // Its video is not there yet under the loading screen.
    else if (!isOpening(whole))
      videoOf(whole)?.webkitSetPresentationMode?.('fullscreen')
  } catch {
    // The browser wants a tap first, or never: the page is filled instead.
  }
  if (!isNative(whole) && wants()) expand(whole)
}

/** The loading screen is on. */
export const isOpening = (whole: Element) =>
  whole.querySelector('[data-cut-area]') !== null

/** The lock is missing from TypeScript's DOM, and from Safari. */
type Turning = { lock?: (to: 'landscape') => Promise<void> }

/** Asked for, full screen on a touch device is held sideways where the
 * browser allows it, and let go however she leaves (#3183). Entered by
 * turning the phone it holds nothing, so turning it upright leaves it. */
function holdSideways() {
  if (!matchMedia('(pointer: coarse)').matches) return
  const { orientation } = screen
  const release = () => {
    if (document.fullscreenElement) return
    document.removeEventListener('fullscreenchange', release)
    orientation.unlock()
  }
  // A refusal leaves full screen as it is.
  void (orientation as Turning).lock?.('landscape').then(
    () => {
      document.addEventListener('fullscreenchange', release)
      release()
    },
    () => undefined,
  )
}

/** Tela cheia, from any button of the player or its frame. */
export async function toggleWhole(from: Element) {
  const whole = wholeOf(from)
  if (!whole) return
  // Leaving says no only when it was left meanwhile.
  if (isNative(whole)) return leaveNative(whole).catch(() => undefined)
  await goWhole(whole)
  if (document.fullscreenElement) holdSideways()
}

/** Back to its place in the page, however it went whole. */
export async function leaveWhole(from: Element) {
  const whole = wholeOf(from)
  if (!whole) return
  collapse(whole)
  // Leaving says no only when it was left meanwhile.
  if (isNative(whole)) await leaveNative(whole).catch(() => undefined)
}

/** Leaves fullscreen, or the page, as a streaming app's back arrow does. */
export function back(from: Element) {
  const whole = wholeOf(from)
  if (document.fullscreenElement) void document.exitFullscreen()
  else if (!whole || !collapse(whole)) history.back()
}

function watchNative(change: () => void) {
  document.addEventListener('fullscreenchange', change)
  return () => document.removeEventListener('fullscreenchange', change)
}

/** Whether the player is in the browser's own full screen. */
export const useNativeWhole = () =>
  useSyncExternalStore(
    watchNative,
    () => document.fullscreenElement !== null,
    () => false,
  )

/** On a phone, turning it sideways while the film plays, or is about to, puts
 * it in fullscreen, and turning it upright again leaves it, as a streaming
 * app does (#2052). `tell` hears when the browser refused a turn, and when
 * what it left is over. */
export function watchTurns(
  whole: HTMLElement,
  plays: () => boolean,
  tell: (refused: boolean) => void,
) {
  const stop = new AbortController()
  const { signal } = stop
  const sideways = matchMedia('(pointer: coarse) and (orientation: landscape)')
  const turned = async () => {
    if (sideways.matches && plays() && !isNative(whole)) {
      await goWhole(whole, () => sideways.matches)
      // Where there is no full screen yet, a tap would bring none.
      const taps = document.fullscreenEnabled || !isOpening(whole)
      if (taps && whole.hasAttribute('data-expanded')) tell(true)
    } else if (matchMedia(UPRIGHT).matches) {
      collapse(whole)
      // The browser may leave by itself as the phone turns, and then says no.
      if (document.fullscreenElement)
        await document.exitFullscreen().catch(() => undefined)
    }
  }
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && collapse(whole)) event.preventDefault()
  }
  // Fullscreen may resize the viewport before the media query changes.
  let landscape = innerWidth > innerHeight
  const resized = () => {
    const was = landscape
    landscape = innerWidth > innerHeight
    if (
      was &&
      !landscape &&
      document.fullscreenElement === whole &&
      matchMedia('(pointer: coarse)').matches
    )
      // It says no when `turned` left it first.
      void document.exitFullscreen().catch(() => undefined)
  }
  const expanded = new MutationObserver(() => {
    if (!whole.hasAttribute('data-expanded')) tell(false)
  })
  expanded.observe(whole, { attributeFilter: ['data-expanded'] })
  const turn = () => void turned()
  sideways.addEventListener('change', turn, { signal })
  document.addEventListener('keydown', escape, { signal })
  addEventListener('resize', resized, { signal })
  return () => {
    stop.abort()
    expanded.disconnect()
    collapse(whole)
  }
}
