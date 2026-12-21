import { useRef, useState } from 'react'
import { NativeModules, Text, TextInput, View } from 'react-native'
import { Choice, label, link as linkText } from './access'
import { alert, body } from './cinema'
import { suppliedReport, type SuppliedCheck } from './supplied-media'
import { theme } from './theme'

// Usar arquivo ou link próprio on the phone's title page (#2581, spec #2567),
// as the web's (#2569): a video file of this phone, through the system's
// picker, or an authorized https link plays in a native player of its own.
// That player sends nothing to the Finder, and the check it answers carries
// the outcome, never the link. Closing the picker changes nothing. The TV
// does not offer it: typing a signed link with a remote is not its flow.

const device: {
  /** A file of this phone when `link` is null. Answers the check as JSON,
   * `invalid` for a link that is not https or carries a user or password
   * (the app checks it: React Native's URL does not parse), or null when she
   * closed the picker. */
  playSupplied(link: string | null): Promise<string | null>
} = NativeModules.FinderDevice

const INVALID = 'invalid'
const LABEL = 'Usar arquivo ou link próprio'
type Said = { ok: boolean; message: string }

export function SuppliedChoice() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [said, setSaid] = useState<Said>()
  const busy = useRef(false)
  async function play(link: string | null) {
    if (busy.current) return
    busy.current = true
    setSaid(undefined)
    const answer = await device.playSupplied(link).catch(() => null)
    busy.current = false
    if (answer === INVALID)
      setSaid({
        ok: false,
        message: 'Cole um link https://, sem usuário nem senha.',
      })
    else if (answer)
      setSaid(suppliedReport(JSON.parse(answer) as SuppliedCheck, 'app'))
  }
  const submit = () => void play(text.trim())
  if (!open)
    return (
      <Choice quiet expanded={false} onPress={() => setOpen(true)}>
        <Text className={linkText}>{LABEL}</Text>
      </Choice>
    )
  return (
    <View accessibilityLabel={LABEL} className="gap-2">
      <Choice quiet expanded onPress={() => setOpen(false)}>
        <Text className={linkText}>{LABEL}</Text>
      </Choice>
      <Text className={body}>
        Um arquivo deste aparelho ou um link https que você pode acessar. Ele
        toca só aqui: o Finder não guarda nem envia o arquivo ou o link.
      </Text>
      <Choice onPress={() => void play(null)}>
        <Text className={label}>Escolher arquivo deste aparelho</Text>
      </Choice>
      <TextInput
        accessibilityLabel="Link HTTPS do vídeo"
        placeholder="https://"
        placeholderTextColorClassName="accent-fg-2"
        selectionColorClassName="accent-brand-ink"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        value={text}
        onChangeText={setText}
        returnKeyType="go"
        onSubmitEditing={() => submit()}
        className={label + ' bg-sunken border-line-strong'}
        style={{
          minHeight: 52,
          padding: 12,
          borderWidth: 1,
          borderRadius: theme.radius.md,
          alignSelf: 'stretch',
        }}
      />
      <Choice onPress={() => submit()}>
        <Text className={label}>Abrir link</Text>
      </Choice>
      {said && (
        <Text
          accessibilityRole={said.ok ? undefined : 'alert'}
          accessibilityLiveRegion="polite"
          className={said.ok ? body : alert}
        >
          {said.message}
        </Text>
      )}
    </View>
  )
}
