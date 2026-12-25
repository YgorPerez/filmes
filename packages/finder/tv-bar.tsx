// The way into the remote (#3037, spec #3034): a slim bar above the phone's
// tabs, while Finder is open on a TV that remembers this phone.
import { Pressable, View } from 'react-native'
import { Image } from './image'
import { asset } from './asset'
import { useColors } from './palette'
import { Separator } from './ui/separator'
import { Text } from './ui/text'

export function TvBar({
  title,
  detail,
  open,
}: {
  title: string
  /** The TV's name, or how many are open. */
  detail: string
  open: () => void
}) {
  const color = useColors()
  return (
    <View className="bg-raised">
      <Separator />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${detail}`}
        onPress={open}
        className="min-h-12 flex-row items-center gap-3 px-gutter active:bg-sunken"
      >
        <Image
          source={asset('connect')}
          tintColor={color.brandInk}
          className="size-6"
        />
        <Text className="text-title-s text-fg">{title}</Text>
        <Text numberOfLines={1} className="flex-1 text-body-m text-fg-2">
          {detail}
        </Text>
        <Text className="text-title-m text-fg-2">›</Text>
      </Pressable>
    </View>
  )
}
