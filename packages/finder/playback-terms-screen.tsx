import { useCallback, useRef, useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { alert, body, heading } from './cinema'
import type { PlaybackTerms } from './client'

// The Termos de reprodução (#2611) on the phone and the TV: the first play of
// a profile that has not accepted them opens this screen in place of the
// player. Aceito records them and the same play starts; Agora não, or the
// remote's and the phone's back, return with nothing played. On the TV the
// focus starts on Aceito, and the two choices sit side by side for the D-pad.

const FAILED = 'Não foi possível registrar o aceite. Tente de novo.'

type Asking = {
  /** The play, as the native player takes it. */
  body: string
  person: string
  household: string
  terms: PlaybackTerms
}

/** The terms the Casa's profiles still have to accept (`known`, from the
 * profiles' answer), and `watch`, which opens the player or else asks them
 * first. Accepting records them and opens the same play. */
export function usePlaybackTerms(
  open: (body: string) => void,
  record: (household: string, person: string, version: number) => Promise<void>,
) {
  const terms = useRef<PlaybackTerms | undefined>(undefined)
  const [asking, setAsking] = useState<Asking>()
  const known = useCallback((next?: PlaybackTerms) => {
    terms.current = next
  }, [])
  const watch = useCallback(
    (body: string) => {
      const { chooser, household } = JSON.parse(body) as {
        chooser?: string
        household?: string
      }
      const current = terms.current
      if (!current || !chooser || !household) return open(body)
      if (!current.pending.includes(chooser)) return open(body)
      setAsking({ body, person: chooser, household, terms: current })
    },
    [open],
  )
  const accept = async () => {
    if (!asking) return
    const { body, person, household, terms: shown } = asking
    await record(household, person, shown.version)
    const pending = shown.pending.filter((p) => p !== person)
    terms.current = pending.length ? { ...shown, pending } : undefined
    setAsking(undefined)
    open(body)
  }
  return { known, watch, asking, accept, decline: () => setAsking(undefined) }
}

export function PlaybackTermsScreen({
  terms,
  name,
  tv,
  accept,
  decline,
}: {
  terms: PlaybackTerms
  /** The profile that plays. */
  name: string
  tv: boolean
  /** Records the version shown; rejects when it could not. */
  accept: () => Promise<void>
  decline: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const agree = () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    accept().catch(() => {
      setFailed(true)
      setBusy(false)
    })
  }
  return (
    <Modal visible onRequestClose={decline}>
      <ScrollView
        className="bg-sunken"
        contentContainerClassName={tv ? 'p-12 gap-4' : 'p-7 gap-3.5'}
      >
        <Text className={heading} accessibilityRole="header">
          {terms.title}
        </Text>
        <Text className={body}>Perfil: {name}</Text>
        {terms.text.map((line) => (
          <Text key={line} className={body}>
            {line}
          </Text>
        ))}
        {failed && (
          <Text className={alert} accessibilityRole="alert">
            {FAILED}
          </Text>
        )}
        <View className="flex-row flex-wrap gap-3">
          <Choice primary preferred={tv} onPress={agree}>
            <Text className={label}>{busy ? 'Registrando…' : 'Aceito'}</Text>
          </Choice>
          <Choice onPress={decline}>
            <Text className={label}>Agora não</Text>
          </Choice>
        </View>
      </ScrollView>
    </Modal>
  )
}
