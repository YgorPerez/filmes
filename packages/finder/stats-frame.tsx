// A page of the Estatísticas on the phone and the TV (#3195, #3196): it reads its visit once, says when it did not come,
// and opens a whole list over the page, which Back closes. Who draws the page says what is on it.
import {
  use,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  type ReactNode,
} from 'react'
import { BackHandler, View } from 'react-native'
import { listRead } from './app-openings'
import type { ViewNode } from './native-refs'
import { NotOpened } from './not-opened'
import { StatsPlaceProvider, useVisit, type StatsPlace } from './stats-place'
import type { StatsVisit, VisitPage } from './stats-visit'
import { titleOf, Whole } from './stats-whole'
import { Skeleton } from './ui/skeleton'
import { PageFrameContext } from './use-landing'

/** What a page opens, and on which screen. */
export type StatsLook = Pick<StatsPlace, 'tv' | 'openTitle' | 'explore'>

/** Reads the page once; one she comes back to is as she left it. */
function useOpened<Page extends VisitPage>(visit: StatsVisit<Page>) {
  useEffect(() => {
    if (visit.get().status !== 'idle') return
    return listRead(visit.open(visit.get().asked))
  }, [visit])
}

export function StatsFrame<Page extends VisitPage>({
  visit,
  look,
  who,
  title,
  children,
}: {
  visit: StatsVisit<Page>
  look: StatsLook
  /** Whose the numbers are. */
  who: Pick<StatsPlace['scope'], 'own' | 'name'>
  /** The page's, for the way back from a whole list. */
  title: string
  children: ReactNode
}) {
  const { asked, status, levels } = useVisit(visit)
  useOpened(visit)
  const { tv, openTitle, explore } = look
  const { own, name } = who
  const place = useMemo(
    () => ({
      visit,
      tv,
      openTitle,
      explore,
      scope: { own, name, kind: asked.kind, year: asked.year },
    }),
    [visit, tv, openTitle, explore, own, name, asked],
  )
  if (status === 'failed')
    return <NotOpened again={() => void visit.open(asked)} />
  const under = levels.at(-2)
  const whole = levels.at(-1)
  return (
    <StatsPlaceProvider value={place}>
      <Levels depth={levels.length} leave={visit.leave}>
        {whole ? (
          <Whole
            whole={whole}
            from={under ? titleOf(under, place.scope) : title}
          />
        ) : (
          children
        )}
      </Levels>
    </StatsPlaceProvider>
  )
}

/** The page, or the whole list over it: each opens at its top, and Back finds the one under it where it was. */
function Levels({
  depth,
  leave,
  children,
}: {
  depth: number
  leave: () => void
  children: ReactNode
}) {
  const frame = use(PageFrameContext)
  const box = useRef<ViewNode>(null)
  /** Where each level was scrolled to; the last is the one she sees. */
  const offsets = useRef<number[]>([])
  const settled = useRef(depth)
  useEffect(
    () =>
      frame?.watch((offset) => {
        // The scroll of a level that is not laid out yet is the other's.
        if (settled.current === depth) offsets.current[depth] = offset
      }),
    [frame, depth],
  )
  const close = useEffectEvent(leave)
  useEffect(() => {
    if (depth === 0) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => handler.remove()
  }, [depth])
  return (
    <View
      key={depth}
      ref={box}
      className="gap-4"
      onLayout={() => {
        if (settled.current === depth || !box.current) return
        const to = depth > settled.current ? 0 : (offsets.current[depth] ?? 0)
        settled.current = depth
        frame?.keep(box.current, () => to)
      }}
    >
      {children}
    </View>
  )
}

/** The page on its way. */
export function Waiting() {
  return (
    <View accessibilityState={{ busy: true }} className="gap-4">
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-60 w-full" />
    </View>
  )
}
