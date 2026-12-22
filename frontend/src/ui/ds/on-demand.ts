import {
  createElement,
  lazy,
  Suspense,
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
