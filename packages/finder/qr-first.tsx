import { use, useRef, useState, type ReactNode } from 'react'
import { Image, Text, View } from 'react-native'
import { Choice, label as choiceLabel } from './access'
import { body, codeStyle } from './cinema'
import type { ViewNode } from './native-refs'
import { PageFrameContext } from './use-landing'

/** A code out of sight until its link is pressed: in no element and no
 * accessible name before that. */
export function HiddenCode({
  television,
  link = 'Não consigo ler o QR',
  code,
  help,
  preferred = false,
  onFocus,
}: {
  television: boolean
  link?: string
  code: string
  /** What to do with the code, said with it. */
  help: string
  /** The TV's focus starts on the link. */
  preferred?: boolean
  onFocus?: () => void
}) {
  const [revealed, setRevealed] = useState(false)
  return (
    <>
      {/* It stays once open, so the TV's focus has where to be. */}
      <Choice
        quiet
        preferred={preferred}
        expanded={revealed}
        onFocus={onFocus}
        onPress={() => setRevealed(!revealed)}
      >
        <Text className={choiceLabel}>{link}</Text>
      </Choice>
      {revealed && (
        <View accessibilityLiveRegion="polite" className="gap-2">
          <Text className={body}>{help}</Text>
          <Text
            selectable={!television}
            className={codeStyle}
            style={{ letterSpacing: 3 }}
          >
            {code}
          </Text>
        </View>
      )}
    </>
  )
}

// The QR first, its code behind "Não consigo ler o QR" (#3034).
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
  const frame = use(PageFrameContext)
  const whole = useRef<ViewNode>(null)
  const size = television ? 280 : 240
  return (
    <View
      ref={whole}
      className={television ? 'flex-row items-center gap-8' : 'gap-4'}
    >
      <Image
        source={{ uri: qr }}
        accessible
        accessibilityLabel={label}
        className="self-center"
        style={{ width: size, height: size }}
      />
      <View className={television ? 'flex-1 gap-4' : 'gap-4'}>
        {children}
        <HiddenCode
          television={television}
          code={code}
          help={codeHelp}
          preferred={preferred}
          // The TV scrolls to the link alone, which would cut a QR lower on
          // the page.
          onFocus={() => {
            if (television && whole.current) frame?.bring(whole.current)
          }}
        />
      </View>
    </View>
  )
}
