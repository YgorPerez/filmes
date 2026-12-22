import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { PairedFriends } from './tv-social'
import { ACCOUNT, TV_CLIENT } from './story-you'

// Amigos on the phone and the TV (#2723): Encontrar pessoas, then what the
// ones Ana follows watched and the Resenhas. The phone's tab reads it as her
// Conta; the TV, from the menu, as the profile paired with her Conta.

export default {
  title: 'Screens/Amigos',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="friends" center>
      <PersonalArea
        viewer="ana"
        friendsOnly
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
      <PairedFriends client={TV_CLIENT} person="ana" back={press} />
    </ScreenFrame>
  ),
}
