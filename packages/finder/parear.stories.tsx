import { PairScreen } from './pair-screen'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { QR } from './story-you'

// Parear on the phone and the TV (#2723): the code to confirm on the site;
// the TV with the QR beside it, the phone with Entrar com Google. Outside
// her shell.

export default {
  title: 'Screens/Parear',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const PAIRING = {
  kind: 'pair' as const,
  code: 'K7M2-QP4X',
  url: 'finder.temestudo.cloud/parear',
}

function Parear({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} center>
      <PairScreen
        pairing={television ? { ...PAIRING, qr: QR } : PAIRING}
        television={television}
        check={press}
        openUrl={press}
        back={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Parear television={false} /> }

export const TV = { ...tv, render: () => <Parear television /> }
