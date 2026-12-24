import { ScreenFrame } from './story-screen'
import { LatestEntries } from './diary-screen'
import { diaryEntries } from './story-diary'
import { diaryFits } from './story-diary-fit'
import { framed, framedNarrowLargeText, phone, tv } from './story-rooms'
import { OwnProfile } from './tv-social'
import { FavoritesScreen } from './favorites-screen'
import { ProfileScreen } from './social-screens'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// Ana's own Perfil on the phone and the TV (#2723, #2984), which her face over
// Você opens: her Avatar, her Favoritos with Editar, her numbers and the
// latest of her Diário. The TV, which has no Amigos tab, opens Amigos here
// (#2972). Then the page where the Favoritos change, and Iara's Perfil, as Ana
// opens it from Amigos.

export default {
  title: 'Screens/Perfil',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Perfil({
  television,
  client = TV_CLIENT,
}: {
  television: boolean
  client?: typeof TV_CLIENT
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <OwnProfile
        origin={ORIGIN}
        client={client}
        person="ana"
        name="Ana"
        open={press}
        friends={television ? press : undefined}
        back={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Perfil television={false} /> }

export const TV = { ...tv, render: () => <Perfil television /> }

/** With no Favoritos, her own offers to pick them. */
export const PhoneWithoutFavorites = {
  ...phone,
  render: () => (
    <Perfil
      television={false}
      client={{
        ...TV_CLIENT,
        socialProfile: async (...of) => {
          const page = await TV_CLIENT.socialProfile(...of)
          return { ...page, profile: { ...page.profile, favorites: [] } }
        },
      }}
    />
  ),
}

function Picker({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <FavoritesScreen
        person="ana"
        client={TV_CLIENT}
        read={async () => (await ACCOUNT.profile()).favorites}
        back={press}
        television={television}
      />
    </ScreenFrame>
  )
}

export const FavoritesPhone = {
  ...phone,
  render: () => <Picker television={false} />,
}

export const FavoritesTV = { ...tv, render: () => <Picker television /> }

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

/** The latest of a Diário with the year in the day, on the smallest posters with the largest system font (#3180). */
export const LatestLargeText = {
  ...phone,
  decorators: [framedNarrowLargeText],
  render: () => (
    <ScreenFrame television={false} tab="friends">
      <LatestEntries
        history={{
          items: diaryEntries(4),
          next: null,
          total: 6,
          counts: { films: 6, viewings: 6, shows: 0 },
        }}
        today={undefined}
        all={press}
        nav={{
          account: ACCOUNT,
          me: 'ana',
          actor: 'Ana',
          paired: false,
          go: press,
        }}
      />
    </ScreenFrame>
  ),
  play: () => diaryFits(),
}

export const FriendTV = { ...tv, render: () => <Friend television /> }
