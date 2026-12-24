import { Slot, Stack } from 'expo-router'
import {
  createContext,
  Fragment,
  use,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { cn } from './cn'
import { RAIL_WIDTH } from './viewport'
import { pageFrame, showFrame, type PageFrame } from './page-frame'
import { inShellPath } from './routes'

/** What the app gives its routes (#2755): the page she sees and its path,
 * how a page is drawn, and the shell around her pages. */
export type FinderRoutes = {
  path: string | undefined
  screen: object
  /** What a page outside her shell shows while the stack takes it away: the
   * last page on its way, or the skeleton of the one she sees. */
  onItsWay?: object
  framed(screen: object, frame: PageFrame): ReactNode
  /** A page on its way or one that failed, over the page she is on. */
  transient: ReactNode
  /** Whether that one stands in the shell, under its tabs. */
  inShell: boolean
  chrome: { rail: ReactNode; tabs: ReactNode; offline: string | undefined }
}

const Context = createContext<FinderRoutes | null>(null)

export const Routes = Context

/** Her pages, one over the other: on the phone the one under stays as she
 * left it. The TV draws only the page she is on, as before the router: the
 * remote's focus cannot land on a page the native stack has yet to show, so
 * a page that comes back is drawn again and focuses where she was (#2755). */
export function PageStack() {
  if (Platform.isTV) return <Slot />
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'none',
        freezeOnBlur: true,
        contentStyle: { backgroundColor: 'transparent' },
      }}
    />
  )
}

/** A page's route: it draws the page she sees on its path and keeps it, its
 * scroll included, while she is on a page above. One outside her shell is not
 * gone back to: while the stack takes it away it shows the page on its way,
 * so Perfis never flashes between the skeleton and Início (#2709). A new font
 * size draws the page again: React Native measures again only the text that
 * changed (#2918). */
export function RoutePage({ path }: { path: string }) {
  const routes = use(Context)
  const { fontScale } = useWindowDimensions()
  const [frame] = useState(pageFrame)
  const current = routes?.path === path ? routes.screen : undefined
  const [kept, keep] = useState(current)
  if (current && current !== kept) keep(current)
  const here = !!current
  useEffect(() => (here ? showFrame(frame) : undefined), [here, frame])
  const left = inShellPath(path) ? undefined : routes?.onItsWay
  const shown = current ?? left ?? kept
  if (!shown) return null
  return <Fragment key={fontScale}>{routes?.framed(shown, frame)}</Fragment>
}

/** The page on its way, over the one she is on: over the TV's rail in Início
 * too, which floats above its page (#3170). */
export function Transient({ children }: { children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill} className="z-10 bg-canvas">
      {children}
    </View>
  )
}

/** Her shell (#2170): the phone's bar under her pages, the TV's rail beside
 * them. */
export function ShellLayout() {
  const routes = use(Context)
  const chrome = routes?.chrome
  return (
    <>
      {chrome?.offline && (
        <Text
          accessibilityRole="text"
          className={cn(
            'px-4 py-1 text-caption text-fg-2',
            // The TV's pages keep that much free at their top: over it, the
            // line takes no room from Início's shelves (#2918).
            Platform.isTV && 'absolute inset-x-0 top-0 z-10 bg-canvas',
          )}
        >
          {chrome.offline}
        </Text>
      )}
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {chrome?.rail && (
          <View style={{ width: RAIL_WIDTH, justifyContent: 'center' }}>
            {chrome.rail}
          </View>
        )}
        <View style={{ flex: 1 }}>
          <PageStack />
          {routes?.inShell && routes.transient && (
            <Transient>{routes.transient}</Transient>
          )}
        </View>
      </View>
      {chrome?.tabs}
    </>
  )
}
