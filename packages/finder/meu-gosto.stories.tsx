import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TasteScreen } from './taste-screen'
import { TV_CLIENT } from './story-you'

// Meu gosto on the phone and the TV (#2723, #2985): what Ana likes, her Vetos, what she said and whom she agrees with.
// Notas and Veto are the pages it opens; Titulo is one title open, with her Nota.

export default {
  title: 'Screens/MeuGosto',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

type Play = {
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

async function openRatings({ canvas, userEvent }: Play) {
  await userEvent.click(await canvas.findByText('Notas'))
  await canvas.findByText('O Farol de Areia (2012)')
}

async function openVeto({ canvas, userEvent }: Play) {
  await userEvent.click(await canvas.findByText('Acrescentar Veto'))
  await canvas.findByText('Musical')
}

async function openTitle({ canvas, userEvent }: Play) {
  await openRatings({ canvas, userEvent })
  await userEvent.click(await canvas.findByText('O Farol de Areia (2012)'))
  await canvas.findByText('Tirar nota')
}

function MeuGosto({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <TasteScreen
        person="ana"
        name="Ana"
        client={TV_CLIENT}
        back={press}
        bring={press}
        television={television}
      />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <MeuGosto television={false} />,
}

export const TV = { ...tv, render: () => <MeuGosto television /> }

export const PhoneNotas = { ...Phone, play: openRatings }

export const TVNotas = { ...TV, play: openRatings }

export const PhoneVeto = { ...Phone, play: openVeto }

export const TVVeto = { ...TV, play: openVeto }

export const PhoneTitulo = { ...Phone, play: openTitle }

export const TVTitulo = { ...TV, play: openTitle }
