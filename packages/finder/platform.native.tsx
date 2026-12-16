import type { ReactNode } from 'react'
import { View, Text } from 'react-native'

export function ShelfFrame({
  children,
  stacked,
}: {
  children: ReactNode
  stacked?: boolean
}) {
  return (
    <View
      style={{
        flexDirection: stacked ? 'column' : 'row',
        flexWrap: stacked ? 'nowrap' : 'wrap',
        gap: 12,
      }}
    >
      {children}
    </View>
  )
}

export function Identity({ children }: { children: ReactNode }) {
  return <View style={{ flexShrink: 1, gap: 7 }}>{children}</View>
}

export function Title({ children }: { as: 'h1' | 'h2'; children: string }) {
  return (
    <Text
      accessibilityRole="header"
      numberOfLines={2}
      style={{
        fontSize: 32,
        fontFamily: 'archivo-condensed-latin-800',
        color: '#f6eff2',
      }}
    >
      {children}
    </Text>
  )
}

export function Original({ children }: { children: string }) {
  return (
    <Text
      style={{
        color: '#d8ccd0',
        fontSize: 16,
        fontFamily: 'archivo-latin-500',
      }}
    >
      {children}
    </Text>
  )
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
