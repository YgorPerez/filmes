// The parts every page of the phone and TV app shares (#2804): the way back,
// the title, a section's title and a list's row, on React Native Reusables'
// Button and Text (ADR 0016). The site's are `screen-header.tsx`,
// `panel.tsx` and `link-list.tsx`.
import { Children, isValidElement, type ReactNode, type Ref } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { Chevron } from './mark-glyph'
import type { ViewNode } from './native-refs'
import { cn } from './cn'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { Stars } from './star-scale'
import { starsLabel } from './stars'
import { useLanding } from './use-landing'
import { NATIVE_RING } from './focus-ring'

/** How wide running text goes, about 65 letters of `body-l`, however wide its
 * page is (DESIGN.md, Layout). On the text's own box: react-native-web gives
 * a text of a set number of lines another limit. */
export const READING = 'max-w-[640px]'

/** The way back, first on the page, above its title: "‹ Você". `label` names
 * the page it goes to; without one it says Voltar. */
export function BackLink({
  label = 'Voltar',
  onPress,
  preferred = true,
}: {
  label?: string
  onPress: () => void
  /** The TV's focus lands here when the page opens, unless the page has a
   * better place for it: one piece of a page is preferred, never two
   * (#2884). */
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

/** What a row ends on: the arrow, which turns while open, or its mark. */
function RowMark({ mark, expanded }: { mark?: '×' | '+'; expanded?: boolean }) {
  if (mark === undefined)
    return (
      <Chevron
        to={expanded === undefined ? 'right' : expanded ? 'up' : 'down'}
      />
    )
  return (
    <Text accessible={false} className="text-title-m text-fg-2">
      {mark}
    </Text>
  )
}

/** A row that opens a page: its name, a line under it and the arrow. One
 * that opens in place (`expanded`) points down, and up while open. A
 * button's words are centred; a row's start at the left. */
export function ListRow({
  ref,
  title,
  detail,
  under,
  rating,
  aside,
  leading,
  onPress,
  selected,
  expanded,
  mark,
  preferred = false,
  accessibilityLabel,
  testID,
}: {
  ref?: Ref<ViewNode>
  title: string
  detail?: string | null
  /** One more line, under it. */
  under?: ReactNode
  /** Her Nota, 1 to 10, in stars under the name. */
  rating?: number
  /** A short value at the right, before the arrow: a version. */
  aside?: string
  /** A picture before the words: an Avatar, a small cover. */
  leading?: ReactNode
  onPress: () => void
  selected?: boolean
  /** Whether what it opens in place is open; none for a row that opens a
   * page. */
  expanded?: boolean
  /** The arrow's place, for a row that acts at once: "×" takes it off, "+"
   * puts it in. Its name says so in `accessibilityLabel`. */
  mark?: '×' | '+'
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
        accessibilityLabel ??
        [title, rating !== undefined && starsLabel(rating), detail, aside]
          .filter(Boolean)
          .join(', ')
      }
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      testID={testID}
    >
      <View className="flex-row items-center gap-3">
        {leading}
        <View className="flex-1 gap-0.5">
          <Text>{title}</Text>
          {rating !== undefined && <Stars rating={rating} />}
          {!!detail && <Text className="text-body-m text-fg-2">{detail}</Text>}
          {under}
        </View>
        {aside && <Text className="text-body-m text-fg-2">{aside}</Text>}
        <RowMark mark={mark} expanded={expanded} />
      </View>
    </Button>
  )
}

/** Rows as one block, a line between them, as the site's `LinkList`
 * (#2947). A row's box gives back the 3px of its focus ring, which the block
 * takes in here, so the ring stays whole inside it. */
export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <View className="overflow-hidden rounded-md border border-line bg-raised">
      {Children.toArray(children).map((row, index) => (
        <View
          // The row's own key: a list that reorders keeps what it has open.
          key={isValidElement(row) ? row.key : index}
          className={cn('p-[3px]', index > 0 && 'border-t border-line')}
        >
          {row}
        </View>
      ))}
    </View>
  )
}

/** Words the TV's remote stops on, so that she can scroll to them: the
 * Button's ring and nothing to press (#2884). Off the TV it is a plain box
 * of the same size. */
export function ReadingRow({
  ref,
  children,
  className,
  preferred = false,
  television = Platform.isTV,
  accessible = true,
  accessibilityLabel,
}: {
  ref?: Ref<ViewNode>
  children: ReactNode
  className?: string
  /** The TV's focus lands here once it shows. */
  preferred?: boolean
  television?: boolean
  /** The phone's screen reader takes it as one stop. */
  accessible?: boolean
  accessibilityLabel?: string
}) {
  const [node, land] = useLanding(television && preferred, ref)
  const look = cn('rounded-md border-[3px] border-transparent', className)
  if (!television)
    return (
      <View
        accessible={accessible}
        accessibilityLabel={accessibilityLabel}
        className={look}
      >
        {children}
      </View>
    )
  return (
    <Pressable
      ref={node}
      onFocus={land}
      focusable
      accessibilityLabel={accessibilityLabel}
      hasTVPreferredFocus={preferred}
      className={cn(look, 'focus:border-fg', NATIVE_RING)}
    >
      {children}
    </Pressable>
  )
}
