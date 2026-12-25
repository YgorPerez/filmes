// The TV's one menu and one page (#3327), in the app and in the stories. The
// app draws them here, not in the router's routes: a route takes some frames
// to follow the page she is on, and meanwhile showed again the one she left.
// The menu stays while the pages change, so the remote on it stays too.
import { useEffect, useState, type ReactNode } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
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

const room = (beside: boolean) => ({ paddingLeft: beside ? RAIL_WIDTH : 0 })

export function TvShell<S extends object>({
  path,
  screen,
  beside,
  draw,
  menu,
  offline,
  hint,
}: Shown<S> & {
  draw: Draw<S>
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
  const page = now ?? kept
  return (
    <View className="flex-1">
      {page && (
        <View className="flex-1" style={room(page.beside)}>
          {/* A new font size draws it again: React Native measures again only
           * the text that changed (#2918). */}
          <Page
            key={page.path + ' ' + fontScale}
            screen={page.screen}
            draw={draw}
            seen={!!now}
          />
        </View>
      )}
      {!now && (
        <View
          testID="on-its-way"
          style={[StyleSheet.absoluteFill, room(beside)]}
          className="z-10 bg-canvas"
        >
          <Page screen={screen} draw={draw} seen={false} />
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
