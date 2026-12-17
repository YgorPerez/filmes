import type { ReactNode } from 'react'
import { theme } from './theme'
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
      style={{
        ...theme.text.display,
        color: theme.color.fg,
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
        ...theme.text.bodyL,
        color: theme.color.fg2,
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
