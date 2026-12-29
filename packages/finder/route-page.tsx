import {
  createStandardRouterNavigator,
  Slot,
  StackRouter,
  type NavigatorContentProps,
} from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import { use, type ReactNode } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { PhonePage, Routes } from './phone-page'
import { TAB_ROUTE_NAMES } from './routes'

/** Every page of the stack stays mounted and only the top one shows. The native
 * stack changed pages some frames after React had drawn: the title she had left
 * covered the tab she had tapped, and the page under came back between the
 * skeleton and the page she had opened (#3416). Nothing here animates and Back
 * is the app's, so the phone needs nothing else of it. */
function Pages({ state, descriptors }: NavigatorContentProps<object>) {
  return state.routes.map(({ key }, i) => (
    <View
      key={key}
      // Keep the root native even while visible. Otherwise display: none
      // reparents the shelves on every push and return (#4871).
      collapsable={i !== 0}
      style={[
        StyleSheet.absoluteFill,
        i === state.index ? undefined : { display: 'none' },
      ]}
    >
      {descriptors[key]?.render()}
    </View>
  ))
}

const PhoneStack = createStandardRouterNavigator(Pages, StackRouter)

/** Her pages, one over the other: on the phone the one under stays as she
 * left it. On the TV the routes only keep her path: `TvShell` draws the page,
 * in the same commit as the menu beside it (#3327). */
export function PageStack() {
  return Platform.isTV ? <Slot /> : <PhoneStack />
}

/** The pages of her tabs, side by side (#3416): one she has been to stays as
 * she left it, whatever the order she goes through them. The bar is the
 * shell's. */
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

/** The phone's page on its way, over the one she is on. */
export function Transient({ children }: { children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill} className="z-10 bg-canvas">
      {children}
    </View>
  )
}

/** The phone's pages under a `Transient`, which takes every tap: no screen
 * reader goes past it either. */
export function UnderPage({
  covered,
  children,
}: {
  covered: boolean
  children: ReactNode
}) {
  // The TV's routes draw nothing, and `TvShell` hides its own page.
  if (Platform.isTV) return children
  return (
    <View
      testID="pages"
      style={StyleSheet.absoluteFill}
      importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={covered}
    >
      {children}
    </View>
  )
}

/** Her shell on the phone (#2170): the bar under her pages. The TV's is
 * `TvShell`. */
export function ShellLayout() {
  const routes = use(Routes)
  const chrome = routes?.chrome
  const covered = !!routes?.inShell && !!routes.transient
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
        <UnderPage covered={covered}>
          <PageStack />
        </UnderPage>
        {covered && <Transient>{routes?.transient}</Transient>}
      </View>
      {chrome?.tabs}
    </>
  )
}
