import { InvitationScreen } from './invitation-screen'
import type { GuestResponse, Invitation } from './invitation'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// The convite on the phone and the TV (#2723): the guest types the Código of
// the Cartaz to enter one Sessão, with no Conta. It opens over whatever page
// is behind it, so it has no path. The variants show the next step, once
// the Link da Sessão is read: who she is among the Presentes.

export default {
  title: 'Screens/Convite',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const PATH = '/participar?sessao=s-1222&chave=' + 'x'.repeat(43)

const WHO: Invitation = {
  path: PATH,
  step: '',
  names: [
    { person: 'iara', name: 'Iara' },
    { person: 'teo', name: 'Teo' },
    { person: 'ana', name: 'Ana' },
  ],
  films: [],
  version: 1,
}

const send = async (): Promise<GuestResponse> => ({ view: WHO })

function Convite({
  television,
  initial = '',
}: {
  television: boolean
  initial?: string
}) {
  return (
    <ScreenFrame television={television}>
      <InvitationScreen
        initial={initial}
        origin="https://finder.temestudo.cloud"
        send={send}
        tv={television}
        posterWidth={television ? 180 : 150}
        report={() => undefined}
        exit={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Convite television={false} /> }

export const TV = { ...tv, render: () => <Convite television /> }

export const PhoneWho = {
  ...phone,
  render: () => <Convite television={false} initial={PATH} />,
}

export const TVWho = {
  ...tv,
  render: () => <Convite television initial={PATH} />,
}
