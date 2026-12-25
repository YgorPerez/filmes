import type { ReactNode } from 'react'
import { PageTitle, SectionTitle } from './page-parts'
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

/** It takes the row's room, however short its words are. */
export function Identity({
  children,
  testID,
}: {
  children: ReactNode
  testID?: string
}) {
  return (
    <View testID={testID} style={{ flex: 1, gap: 7 }}>
      {children}
    </View>
  )
}

export function Title({ as, children }: { as: 'h1' | 'h2'; children: string }) {
  const Heading = as === 'h1' ? PageTitle : SectionTitle
  return <Heading>{children}</Heading>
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
