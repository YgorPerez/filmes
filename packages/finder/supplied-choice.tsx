import { useRef, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { FinderDevice } from './device'
import { Choice, link as linkText } from './access'
import { alert, body } from './cinema'
import { suppliedReport, type SuppliedCheck } from './supplied-media'
import { TextField } from './text-field'
import { Text as Words } from './ui/text'

// Usar arquivo ou link próprio on the phone (#2581, spec #2567), on a film's
// page and in the sheet of each episode (#2977), as the web's (#2569): a video file of this phone, through the system's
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
} = FinderDevice

const INVALID = 'invalid'
const LABEL = 'Usar arquivo ou link próprio'
type Said = { ok: boolean; message: string }

export function SuppliedChoice({
  inSheet = false,
}: {
  /** One of the actions of the page's ⋯ or of an episode's sheet, in the
   * outline of the others. */
  inSheet?: boolean
}) {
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
  const words = inSheet ? undefined : linkText
  if (!open)
    return (
      <Choice quiet={!inSheet} expanded={false} onPress={() => setOpen(true)}>
        <Words className={words}>{LABEL}</Words>
      </Choice>
    )
  return (
    <View accessibilityLabel={LABEL} className="w-full gap-2">
      <Choice quiet={!inSheet} expanded onPress={() => setOpen(false)}>
        <Words className={words}>{LABEL}</Words>
      </Choice>
      <Text className={body}>
        Um arquivo deste aparelho ou um link https que você pode acessar. Ele
        toca só aqui: o Finder não guarda nem envia o arquivo ou o link.
      </Text>
      <Choice onPress={() => void play(null)}>
        <Words>Escolher arquivo deste aparelho</Words>
      </Choice>
      <TextField
        label="Link HTTPS do vídeo"
        television={Platform.isTV}
        placeholder="https://"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        value={text}
        onChangeText={setText}
        returnKeyType="go"
        onSubmitEditing={() => submit()}
      />
      <Choice onPress={() => submit()}>
        <Words>Abrir link</Words>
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
