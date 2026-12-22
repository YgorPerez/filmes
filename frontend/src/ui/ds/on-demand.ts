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
  const preload = async () => {
    loaded ??= await load()
  }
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
  return { preload, draw, isLoaded: () => loaded !== null }
}

type Loader = { preload: () => Promise<void>; isLoaded: () => boolean }

const drawing = (piece: Loader, open: boolean) =>
  open ? (piece.isLoaded() ? 'now' : 'loading') : null

/** How a piece that opens (a sheet, a modal) is drawn: null until it first
 * opens, then fixed, at once (`now`) or after its module arrives. */
export function useOnceOpen(piece: Loader, open: boolean) {
  const [drawn, setDrawn] = useState(() => drawing(piece, open))
  if (drawn === null && open) setDrawn(drawing(piece, true))
  usePreloadOnPress(piece, drawn === null)
  return drawn
}

/** Starts loading the piece at the first press of a button, the intent
 * that comes before it opens. */
function usePreloadOnPress(piece: Loader, waiting: boolean) {
  useEffect(() => {
    if (!waiting) return
    const press = (event: Event) => {
      if (!(event.target instanceof Element)) return
      if (event.target.closest('button, [role="button"]') === null) return
      void piece.preload()
      stop()
    }
    const stop = () => {
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('keydown', press, true)
    }
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('keydown', press, true)
    return stop
  }, [piece, waiting])
}
