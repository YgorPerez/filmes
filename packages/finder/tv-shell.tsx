// The TV's one menu and one page (#3327), in the app and in the stories. The
// app draws them here, not in the router's routes: a route takes some frames
// to follow the page she is on, and meanwhile showed again the one she left.
// The menu stays while the pages change, so the remote on it stays too.
// A page dissolves into the next one (#3958): `page-dissolve.tsx`.
import {
  Activity,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AppState, Text, useWindowDimensions, View } from 'react-native'
import type { ViewNode } from './native-refs'
import { Dissolve, OnItsWay } from './page-dissolve'
import { pageFrame, showFrame, type PageFrame } from './page-frame'
import {
  gone,
  nextVisits,
  NO_VISITS,
  type Shown,
  type Visit,
  type Visits,
} from './page-visits'
import { useStill } from './use-still'
import { RAIL_WIDTH } from './viewport'

type Draw<S> = (screen: S, frame: PageFrame) => ReactNode

/** One page, with the scroll it keeps while she is on it. */
function Page<S>({
  screen,
  draw,
  seen,
}: {
  screen: S
  draw: Draw<S>
  /** Nothing covers it. */
  seen: boolean
}) {
  const [frame] = useState(pageFrame)
  useEffect(() => (seen ? showFrame(frame) : undefined), [seen, frame])
  // Back on a page that was kept, the remote is where she left it (#4877).
  // `Activity` runs its effects again as it shows, but React Native asks for the
  // focus before it shows the page, and Android gives none to what is hidden:
  // the page's new layout is the first moment it can take it.
  const wasShown = useRef(false)
  const lands = useRef(false)
  useLayoutEffect(() => {
    lands.current = wasShown.current
    wasShown.current = true
  }, [])
  const land = () => {
    if (lands.current) frame.land()
    lands.current = false
  }
  return (
    <View className="flex-1" onLayout={land}>
      {draw(screen, frame)}
    </View>
  )
}

/** Where the remote waits while another profile opens: a point with nothing to
 * press, as the page and the menu it was in are gone. It asks for the focus
 * only as it comes, so it takes the remote from nothing later. */
function WaitingSpot() {
  const node = useRef<ViewNode>(null)
  useLayoutEffect(() => node.current?.requestTVFocus(), [])
  return (
    <View
      ref={node}
      testID="waiting"
      focusable
      accessible={false}
      importantForAccessibility="no"
      className="absolute top-1/2 size-px opacity-0"
      style={{ left: RAIL_WIDTH }}
    />
  )
}

const room = (beside: boolean) => ({ paddingLeft: beside ? RAIL_WIDTH : 0 })

type Drawn<S> = {
  visit: Visit<S>
  draw: Draw<S>
  nobody: boolean
  /** She is on another page: this one dissolves, or waits unseen for Back. */
  left: boolean
}

/** One visit: her page, and over it what is on its way. */
function Pages<S>({
  visit: { page, onItsWay, waits },
  draw,
  nobody,
}: Drawn<S>) {
  return (
    <>
      {page && (
        <View className="flex-1" style={room(page.beside)}>
          <Page screen={page.screen} draw={draw} seen={!onItsWay} />
        </View>
      )}
      {onItsWay && (
        <OnItsWay style={room(onItsWay.beside)} waits={!!waits}>
          <Page screen={onItsWay.screen} draw={draw} seen={false} />
          {nobody && <WaitingSpot />}
        </OnItsWay>
      )}
    </>
  )
}

/** The page she left is a picture: whatever the app draws, it stays as she
 * left it. */
const Kept = memo(Pages, (_, next) => next.left) as typeof Pages

export function TvShell<S extends object>({
  path,
  screen,
  beside,
  draw,
  nobody = false,
  menu,
  offline,
  hint,
  leftByBack,
}: Shown<S> & {
  draw: Draw<S>
  /** The screen she last pressed Back on: what comes after it is the page she
   * had left for it. */
  leftByBack?: S
  /** Whoever was in has left, and the next one is not in yet: the page on its
   * way covers nothing of theirs (#3671). */
  nobody?: boolean
  menu?: ReactNode
  offline?: string
  /** Said over the page, and gone with it: a second Back closes the app, or
   * OK held on a card opens its options. */
  hint?: string
}) {
  const { fontScale } = useWindowDimensions()
  const still = useStill()
  const [kept, keep] = useState<Visits<S>>(NO_VISITS)
  const visits = nextVisits(
    kept,
    { path, screen, beside },
    // Under the player nothing moves: she would come back to the page she left.
    {
      cut: still || AppState.currentState === 'background',
      nobody,
      leftByBack,
    },
  )
  if (visits !== kept) keep(visits)
  const { current, leaving, kept: behind } = visits
  return (
    <View className="flex-1">
      <View className="flex-1">
        {[
          current,
          leaving,
          behind?.id === leaving?.id ? undefined : behind,
        ].map(
          (visit) =>
            visit && (
              // A new font size draws it again: React Native measures again
              // only the text that changed (#2918).
              <Activity
                key={visit.id + ' ' + fontScale}
                mode={
                  visit === current || visit === leaving ? 'visible' : 'hidden'
                }
              >
                <Dissolve
                  leaving={visit === leaving}
                  left={visit !== current}
                  over={!!leaving?.page}
                  gone={() => keep((now) => gone(now, visit.id))}
                >
                  <Kept
                    visit={visit}
                    draw={draw}
                    nobody={nobody}
                    left={visit !== current}
                  />
                </Dissolve>
              </Activity>
            ),
        )}
      </View>
      {menu}
      {offline && (
        // The pages keep that much free at their top: over it, the line takes
        // no room from Início's shelves (#2918).
        <Text
          accessibilityRole="text"
          className="absolute inset-x-0 top-0 z-20 bg-canvas px-4 py-1 text-caption text-fg-2"
        >
          {offline}
        </Text>
      )}
      {hint && (
        <View
          className="absolute inset-x-0 bottom-8 z-20 items-center"
          style={{ pointerEvents: 'none' }}
        >
          <Text
            accessibilityLiveRegion="polite"
            className="overflow-hidden rounded-full bg-fg px-5 py-3 text-body-m text-canvas"
          >
            {hint}
          </Text>
        </View>
      )}
    </View>
  )
}
