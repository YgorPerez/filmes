import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TvSocial } from './tv-social'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// Histórico on the phone and the TV (#2723): what Ana watched, the newest
// first, with the episodes of her series above. The phone reads it as her
// Conta, from Sua Conta; the TV, as the Casa's profile, from the menu.

export default {
  title: 'Screens/Historico',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you" center>
      <PersonalArea
        initial={{ person: 'ana', kind: 'history' }}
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
        section="history"
        client={TV_CLIENT}
        person="ana"
        back={press}
      />
    </ScreenFrame>
  ),
}
