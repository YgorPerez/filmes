import type { ReactNode } from 'react'
import { View, Text } from 'react-native'

export function ShelfFrame({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      {children}
    </View>
  )
}

export function Identity({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, gap: 8 }}>{children}</View>
}

export function Title({ children }: { as: 'h1' | 'h2'; children: string }) {
  return (
    <Text
      accessibilityRole="header"
      style={{ fontSize: 28, fontWeight: 'bold', color: 'white' }}
    >
      {children}
    </Text>
  )
}

export function Original({ children }: { children: string }) {
  return <Text style={{ color: '#d8ccd0' }}>{children}</Text>
}

export function Facts({
  children,
  badge,
}: {
  children: string
  badge: ReactNode
}) {
  return (
    <>
      <Original>{children}</Original>
      {badge}
    </>
  )
}
