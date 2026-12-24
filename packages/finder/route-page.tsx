import { Slot, Stack } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import {
  createContext,
  Fragment,
  memo,
  startTransition,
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
import { pageFrame, showFrame, type PageFrame } from './page-frame'
import { inShellPath, TAB_ROUTE_NAMES } from './routes'
import { sameView } from './tab-pages'

/** What the app gives its routes (#2755): the page she sees and its path,
 * how a page is drawn, and the shell around her pages. */
export type FinderRoutes = {
  path: string | undefined
  /** Who is there: a page kept for another one never shows (#3416). */
  owner: string | undefined
  screen: object
  /** What a page outside her shell shows while the stack takes it away: the
   * last page on its way, or the skeleton of the one she sees. */
  onItsWay?: object
  framed(screen: object, frame: PageFrame): ReactNode
  /** A page on its way or one that failed, over the page she is on. */
  transient: ReactNode
  /** Whether that one stands in the shell, under its tabs. */
  inShell: boolean
  chrome: { tabs: ReactNode; offline: string | undefined }
}

const Context = createContext<FinderRoutes | null>(null)

export const Routes = Context

/** Her pages, one over the other: on the phone the one under stays as she
 * left it. On the TV the routes only keep her path: `TvShell` draws the page,
 * in the same commit as the menu beside it (#3327). */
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

/** The pages of her tabs, side by side (#3416): one she has been to stays as
 * she left it. A native stack cannot keep them: it shows another page, or none,
 * once a page under comes back to the top. The bar is the shell's. */
export function TabPages() {
  if (Platform.isTV) return <Slot />
  return (
    <Tabs
      backBehavior="none"
      tabBar={() => null}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
      }}
    >
      {TAB_ROUTE_NAMES.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  )
}

/** A page's route. On the TV it draws nothing and has no scroll to say is on
 * the screen: `TvShell` has the page (#3327). */
export function RoutePage({ path }: { path: string }) {
  return Platform.isTV ? null : <PhonePage path={path} />
}

/** A page as it was last drawn while `held` (#3416): every change of the app's
 * state gives its pages new props, and Explorar's or Início's cards took
 * longer to draw again than the page she had asked for. */
const Held = memo(
  function Held({ children }: { held: boolean; children: ReactNode }) {
    return children
  },
  (_, next) => next.held,
)

/** On the phone the route draws the page she sees on its path and keeps it, its
 * scroll included, while she is on a page above or on another tab. It comes
 * back as she left it, and what changed meanwhile is drawn right after
 * (#3416). One outside her shell is not gone back to: while the stack takes it
 * away it shows the page on its way, so Perfis never flashes between the
 * skeleton and Início (#2709). A new font size draws the page again: React
 * Native measures again only the text that changed (#2918). */
function PhonePage({ path }: { path: string }) {
  const routes = use(Context)
  const { fontScale } = useWindowDimensions()
  const [frame] = useState(pageFrame)
  const current = routes?.path === path ? routes.screen : undefined
  const owner = routes?.owner
  const [kept, keep] = useState({ screen: current, owner })
  // Drawn since she came to it.
  const [drawn, draw] = useState(true)
  const here = !!current
  if (!here && drawn) draw(false)
  if (current && (current !== kept.screen || owner !== kept.owner)) {
    keep({ screen: current, owner })
    if (!drawn && !(kept.screen && sameView(kept.screen, current))) draw(true)
  }
  useEffect(() => (here ? showFrame(frame) : undefined), [here, frame])
  useEffect(() => {
    if (here) startTransition(() => draw(true))
  }, [here])
  const inShell = inShellPath(path)
  const left = inShell ? undefined : routes?.onItsWay
  const mine = !inShell || owner === undefined || owner === kept.owner
  const shown = current ?? left ?? (mine ? kept.screen : undefined)
  if (!shown) return null
  return (
    <Fragment key={inShell ? `${fontScale} ${kept.owner}` : fontScale}>
      <Held held={here ? !drawn : !left}>{routes?.framed(shown, frame)}</Held>
    </Fragment>
  )
}

/** The phone's page on its way, over the one she is on. */
export function Transient({ children }: { children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill} className="z-10 bg-canvas">
      {children}
    </View>
  )
}

/** Her shell on the phone (#2170): the bar under her pages. The TV's is
 * `TvShell`. */
export function ShellLayout() {
  const routes = use(Context)
  const chrome = routes?.chrome
  if (Platform.isTV) return <PageStack />
  return (
    <>
      {chrome?.offline && (
        <Text
          accessibilityRole="text"
          className="px-4 py-1 text-caption text-fg-2"
        >
          {chrome.offline}
        </Text>
      )}
      <View style={{ flex: 1 }}>
        <PageStack />
        {routes?.inShell && routes.transient && (
          <Transient>{routes.transient}</Transient>
        )}
      </View>
      {chrome?.tabs}
    </>
  )
}
