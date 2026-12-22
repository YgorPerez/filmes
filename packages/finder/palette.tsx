import { createContext, useContext, type ReactNode } from 'react'
import { PortalHost } from '@rn-primitives/portal'
import { View } from 'react-native'
import { ScopedVariables } from 'uniwind'
import { light, lightVariables, theme } from './theme'

const Colors = createContext(theme.color)
const darkVariables = {}

export function Palette({
  children,
  dark,
}: {
  children: ReactNode
  dark: boolean
}) {
  return (
    <Colors.Provider value={dark ? theme.color : light}>
      <ScopedVariables variables={dark ? darkVariables : lightVariables}>
        <View className="flex-1 bg-canvas">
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
