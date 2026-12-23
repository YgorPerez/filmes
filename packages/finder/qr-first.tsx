import { useState, type ReactNode } from 'react'
import { Image, Text, View } from 'react-native'
import { Choice, label as choiceLabel } from './access'
import { body, codeStyle } from './cinema'

// The QR first, its code behind "Não consigo ler o QR" (#3034). The code is
// in no element and no accessible name before the link is pressed.
export function QrFirst({
  television,
  qr,
  label,
  code,
  codeHelp,
  preferred = false,
  children,
}: {
  television: boolean
  /** The QR's picture, as `Image` takes it. */
  qr: string
  /** Names the picture: what the QR is for, never its address or code. */
  label: string
  code: string
  /** What to do with the code, said with it. */
  codeHelp: string
  /** The TV's focus starts on the link. */
  preferred?: boolean
  /** What to do with the QR, and any other way in. */
  children?: ReactNode
}) {
  const [revealed, setRevealed] = useState(false)
  const size = television ? 280 : 240
  return (
    <View className={television ? 'flex-row items-center gap-8' : 'gap-4'}>
      <Image
        source={{ uri: qr }}
        accessible
        accessibilityLabel={label}
        className="self-center"
        style={{ width: size, height: size }}
      />
      <View className={television ? 'flex-1 gap-4' : 'gap-4'}>
        {children}
        {/* It stays once open, so the TV's focus has where to be. */}
        <Choice
          quiet
          preferred={preferred}
          expanded={revealed}
          onPress={() => setRevealed(!revealed)}
        >
          <Text className={choiceLabel}>Não consigo ler o QR</Text>
        </Choice>
        {revealed && (
          <View accessibilityLiveRegion="polite" className="gap-2">
            <Text className={body}>{codeHelp}</Text>
            <Text
              selectable={!television}
              className={codeStyle}
              style={{ letterSpacing: 3 }}
            >
              {code}
            </Text>
          </View>
        )}
      </View>
    </View>
  )
}
