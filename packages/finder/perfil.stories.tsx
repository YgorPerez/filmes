import { useCallback } from 'react'
import type { FavoriteTitle } from './favorites'
import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { LatestEntries } from './diary-screen'
import { diaryEntries } from './story-diary'
import { diaryFits } from './story-diary-fit'
import { framed, framedNarrowLargeText, phone, tv } from './story-rooms'
import { OwnProfile } from './tv-social'
import { FavoritesScreen } from './favorites-screen'
import { ProfileScreen } from './social-screens'
import type { FavoriteView } from './social-views'
import { onTv, settles } from './story-press'
import { ACCOUNT, ORIGIN, TV_CLIENT, VOTED } from './story-you'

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

const SERIES = [
  ['Vila Serena', 2021],
  ['O Menino e a Maré', 2016],
  ['Porto Velho', 2019],
  ['Fronteira', 2010],
  ['Os Meninos do Cais', 2008],
  ['Quarto 12', 2015],
] as const

const asideOf = (count: number, from: number): readonly FavoriteView[] =>
  SERIES.slice(0, count).map(([title, year], i) => ({
    film: 'tt920' + from + '00' + i,
    kind: 'show',
    title,
    year,
    poster: null,
  }))

/** The séries she paused and the ones she left (#4230): four of each, and the
 * way to the rest. */
const WITH_ASIDE: typeof TV_CLIENT = {
  ...TV_CLIENT,
  socialProfile: async (...of) => {
    const page = await TV_CLIENT.socialProfile(...of)
    const aside = { paused: asideOf(6, 1), left: asideOf(2, 2) }
    return { ...page, profile: { ...page.profile, aside } }
  },
}

const seesAll = async ({ canvas, userEvent }: Play) => {
  await canvas.findByText('Séries que larguei')
  if (document.querySelector('[aria-label^="Quarto 12"]'))
    throw new Error('It shows more than four')
  await userEvent.click(await canvas.findByText('Ver as 6 séries'))
  const more = await canvas.findByLabelText('Os Meninos do Cais (2008)')
  more.scrollIntoView({ block: 'center' })
  return more
}

export const PhoneAside = {
  ...phone,
  render: () => <Perfil television={false} client={WITH_ASIDE} />,
  play: async (page: Play) => void (await seesAll(page)),
}

/** The button is gone, and the remote is on the first poster it brought. */
export const TVAside = {
  ...tv,
  render: () => <Perfil television client={WITH_ASIDE} />,
  play: (page: Play) =>
    onTv(async () => {
      const more = await seesAll(page)
      await settles(() => {
        if (document.activeElement !== more)
          throw new Error(
            'The remote is on ' + document.activeElement?.ariaLabel,
          )
      })
    }),
}

function Picker({
  television,
  source = ACCOUNT.favorites,
  favorites,
}: {
  television: boolean
  source?: typeof ACCOUNT.favorites
  /** The ones she has; none given, Ana's. */
  favorites?: readonly FavoriteTitle[]
}) {
  const read = useCallback(
    async () => favorites ?? (await ACCOUNT.profile()).favorites,
    [favorites],
  )
  return (
    <ScreenFrame television={television} tab="you">
      <FavoritesScreen
        source={source}
        read={read}
        back={press}
        television={television}
      />
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByLabelText: (text: string) => Promise<HTMLElement>
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

export const FavoritesPhone = {
  ...phone,
  render: () => <Picker television={false} />,
}

export const FavoritesTV = { ...tv, render: () => <Picker television /> }

/** A tap puts the title in the first free place, and Desfazer takes it back. */
export const FavoritesPhonePicked = {
  ...FavoritesPhone,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByLabelText('Pôr Vila Serena (2021) nos Favoritos'),
    )
    await canvas.findByLabelText('Vila Serena (2021), lugar 3')
    await canvas.findByText('Desfazer')
  },
}

const UNREAD = {
  ...VOTED,
  choices: async () => Promise.reject(new Error('no answer')),
}

const NONE: readonly FavoriteTitle[] = []

/** With no Nota, the most voted titles. */
export const FavoritesPhoneWithoutRatings = {
  ...phone,
  render: () => <Picker television={false} source={VOTED} favorites={NONE} />,
}

/** The titles did not come: a line in their place, with nothing to press (#3170). */
export const FavoritesPhoneUnread = {
  ...phone,
  render: () => <Picker television={false} source={UNREAD} />,
  play: async ({ canvas }: Play) => {
    await canvas.findByText('Os títulos não abriram.')
  },
}

/** All four taken: a tap asks which one leaves. */
const asksWho = async ({ canvas, userEvent }: Play) => {
  for (const title of ['Vila Serena (2021)', 'Cais (2008)', 'Sal (2021)'])
    await userEvent.click(
      await canvas.findByLabelText(`Pôr ${title} nos Favoritos`),
    )
}

export const FavoritesPhoneFull = { ...FavoritesPhone, play: asksWho }

export const FavoritesTVFull = { ...FavoritesTV, play: asksWho }

/** Sua Conta, as her own Conta and not the Casa's profile, leads to the same page (#3087). */
export const FavoritesPhoneAccount = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you">
      <PersonalArea
        viewer="ana"
        friendsOnly={false}
        account={ACCOUNT}
        openUrl={press}
        back={press}
        openTitle={press}
        accountChanged={press}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByLabelText('Editar Favoritos'))
    await canvas.findByLabelText(
      'O Farol de Areia (2012) · Suna no Tōdai, lugar 1',
    )
  },
}

/** Her Conta on a phone in no Casa: the way into one stands first (#3199). */
export const NoHousehold = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} brand={false}>
      <PersonalArea
        viewer="ana"
        friendsOnly={false}
        connect={press}
        account={ACCOUNT}
        openUrl={press}
        back={press}
        openTitle={press}
        accountChanged={press}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas }: Play) => {
    await canvas.findByText('Conectar este celular a uma Casa')
  },
}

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
