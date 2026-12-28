// The remote of the whole TV (#3145) on the phone, drawn: what it says
// outside Finder, the setup with Google's code, off and removal.
import { useState } from 'react'
import { View } from 'react-native'
import { PageTitle } from './page-parts'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Text } from './ui/text'
import { googleCode, wholeTvNote, type WholeTvState } from './whole-tv'

/** Under what Finder shows of the TV, or in its place while it is closed. */
export function WholeTvPart({
  whole,
  known,
  inFinder,
  setUp,
  turnOff,
  remove,
}: {
  whole: Pick<WholeTvState, 'state' | 'on'>
  /** This phone was set up on the TV. */
  known: boolean
  /** Finder is open on the TV. */
  inFinder: boolean
  setUp: () => void
  turnOff: () => void
  remove: () => void
}) {
  if (!known)
    return (
      <View className="gap-2">
        <Text className="text-fg-2">
          Com o Finder fechado, este controle ainda não comanda a TV.
        </Text>
        <Button onPress={setUp}>
          <Text>Controlar a TV toda</Text>
        </Button>
      </View>
    )
  const { text, again } = wholeTvNote(whole)
  return (
    <View className="gap-2">
      {!inFinder && (
        <Text accessibilityLiveRegion="polite" className="text-fg-2">
          {text}
        </Text>
      )}
      {again && (
        <Button onPress={setUp}>
          <Text>Configurar de novo</Text>
        </Button>
      )}
      {whole.state === 'ready' && whole.on && (
        <Button onPress={turnOff}>
          <Text>Desligar a TV</Text>
        </Button>
      )}
      <Button variant="quiet" onPress={remove}>
        <Text>Parar de controlar a TV toda</Text>
      </Button>
    </View>
  )
}

const FAILED = {
  expired: 'A TV recusou o código ou o tempo dele acabou.',
  away: 'A TV não respondeu. Veja se ela está ligada e no mesmo Wi-Fi do celular.',
}

export function WholeTvSetup({
  setup: { tv, step, nearby },
  choose,
  send,
  again,
  cancel,
}: {
  setup: NonNullable<WholeTvState['setup']>
  choose: (service: string) => void
  send: (code: string) => void
  again: () => void
  cancel: () => void
}) {
  return (
    <View className="gap-4">
      <PageTitle>Controlar a TV toda</PageTitle>
      {step === 'search' && (
        <View className="gap-2">
          <Text className="text-fg-2">
            {`Escolha ${tv.name} na lista. Ela mostra um código do Google, que você digita aqui uma vez só.`}
          </Text>
          {nearby.map((name) => (
            <Button key={name} onPress={() => choose(name)}>
              <Text>{name}</Text>
            </Button>
          ))}
          <Text accessibilityLiveRegion="polite" className="text-fg-2">
            {nearby.length
              ? 'Não está na lista? A TV precisa estar ligada e no mesmo Wi-Fi do celular.'
              : 'Procurando TVs nesta rede… A TV precisa estar ligada e no mesmo Wi-Fi do celular. Fire TV não tem este controle.'}
          </Text>
        </View>
      )}
      {step === 'asking' && (
        <Text accessibilityLiveRegion="polite" className="text-fg-2">
          Pedindo o código à TV…
        </Text>
      )}
      {(step === 'code' || step === 'wrong' || step === 'checking') && (
        <GoogleCode
          wrong={step === 'wrong'}
          busy={step === 'checking'}
          send={send}
        />
      )}
      {(step === 'expired' || step === 'away') && (
        <View className="gap-2">
          <Text accessibilityRole="alert" className="text-fg-2">
            {FAILED[step]}
          </Text>
          <Button onPress={again}>
            <Text>Tentar de novo</Text>
          </Button>
        </View>
      )}
      <Button variant="quiet" onPress={cancel}>
        <Text>Cancelar</Text>
      </Button>
    </View>
  )
}

/** Where she types Google's code, on the remote and in the list of TVs. */
export function GoogleCode({
  words = 'Digite o código de 6 letras e números que está na TV.',
  wrong,
  busy,
  send,
}: {
  words?: string
  wrong: boolean
  busy: boolean
  send: (code: string) => void
}) {
  const [typed, setTyped] = useState('')
  const code = googleCode(typed)
  function submit() {
    if (code === undefined || busy) return
    send(code)
    setTyped('')
  }
  return (
    <View className="gap-2">
      <Text className="text-fg-2">{words}</Text>
      {wrong && (
        <Text accessibilityRole="alert" className="text-fg-2">
          O código não confere. Olhe na TV e digite de novo.
        </Text>
      )}
      <Input
        accessibilityLabel="Código que está na TV"
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={submit}
        maxLength={9}
        returnKeyType="go"
        autoCapitalize="characters"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="no"
      />
      <Button
        variant="primary"
        disabled={code === undefined || busy}
        onPress={submit}
      >
        <Text>{busy ? 'Conferindo…' : 'Confirmar'}</Text>
      </Button>
    </View>
  )
}
