import { createContext, useContext, type ReactNode } from 'react'
import { PortalHost } from '@rn-primitives/portal'
import { StatusBar, View } from 'react-native'
import { ScopedVariables } from 'uniwind'
import { light, lightVariables, theme } from './theme'
import { pagePadding } from './viewport'
import { useInsets } from './viewport-root'

const Colors = createContext(theme.color)
const darkVariables = {}

export function Palette({
  children,
  dark,
  tabBar = false,
}: {
  children: ReactNode
  dark: boolean
  /** The phone's tab bar is on the screen, down to its edge. */
  tabBar?: boolean
}) {
  const insets = useInsets()
  return (
    <Colors.Provider value={dark ? theme.color : light}>
      <ScopedVariables variables={dark ? darkVariables : lightVariables}>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        <View className="flex-1 bg-canvas" style={pagePadding(insets, tabBar)}>
          {children}
          {/* Where React Native Reusables' portaled pieces open (#2748):
           * the app root's last child, inside the screen's palette. */}
          <PortalHost />
        </View>
      </ScopedVariables>
    </Colors.Provider>
  )
}

export const useColors = () => useContext(Colors)
