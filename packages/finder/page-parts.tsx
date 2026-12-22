// The parts every page of the phone and TV app shares (#2804): the way back,
// the title, a section's title and a list's row, on React Native Reusables'
// Button and Text (ADR 0016). The site's are `screen-header.tsx`,
// `panel.tsx` and `link-list.tsx`.
import type { ReactNode, Ref } from 'react'
import { View } from 'react-native'
import type { ViewNode } from './native-refs'
import { cn } from './cn'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** The way back, first on the page, above its title: "‹ Você". `label` names
 * the page it goes to; without one it says Voltar. */
export function BackLink({
  label = 'Voltar',
  onPress,
  preferred = false,
}: {
  label?: string
  onPress: () => void
  /** The TV's focus lands here when the page opens. */
  preferred?: boolean
}) {
  return (
    <Button
      variant="quiet"
      focusable
      hasTVPreferredFocus={preferred}
      accessibilityLabel={
        label.startsWith('Voltar') ? label : 'Voltar para ' + label
      }
      onPress={onPress}
      className="self-start"
    >
      <Text className="text-brand-ink">‹ {label}</Text>
    </Button>
  )
}

/** The page's one title, in the narrow display. `alert` reads it out when it
 * says the page failed. */
export function PageTitle({
  children,
  alert = false,
}: {
  children: ReactNode
  alert?: boolean
}) {
  return (
    <Text variant="display" role={alert ? 'alert' : 'heading'}>
      {children}
    </Text>
  )
}

/** The title of a part of the page, or of a sheet over it. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text variant="h2">{children}</Text>
}

/** A row that opens a page: its name, a line under it and the arrow. One
 * that opens in place (`expanded`) points down, and up while open. A
 * button's words are centred; a row's start at the left. */
export function ListRow({
  ref,
  title,
  detail,
  leading,
  onPress,
  selected,
  expanded,
  preferred = false,
  accessibilityLabel,
  testID,
}: {
  ref?: Ref<ViewNode>
  title: string
  detail?: string | null
  /** A picture before the words: an Avatar, a small cover. */
  leading?: ReactNode
  onPress: () => void
  selected?: boolean
  /** Whether what it opens in place is open; none for a row that opens a
   * page. */
  expanded?: boolean
  /** The TV's focus lands here when the page opens. */
  preferred?: boolean
  accessibilityLabel?: string
  testID?: string
}) {
  return (
    <Button
      ref={ref}
      size="row"
      focusable
      selected={selected}
      hasTVPreferredFocus={preferred}
      accessibilityLabel={
        accessibilityLabel ?? (detail ? `${title}, ${detail}` : title)
      }
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      testID={testID}
    >
      <View className="flex-row items-center gap-3">
        {leading}
        <View className="flex-1 gap-0.5">
          <Text>{title}</Text>
          {detail && <Text className="text-body-m text-fg-2">{detail}</Text>}
        </View>
        <Text
          accessible={false}
          className={cn(
            'text-title-m text-fg-2',
            expanded === true && 'rotate-180',
          )}
        >
          {expanded === undefined ? '›' : '⌄'}
        </Text>
      </View>
    </Button>
  )
}
