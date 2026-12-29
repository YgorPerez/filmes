import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'

// A piece whose module loads when a page first draws it (#2747): the sheet, the segmented control. Until the module
// arrives, `Suspense` shows the fallback; once it is in, every piece drawn after it draws at once, with no beat of
// waiting. Each piece fixes how it draws when it mounts (`useState`), since a component that changed under it would
// mount it again and lose what it holds.

export function onDemand<P extends object>(
  load: () => Promise<ComponentType<P>>,
) {
  let loaded: ComponentType<P> | null = null
  // Reaching a trigger and opening it can overlap the first press.
  let loading: Promise<void> | undefined
  const preload = () =>
    (loading ??= load().then(
      (component) => {
        loaded = component
      },
      (error: unknown) => {
        loading = undefined
        throw error
      },
    ))
  const Waiting = lazy(async () => {
    await preload()
    return { default: loaded! }
  })
  /** The piece as `props` draw it: at once when its module is in. */
  const draw = (now: boolean, props: P, fallback: ReactNode) =>
    createElement(
      Suspense,
      { fallback },
      createElement(now && loaded ? loaded : Waiting, props),
    )
  return {
    preload,
    draw,
    isLoaded: () => loaded !== null,
    onPress: firstPress(preload),
  }
}

type Loader = { preload: () => Promise<void>; isLoaded: () => boolean }

const drawing = (piece: Loader, open: boolean) =>
  open ? (piece.isLoaded() ? 'now' : 'loading') : null

/** How a piece that opens (a sheet, a modal) is drawn: null until it first
 * opens, then fixed. One pressed before its module came waits here and not in `Suspense`: React holds what replaces a
 * fallback, even an empty one, for up to 300 ms (#4693). One open since the page came is drawn as it `loading`s, and so
 * is one whose module failed, for the page to show the failure. */
export function useOnceOpen(
  piece: Loader & { onPress: () => () => void },
  open: boolean,
) {
  const drawn = useDrawing(piece, open, open)
  useEffect(() => {
    if (drawn === null && !piece.isLoaded()) return piece.onPress()
  }, [piece, drawn])
  return drawn
}

/** A place with its own placeholder can wait outside Suspense even when
 * open at mount, so the placeholder gives way as soon as the module arrives. */
export function useArrived(piece: Loader) {
  return useDrawing(piece, true, false)
}

function useDrawing(piece: Loader, open: boolean, initiallyVisible: boolean) {
  const [drawn, setDrawn] = useState(() => drawing(piece, initiallyVisible))
  if (drawn === null && open && piece.isLoaded()) setDrawn('now')
  const waiting = drawn === null
  useEffect(() => {
    if (!waiting || !open) return
    let here = true
    const draw = () => {
      if (here) setDrawn(drawing(piece, true))
    }
    // The failure is thrown again where the piece is drawn.
    piece.preload().then(draw, draw)
    return () => {
      here = false
    }
  }, [piece, waiting, open])
  return drawn
}

/** One pair of listeners per module, however many cards have a sheet.
 * The last unmount cancels a press that has not happened yet. */
function firstPress(preload: Loader['preload']) {
  let waiting = 0
  let listening = false
  const press = (event: Event) => {
    if (!(event.target instanceof Element)) return
    if (event.target.closest('button, [role="button"]') === null) return
    stop()
    void preload()
  }
  const stop = () => {
    listening = false
    document.removeEventListener('pointerdown', press, true)
    document.removeEventListener('keydown', press, true)
  }
  return () => {
    waiting++
    // A press disarms both events even if the load fails and a sheet
    // survives navigation. A new sheet can then arm them again.
    if (!listening) {
      listening = true
      document.addEventListener('pointerdown', press, true)
      document.addEventListener('keydown', press, true)
    }
    return () => {
      if (--waiting === 0) stop()
    }
  }
}
