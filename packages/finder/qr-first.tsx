import { use, useRef, useState, type ReactNode, type Ref } from 'react'
import { Text, View } from 'react-native'
import { Image } from './image'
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
  ref,
  onFocus,
}: {
  television: boolean
  link?: string
  code: string
  /** What to do with the code, said with it. */
  help: string
  /** The TV's focus starts on the link. */
  preferred?: boolean
  ref?: Ref<ViewNode>
  onFocus?: () => void
}) {
  // By its code: another one starts hidden, and the link stays where the TV's
  // focus may be.
  const [shown, show] = useState<string>()
  const revealed = shown === code
  return (
    <>
      {/* It stays once open, so the TV's focus has where to be. */}
      <Choice
        ref={ref}
        quiet
        preferred={preferred}
        expanded={revealed}
        onFocus={onFocus}
        onPress={() => show(revealed ? undefined : code)}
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
  link,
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
  /** The link that shows the code. */
  link?: Ref<ViewNode>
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
        // Android gives the TV's focus to what is `accessible`, and the QR
        // has nothing to press (#3769): there it is only read out.
        accessible={!television}
        importantForAccessibility="yes"
        accessibilityLabel={label}
        className="self-center"
        style={{ width: size, height: size }}
      />
      <View className={television ? 'flex-1 gap-4' : 'gap-4'}>
        {children}
        <HiddenCode
          ref={link}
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
