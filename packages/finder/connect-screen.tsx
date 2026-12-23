// Conectar celular's page (#3035): it asks the TV's connection for a code and
// follows its phones.
import { useEffect, useState } from 'react'
import { DeviceEventEmitter } from 'react-native'
import { device } from './app-device'
import { type Screen } from './app-screens'
import { ConnectPhoneView } from './connect-phone'
import type { RememberedRemote } from './live'
import { toast } from './toast'
import { type App } from './use-app'

type Invite = { code: string; qr: string; expiresIn: number }
/** The TV's connection, as the native side tells it (`LiveHost.kt`). */
type Frame =
  | { type: 'opened' | 'remotes'; remotes: RememberedRemote[] }
  | ({ type: 'invite' } & Invite)
  | { type: 'closed' }

const send = (message: object) =>
  device.control('send', JSON.stringify(message))

/** A code to show, asked again when it expires or a phone spends it, and the
 * phones as they come and go. */
function useConnectPhone() {
  const [invite, setInvite] = useState<Invite>()
  const [remotes, setRemotes] = useState<RememberedRemote[]>()
  useEffect(() => {
    let known: RememberedRemote[] = []
    let expiry: ReturnType<typeof setTimeout> | undefined
    const ask = () => send({ type: 'invite' })
    function receive(frame: Frame) {
      switch (frame.type) {
        case 'invite':
          clearTimeout(expiry)
          expiry = setTimeout(ask, frame.expiresIn * 1000)
          return setInvite(frame)
        case 'closed':
          clearTimeout(expiry)
          return setInvite(undefined)
        case 'opened':
        case 'remotes': {
          const came = frame.remotes.find(
            (phone) =>
              phone.connected &&
              !known.some((k) => k.id === phone.id && k.connected),
          )
          known = frame.remotes
          setRemotes(known)
          if (frame.type === 'opened') return ask()
          if (!came) return
          toast(came.name + ' conectado.')
          return ask()
        }
      }
    }
    const frames = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => receive(JSON.parse(data) as Frame),
    )
    device.control('open', '')
    return () => {
      clearTimeout(expiry)
      frames.remove()
    }
  }, [])
  return { invite, remotes }
}

function ConnectPhone({ back }: { back: () => void }) {
  const { invite, remotes } = useConnectPhone()
  return (
    <ConnectPhoneView
      invite={invite}
      remotes={remotes}
      forget={(remote) => send({ type: 'forget', remote })}
      back={back}
    />
  )
}

export function connectPage(
  app: App,
  _screen: Extract<Screen, { kind: 'connect' }>,
) {
  return <ConnectPhone back={app.back} />
}
