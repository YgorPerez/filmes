// Conectar celular's page (#3035): it asks the TV's connection for a code and
// follows its phones.
import { memo, useEffect, useState } from 'react'
import { DeviceEventEmitter } from 'react-native'
import { device } from './app-device'
import { connectInvite, type ConnectFrame, type Invite } from './connect-invite'
import { ConnectPhoneView } from './connect-phone'
import type { RememberedRemote } from './live'
import { toast } from './toast'
import { type Pages } from './use-app'

const send = (message: object) =>
  device.control('send', JSON.stringify(message))

/** A code to show and the phones as they come and go. */
function useConnectPhone() {
  const [invite, setInvite] = useState<Invite>()
  const [remotes, setRemotes] = useState<RememberedRemote[]>()
  useEffect(() => {
    let known: RememberedRemote[] = []
    const codes = connectInvite({
      ask: () => send({ type: 'invite' }),
      show: setInvite,
      later: (run, ms) => {
        const timer = setTimeout(run, ms)
        return () => clearTimeout(timer)
      },
    })
    function receive(frame: ConnectFrame) {
      codes.receive(frame)
      if (frame.type !== 'opened' && frame.type !== 'remotes') return
      const came = frame.remotes.find(
        (phone) =>
          phone.connected &&
          !known.some((k) => k.id === phone.id && k.connected),
      )
      known = frame.remotes
      setRemotes(known)
      if (came && frame.type === 'remotes') toast(came.name + ' conectado.')
    }
    const frames = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => receive(JSON.parse(data) as ConnectFrame),
    )
    device.control('open', '')
    return () => {
      codes.stop()
      frames.remove()
    }
  }, [])
  return { invite, remotes }
}

export const ConnectPage = memo(function ConnectPage({
  back,
}: Pages['connect']) {
  const { invite, remotes } = useConnectPhone()
  return (
    <ConnectPhoneView
      invite={invite}
      remotes={remotes}
      forget={(remote) => send({ type: 'forget', remote })}
      back={back}
    />
  )
})
