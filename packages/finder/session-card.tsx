// Sessão de hoje on the top of Início, in the hero's place, and its room while
// Início opens.
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { Button } from './ui/button'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'

function Card({
  tv,
  testID,
  reached,
  children,
}: {
  tv: boolean
  testID: string
  /** The remote came to its button. */
  reached?: () => void
  children: ReactNode
}) {
  return (
    <View
      testID={testID}
      // With its words: Android brings the button alone (#3963).
      scrollSnapAlign={tv ? 'start' : undefined}
      onFocus={reached}
      className={
        (tv ? 'mx-1.5' : 'mx-gutter') + ' gap-2 rounded-md bg-raised p-4'
      }
    >
      {children}
    </View>
  )
}

export function SessionCard({
  title,
  attendees,
  action,
  tv,
  focus,
  reached,
  open,
}: {
  title: string
  attendees: string
  action: string
  tv: boolean
  /** The TV opens on its button. */
  focus: boolean
  reached: () => void
  open: () => void
}) {
  return (
    <Card tv={tv} testID="session-card" reached={reached}>
      <Text accessibilityRole="header" className="text-title-l text-fg">
        {title}
      </Text>
      <Text className="text-body-l text-fg-2">{attendees}</Text>
      <View className={tv ? 'items-start' : undefined}>
        <Button
          variant="primary"
          focusable
          hasTVPreferredFocus={tv && focus}
          onPress={open}
        >
          <Text>{action}</Text>
        </Button>
      </View>
    </Card>
  )
}

export const SessionSkeleton = ({ tv }: { tv: boolean }) => (
  <Card tv={tv} testID="session-skeleton">
    <Skeleton className="rounded-xs" style={{ width: 160, height: 29 }} />
    <Skeleton className="rounded-xs" style={{ width: 200, height: 26 }} />
    <Skeleton
      className="rounded-sm"
      style={{ width: tv ? 190 : '100%', height: 44 }}
    />
  </Card>
)
