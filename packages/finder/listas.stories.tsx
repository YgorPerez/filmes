import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TvSocial } from './tv-social'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// Listas on the phone and the TV (#2723): Ana's Listas and the way to a new
// one. The phone reads them as her Conta; the TV shows them as cards the
// D-pad walks, with Criar Lista and the field for a shared Lista's link.

export default {
  title: 'Screens/Listas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you" center>
      <PersonalArea
        initial={{ person: 'ana', kind: 'lists' }}
        viewer="ana"
        friendsOnly={false}
        account={ACCOUNT}
        openUrl={press}
        back={press}
        accountChanged={press}
      />
    </ScreenFrame>
  ),
}

export const TV = {
  ...tv,
  render: () => (
    <ScreenFrame television tab="you" center>
      <TvSocial
        origin={ORIGIN}
        section="lists"
        client={TV_CLIENT}
        person="ana"
        back={press}
      />
    </ScreenFrame>
  ),
}
