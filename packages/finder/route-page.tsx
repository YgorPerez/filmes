import { Slot, Stack } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import { use, type ReactNode } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { PhonePage, Routes } from './phone-page'
import { TAB_ROUTE_NAMES } from './routes'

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
  const routes = use(Routes)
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
