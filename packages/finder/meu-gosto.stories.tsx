import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TasteScreen } from './taste-screen'
import { TV_CLIENT } from './story-you'

// Meu gosto on the phone and the TV (#2723): Ana's Favoritos, Vetos and
// Notas, and the search to add a title. Both open it from the menu's
// shortcut, as the Casa's profile. Titulo is one title open, with her Nota.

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

async function openTitle({ canvas, userEvent }: Play) {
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

export const PhoneTitulo = { ...Phone, play: openTitle }

export const TVTitulo = { ...TV, play: openTitle }
