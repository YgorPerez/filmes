import { useState } from 'react'
import { ConnectPhoneView } from './connect-phone'
import { framed, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { QR } from './story-qr'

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

/** The QR has nothing to press, so the TV's focus never stops on it. */
export const First = {
  ...tv,
  render: () => <Page />,
  play: () => {
    const qr = '[aria-label="QR para conectar o celular"]'
    const picture = document.querySelector<HTMLElement>(qr)
    if (!picture) throw new Error('No QR')
    if (picture.tabIndex >= 0) throw new Error('The QR takes the focus')
  },
}

export const Remembered = { ...tv, render: () => <Page remotes={REMOTES} /> }

type Play = {
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
    queryByText: (text: string) => HTMLElement | null
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Someone spent the code: another takes its place, hidden, and the focus
 * stays on the link. */
function Spent() {
  const [code, setCode] = useState(INVITE.code)
  return (
    <Page
      invite={{ ...INVITE, code }}
      remotes={REMOTES}
      forget={() => setCode('BCDFGHJK')}
    />
  )
}
export const NewCode = {
  ...tv,
  render: () => <Spent />,
  play: async ({ canvas, userEvent }: Play) => {
    const link = canvas.getByText('Não consigo ler o QR')
    await userEvent.click(link)
    await canvas.findByText(INVITE.code)
    const focused = document.activeElement
    canvas.getByText('Celular de Iara · conectado · Remover').click()
    await new Promise(requestAnimationFrame)
    if (canvas.queryByText(INVITE.code) || canvas.queryByText('BCDFGHJK'))
      throw new Error('The next code is on the page before it is asked for.')
    if (!link.isConnected || document.activeElement !== focused)
      throw new Error('The focus left the link of the code.')
  },
}

export const Connecting = {
  ...tv,
  render: () => <Page invite={undefined} remotes={REMOTES} />,
}
