import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TasteScreen } from './taste-screen'
import { TV_CLIENT } from './story-you'

// Meu gosto on the phone and the TV (#2723): Ana's Favoritos, Vetos and
// Notas, and the search to add a title. Both open it from the menu's
// shortcut, as the Casa's profile.

export default {
  title: 'Screens/MeuGosto',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function MeuGosto({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you" center>
      <TasteScreen person="ana" name="Ana" client={TV_CLIENT} back={press} />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <MeuGosto television={false} />,
}

export const TV = { ...tv, render: () => <MeuGosto television /> }
