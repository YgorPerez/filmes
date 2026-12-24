import { PairScreen } from './pair-screen'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { QR } from './story-you'

// Parear on the phone and the TV (#2723, #3039): the TV opens on the QR, with
// the password and the code behind a button each; the phone opens the
// browser. Outside her shell.

export default {
  title: 'Screens/Parear',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const CODE = 'KTMZQPWX'

function Parear({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} center>
      <PairScreen
        pairing={{
          kind: 'pair',
          code: CODE,
          url: 'https://finder.temestudo.cloud/tv?codigo=' + CODE,
          ...(television && { qr: QR }),
        }}
        openUrl={press}
        back={press}
        password={press}
      />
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

/** The code, alone or in the pairing's address, is nowhere on the page, in
 * no accessible name either, before `link` is pressed. */
const reveal =
  (link: string) =>
  async ({ canvasElement, canvas, userEvent }: Play) => {
    if (canvasElement.innerHTML.includes(CODE))
      throw new Error('The code is on the page before it is asked for.')
    await userEvent.click(canvas.getByRole('button', { name: link }))
    await canvas.findByText(CODE)
  }

export const Phone = { ...phone, render: () => <Parear television={false} /> }

export const PhoneCode = { ...Phone, play: reveal('Mostrar o código') }

export const TV = { ...tv, render: () => <Parear television /> }

export const TVCode = { ...TV, play: reveal('Não consigo ler o QR') }
