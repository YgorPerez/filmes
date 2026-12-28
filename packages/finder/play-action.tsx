import { Text, View } from 'react-native'
import { CHOICE_LABEL } from './choice-look'
import { Choice, label } from './access'
import { startOverLabel } from './title-page'
import { useColors } from './palette'

// The play action's face on the phone and the TV (#2719, spec #2709 D10): a
// filled play triangle before the words, on the screen's one velvet, as the
// web's title page, home hero and Continuar draw it. The app has no SVG, so
// the triangle is a View's borders: 22px tall, in the words' colour.

const GLYPH = 22

/** The filled triangle alone, `size` tall: over an episode's picture too. */
export function PlayGlyph({
  size = GLYPH,
  color,
}: {
  size?: number
  color: string
}) {
  return (
    <View
      accessible={false}
      style={{
        width: 0,
        height: 0,
        marginLeft: 2,
        borderLeftWidth: Math.round(size * 0.82),
        borderLeftColor: color,
        borderTopWidth: size / 2,
        borderBottomWidth: size / 2,
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
      }}
    />
  )
}

/** The words of a play action, after its filled play icon; it goes inside
 * the screen's primary choice, or, `outlined`, inside one of a list's many,
 * smaller and in ink. */
export function PlayLabel({
  children,
  outlined = false,
}: {
  children: string
  outlined?: boolean
}) {
  const color = useColors()
  return (
    <View className="flex-row items-center gap-2.5">
      <PlayGlyph
        size={outlined ? 14 : GLYPH}
        color={outlined ? color.fg : color.onBrand}
      />
      <Text className={CHOICE_LABEL[outlined ? 'secondary' : 'primary']}>
        {children}
      </Text>
    </View>
  )
}

/** The same two choices on a film and on the interrupted episode. */
export function PhonePlay({
  action,
  preferred,
  play,
  restart,
}: {
  action: { label: string; stopped: boolean }
  preferred?: boolean
  play: () => void
  restart: () => void
}) {
  return (
    <View className="gap-2">
      <Choice primary preferred={preferred} onPress={play}>
        <PlayLabel>{action.label}</PlayLabel>
      </Choice>
      {action.stopped && (
        <Choice onPress={restart}>
          <Text className={label}>{startOverLabel}</Text>
        </Choice>
      )}
    </View>
  )
}

/** The play of a title's page on the TV, the first line of its list (#3964):
 * its icon stands over the other lines'. */
export const TvPlay = ({
  preferred,
  press,
  children,
}: {
  preferred: boolean
  press: () => void
  children: string
}) => (
  <Choice primary preferred={preferred} onPress={press}>
    <View className="self-stretch">
      <PlayLabel>{children}</PlayLabel>
    </View>
  </Choice>
)
