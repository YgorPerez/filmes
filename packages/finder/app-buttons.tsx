// The buttons more than one page shows.
import { Text } from 'react-native'
import { Choice, label } from './access'
import { device, network, request, home } from './app-device'
import { Disconnect } from './disconnect'
import { type Pages } from './use-app'

export function button(text: string, action: () => void) {
  return (
    <Choice onPress={action}>
      <Text className={label}>{text}</Text>
    </Choice>
  )
}

/** Leaves this device's account. */
export function signOut(
  {
    open,
    lastShelf,
    setPlayback,
  }: Pick<Pages['device'], 'open' | 'lastShelf' | 'setPlayback'>,
  person?: string,
  row = false,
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
      row={row}
    />
  )
}
