import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TvSocial } from './tv-social'
import { ORIGIN, TV_CLIENT } from './story-you'

// Como os outros me veem on the phone and the TV (#2723): Ana's Perfil read
// as her followers read it, with her Favoritos, her public Listas and her
// Histórico. Both open it from the menu's shortcut as the Casa's profile.

export default {
  title: 'Screens/Perfil',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Perfil({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you" center>
      <TvSocial
        origin={ORIGIN}
        section="preview"
        client={TV_CLIENT}
        person="ana"
        back={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Perfil television={false} /> }

export const TV = { ...tv, render: () => <Perfil television /> }
