// The buttons more than one page shows.
import { Text } from 'react-native'
import { Choice, label } from './access'
import { device, network, request, home } from './app-device'
import { Disconnect } from './disconnect'
import { type App } from './use-app'

export function button(text: string, action: () => void) {
  return (
    <Choice onPress={action}>
      <Text className={label}>{text}</Text>
    </Choice>
  )
}

/** Leaves this device's account. */
export function signOut(
  { open, lastShelf, setPlayback }: App,
  person?: string,
) {
  function disconnect() {
    void open(async () => {
      await request('sair')
      lastShelf.keep(undefined)
      setPlayback(undefined)
      return home()
    })
  }
  return (
    <Disconnect
      person={person}
      network={network}
      television={device.television}
      disconnect={disconnect}
    />
  )
}

/** Sua Conta (#2102): only a phone signs in as a person; a TV stays the Casa's. */
export function yourAccount({ verifiedPerson, setScreen, screen }: App) {
  if (device.television || verifiedPerson) return null
  return button('Sua Conta', () => setScreen({ kind: 'you', back: screen }))
}
