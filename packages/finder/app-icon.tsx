// The design system's icons on the phone and the TV: the site's paths
// (`frontend/src/ui/ds/icons.tsx`), which `finder-assets.ts` draws into the
// APK in white, in the words' ink.
import { View } from 'react-native'
import { Image } from './image'
import { asset } from './asset'
import { cn } from './cn'
import { useColors } from './palette'
import { Button } from './ui/button'
import { Text } from './ui/text'

export type AppIcon =
  | 'back'
  | 'check'
  | 'close'
  | 'eyeCheck'
  | 'film'
  | 'heart'
  | 'more'
  | 'people'
  | 'undo'
  | 'you'

/** One of them, 24px unless `className` says; the words or the button around
 * it name it. */
export function Icon({
  name,
  color,
  className,
}: {
  name: AppIcon
  /** The words' ink when absent. */
  color?: string
  className?: string
}) {
  const { fg } = useColors()
  return (
    <Image
      accessible={false}
      source={asset(name)}
      tintColor={color ?? fg}
      className={cn('size-6', className)}
    />
  )
}

/** Where a button stands on its line, so that what it draws, and not its
 * 44px target, meets the margin. */
const EDGES = {
  back: { button: 'mr-[-8px] ml-[-15px]', drawing: 'mr-3' },
  help: { button: 'mr-[-11px]', drawing: undefined },
  more: { button: 'mr-[-17px]', drawing: undefined },
}

/** An icon alone on a 44px target. */
export function IconButton({
  icon,
  label,
  expanded,
  atEdge,
  onPress,
}: {
  icon: keyof typeof EDGES | 'close'
  label: string
  expanded?: boolean
  /** The first or the last of its line. */
  atEdge?: boolean
  onPress: () => void
}) {
  const edge =
    icon !== 'close' && (atEdge ?? icon === 'back') ? EDGES[icon] : undefined
  return (
    <Button
      variant="quiet"
      size="chip"
      focusable
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      onPress={onPress}
      className={cn('shrink-0 px-0', edge?.button)}
    >
      <View className={edge?.drawing}>
        {icon === 'help' ? <Help /> : <Icon name={icon} />}
      </View>
    </Button>
  )
}

/** The site's "?" in its ring. */
const Help = () => (
  <View className="size-7 items-center justify-center rounded-full border border-line-strong">
    <Text variant="control" maxFontSizeMultiplier={1.2}>
      ?
    </Text>
  </View>
)
