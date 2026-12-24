import { Text } from 'react-native'
import { body } from './cinema'
import { PageTitle } from './page-parts'
import { QrFirst } from './qr-first'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { QR } from './story-you'

// The QR that comes before its code (#3034), on the phone and the TV: the
// code is on the page only while "Não consigo ler o QR" is open.

export default {
  title: 'Pieces/QR primeiro',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const CODE = 'KTMZQPWX'

function Page({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} center>
      <PageTitle>Conectar à Casa</PageTitle>
      <QrFirst
        television={television}
        qr={QR}
        label="QR para conectar à Casa"
        code={CODE}
        codeHelp="Abra finder.temestudo.cloud/tv e digite este código:"
        preferred
      >
        <Text className={body}>Leia o QR com a câmera do celular.</Text>
      </QrFirst>
    </ScreenFrame>
  )
}

type Play = {
  canvasElement: HTMLElement
  canvas: {
    getByRole: (role: string, options: { name: string }) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Neither the code nor its spelled-out name is in the page, attributes
 * included. */
function expectNoCode(page: HTMLElement) {
  const html = page.innerHTML
  if (html.includes(CODE) || html.includes(CODE.split('').join(' ')))
    throw new Error('The code is on the page before it is asked for.')
}

async function reveal({ canvasElement, canvas, userEvent }: Play) {
  canvas.getByRole('img', { name: 'QR para conectar à Casa' })
  expectNoCode(canvasElement)
  const link = canvas.getByRole('button', { name: 'Não consigo ler o QR' })
  await userEvent.click(link)
  await canvas.findByText(CODE)
  // The TV's focus stays on what was pressed.
  if (!link.isConnected) throw new Error('The link left with the focus.')
}

export const Phone = {
  ...phone,
  render: () => <Page television={false} />,
}

export const PhoneCode = { ...Phone, play: reveal }

export const TV = { ...tv, render: () => <Page television /> }

export const TVCode = { ...TV, play: reveal }
