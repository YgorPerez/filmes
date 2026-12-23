import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TvSocial } from './tv-social'
import { ProfileScreen } from './social-screens'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// Como os outros me veem on the phone and the TV (#2723): Ana's Perfil read
// as her followers read it, with her Favoritos, her public Listas and her
// Histórico. Both open it from her face over Você; the TV, which has
// no Amigos tab, opens Amigos here (#2972).
// Then Iara's Perfil, as Ana opens it from Amigos.

export default {
  title: 'Screens/Perfil',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Perfil({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <TvSocial
        origin={ORIGIN}
        section="preview"
        client={TV_CLIENT}
        person="ana"
        friends={television ? press : undefined}
        back={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Perfil television={false} /> }

export const TV = { ...tv, render: () => <Perfil television /> }

function Friend({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab={television ? 'you' : 'friends'}>
      <ProfileScreen
        nav={{
          account: ACCOUNT,
          me: 'ana',
          actor: 'Ana',
          paired: television,
          go: press,
        }}
        handle="iara"
        from="Amigos"
        back={press}
      />
    </ScreenFrame>
  )
}

export const FriendPhone = {
  ...phone,
  render: () => <Friend television={false} />,
}

export const FriendTV = { ...tv, render: () => <Friend television /> }
