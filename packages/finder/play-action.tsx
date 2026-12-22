import { Text, View } from 'react-native'
import { CHOICE_LABEL } from './choice-look'
import { useColors } from './palette'

// The play action's face on the phone and the TV (#2719, spec #2709 D10): a
// filled play triangle before the words, on the screen's one velvet, as the
// web's title page, home hero and Continuar draw it. The app has no SVG, so
// the triangle is a View's borders: 22px tall, in the words' colour.

const GLYPH = 22

function PlayGlyph() {
  const color = useColors()
  return (
    <View
      accessible={false}
      style={{
        width: 0,
        height: 0,
        marginLeft: 2,
        borderLeftWidth: Math.round(GLYPH * 0.82),
        borderLeftColor: color.onBrand,
        borderTopWidth: GLYPH / 2,
        borderBottomWidth: GLYPH / 2,
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
      }}
    />
  )
}

/** The words of a play action, after its filled play icon; it goes inside
 * the screen's primary choice. */
export function PlayLabel({ children }: { children: string }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <PlayGlyph />
      <Text className={CHOICE_LABEL.primary}>{children}</Text>
    </View>
  )
}
