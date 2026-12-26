// The TV's one menu and one page (#3327), in the app and in the stories. The
// app draws them here, not in the router's routes: a route takes some frames
// to follow the page she is on, and meanwhile showed again the one she left.
// The menu stays while the pages change, so the remote on it stays too.
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { ViewNode } from './native-refs'
import { pageFrame, showFrame, type PageFrame } from './page-frame'
import { RAIL_WIDTH } from './viewport'

type Shown<S> = {
  /** None for a page on its way, or one that failed: it covers the page she
   * is on. */
  path: string | undefined
  screen: S
  /** The page starts beside the closed menu; Início runs under it. The open
   * menu lies over both (#3552). */
  beside: boolean
}

type Draw<S> = (screen: S, frame: PageFrame) => ReactNode

/** The piece of the page the remote is on; none while it is in the menu. */
function remoteSpot() {
  let piece: Partial<ViewNode> | undefined
  return {
    on(next: Partial<ViewNode> | undefined) {
      piece = next
    },
    here: () => !!piece,
    land: () => piece?.requestTVFocus?.(),
  }
}
type Spot = ReturnType<typeof remoteSpot>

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
  return draw(screen, frame)
}

/** The page she is on. Under a page on its way (`hidden`) it is not drawn:
 * no key, no press and no screen reader reaches it, and it keeps its scroll,
 * as React Native lays out nothing inside a piece with no display. */
function Under({
  spot,
  seen,
  hidden,
  beside,
  children,
}: {
  spot: Spot
  seen: boolean
  hidden: boolean
  beside: boolean
  children: ReactNode
}) {
  const covered = useRef(false)
  // Back to it, the remote is where it was.
  useLayoutEffect(() => {
    if (seen && covered.current) spot.land()
    covered.current = !seen
  }, [seen, spot])
  return (
    <View
      testID="page-under"
      className="flex-1"
      style={[room(beside), hidden && { display: 'none' }]}
      onFocus={({ target }) => spot.on(target as Partial<ViewNode>)}
      // What covers it takes the remote too, and gives it back.
      onBlur={() => {
        if (seen) spot.on(undefined)
      }}
    >
      {children}
    </View>
  )
}

/** Where the remote waits for a page on its way: a point with nothing to
 * press, from which Left still goes to the menu. */
function WaitingSpot({ take }: { take: () => boolean }) {
  const node = useRef<ViewNode>(null)
  // Once, as the page is asked for: she may go to the menu meanwhile.
  const land = useEffectEvent(() => {
    if (take()) node.current?.requestTVFocus()
  })
  useLayoutEffect(() => land(), [])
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

export function TvShell<S extends object>({
  path,
  screen,
  beside,
  draw,
  waits,
  menu,
  offline,
  hint,
}: Shown<S> & {
  draw: Draw<S>
  /** A page is on its way: `page` over the one she is on, and `profile` over
   * none, as whoever was in has left (#3671). */
  waits?: 'page' | 'profile'
  menu?: ReactNode
  offline?: string
  /** Said over the page, and gone with it: a second Back closes the app, or
   * OK held on a card opens its options. */
  hint?: string
}) {
  const { fontScale } = useWindowDimensions()
  const now = path === undefined ? undefined : { path, screen, beside }
  const [kept, keep] = useState(now)
  if (
    now &&
    (now.path !== kept?.path ||
      now.screen !== kept.screen ||
      now.beside !== kept.beside)
  )
    keep(now)
  if (waits === 'profile' && kept) keep(undefined)
  const page = now ?? kept
  const [spot] = useState(remoteSpot)
  // Hidden a frame after it is covered: the remote is on what covers it by
  // then, or Android would send it to the menu, which opens.
  const [hidden, hide] = useState(false)
  if (now && hidden) hide(false)
  useEffect(() => {
    if (path !== undefined) return
    const next = requestAnimationFrame(() => hide(true))
    return () => cancelAnimationFrame(next)
  }, [path])
  return (
    <View className="flex-1">
      {page && (
        <Under
          spot={spot}
          seen={!!now}
          hidden={!now && hidden}
          beside={page.beside}
        >
          {/* A new font size draws it again: React Native measures again only
           * the text that changed (#2918). */}
          <Page
            key={page.path + ' ' + fontScale}
            screen={page.screen}
            draw={draw}
            seen={!!now}
          />
        </Under>
      )}
      {!now && (
        <View
          testID="on-its-way"
          style={[StyleSheet.absoluteFill, room(beside)]}
          className="z-10 bg-canvas"
        >
          <Page screen={screen} draw={draw} seen={false} />
          {waits && (
            <WaitingSpot key={waits} take={() => !menu || spot.here()} />
          )}
        </View>
      )}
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
