import { ConnectPhoneView } from './connect-phone'
import { framed, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { QR } from './story-you'

// Conectar celular on the TV (#3035): the QR a phone reads once, and the
// phones the TV remembers. The phone's side is Controlar TV.

export default {
  title: 'Screens/Conectar celular',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const INVITE = { code: 'KTMZQPWX', qr: QR }
const REMOTES = [
  { id: 'a1', name: 'Celular de Iara', connected: true },
  { id: 'b2', name: 'Celular de Bruno', connected: false },
]

function Page(props: Partial<Parameters<typeof ConnectPhoneView>[0]>) {
  return (
    <ScreenFrame television tab="you">
      <ConnectPhoneView
        invite={INVITE}
        forget={press}
        back={press}
        {...props}
      />
    </ScreenFrame>
  )
}

export const First = { ...tv, render: () => <Page /> }

export const Remembered = { ...tv, render: () => <Page remotes={REMOTES} /> }

export const Connecting = {
  ...tv,
  render: () => <Page invite={undefined} remotes={REMOTES} />,
}
