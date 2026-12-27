import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, screen, within } from 'storybook/test'
import { YOU_BACK } from '../dates'
import { LatestEntries, ProfileDiaryMonths } from '../diary-grid'
import { Screen } from '../ds/page-head'
import { OwnFavorites } from '../own-favorites'
import { FollowButton } from '../profile'
import {
  ProfileFavorites,
  ProfileAsideShows,
  ProfileLists,
  ProfileMenu,
  ProfileScreen,
  ProfileSkeleton,
} from '../profile-screen'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import {
  FAVORITES,
  favoriteSource,
  HISTORY,
  LIST,
  POSTERS,
  SAMPLE_PROFILE,
} from './social-samples.fixture'

// `/u/$handle`, Olga's Perfil as Bruno sees it (#594): her Favoritos,
// Listas and Diário, and Seguir, in Bruno's shell under Amigos.

export default {
  title: 'Screens/Perfil',
  component: ProfileScreen,
  ...onScreen(`/u/${SAMPLE_PROFILE.handle}`, 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle={SAMPLE_PROFILE.handle}>
      <ProfileScreen {...args} />
    </PublicShell>
  ),
  args: {
    back: { href: '/amigos', label: 'Amigos' },
    profile: SAMPLE_PROFILE,
    menu: <ProfileMenu profile={SAMPLE_PROFILE} />,
    latest: (
      <LatestEntries
        handle={SAMPLE_PROFILE.handle}
        items={HISTORY}
        today="2026-11-20"
        all={`/u/${SAMPLE_PROFILE.handle}/historico/tudo`}
      />
    ),
    favorites: <ProfileFavorites favorites={FAVORITES} />,
    lists: (
      <ProfileLists
        lists={[LIST]}
        covers={POSTERS}
        href={(list) => `/u/${SAMPLE_PROFILE.handle}/lista/${list.id}`}
      />
    ),
    follow: (
      <FollowButton
        handle={SAMPLE_PROFILE.handle}
        name={SAMPLE_PROFILE.name}
        following={false}
      />
    ),
  },
} satisfies Meta<typeof ProfileScreen>

export const Web: StoryObj<typeof ProfileScreen> = {}

const own = {
  back: YOU_BACK,
  profile: { ...SAMPLE_PROFILE, handle: STORY_OWNER.person, name: 'Bruno' },
  avatar: 'fox',
  own: true,
  menu: undefined,
  follow: undefined,
  favorites: (
    <OwnFavorites
      handle={STORY_OWNER.person}
      favorites={FAVORITES}
      source={favoriteSource()}
    />
  ),
}

/** Bruno's own: his Avatar, Editar on the Favoritos, and no ⋯. */
export const Own: StoryObj<typeof ProfileScreen> = {
  args: own,
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle={STORY_OWNER.person}>
      <ProfileScreen {...args} />
    </PublicShell>
  ),
}

/** With no Favoritos, his own offers to pick them. */
export const OwnWithoutFavorites: StoryObj<typeof ProfileScreen> = {
  ...Own,
  args: {
    ...own,
    favorites: (
      <OwnFavorites
        handle={STORY_OWNER.person}
        favorites={[]}
        source={favoriteSource('votes')}
      />
    ),
  },
}

/** The séries he paused and the ones he left, past the first four of each (#4190). */
export const OwnWithSeriesAside: StoryObj<typeof ProfileScreen> = {
  ...Own,
  args: {
    ...own,
    aside: (
      <ProfileAsideShows
        own
        aside={{
          paused: FAVORITES.slice(0, 1),
          left: [1, 2, 3].flatMap((n) =>
            FAVORITES.map((one) => ({ ...one, film: `${one.film}${n}` })),
          ),
        }}
      />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    const left = within(
      canvas.getByRole('region', { name: 'Séries que larguei' }),
    )
    await expect(left.getAllByRole('link')).toHaveLength(4)
    await userEvent.click(left.getByRole('button', { name: /^Ver as/ }))
    await expect(left.getAllByRole('link').length).toBeGreaterThan(4)
    await expect(
      canvas.getByRole('region', { name: 'Séries pausadas' }),
    ).toBeVisible()
  },
}

type Play = NonNullable<StoryObj<typeof ProfileScreen>['play']>

const editing: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: /Favoritos/ }))
  await screen.findByRole('button', { name: /^Pôr Vila Serena/ })
}

/** His four places, the free ones dashed, over his highest Notas (#3197). */
export const EditingFavorites: StoryObj<typeof ProfileScreen> = {
  ...Own,
  play: editing,
}

/** With no Nota of his, the most voted titles. */
export const EditingWithoutRatings: StoryObj<typeof ProfileScreen> = {
  ...OwnWithoutFavorites,
  play: async (story) => {
    await editing(story)
    await expect(
      screen.getByRole('heading', { name: 'Os mais votados' }),
    ).toBeVisible()
  },
}

/** All four taken: a tap asks which one leaves. */
export const EditingFull: StoryObj<typeof ProfileScreen> = {
  ...Own,
  play: async (story) => {
    await editing(story)
    for (const title of ['Vila Serena', 'Cais', 'Sal'])
      await story.userEvent.click(
        screen.getByRole('button', { name: new RegExp(`^Pôr ${title} \\(`) }),
      )
    const question = await screen.findByRole('dialog', {
      name: 'Quem sai para Sal entrar?',
    })
    await expect(within(question).getAllByRole('button')).toHaveLength(5)
  },
}

/** Someone else's with nothing yet: no gap where the Favoritos would be. */
export const Empty: StoryObj<typeof ProfileScreen> = {
  args: {
    profile: {
      ...SAMPLE_PROFILE,
      counts: {
        ...SAMPLE_PROFILE.counts,
        watched: 0,
        history: 0,
        shows: 0,
        lists: 0,
      },
    },
    favorites: <ProfileFavorites favorites={[]} />,
    latest: undefined,
    lists: undefined,
  },
}

const MANY = [1, 2, 3, 4, 5, 6].map((n) => ({
  ...LIST,
  id: `lista-${n}`,
  title: `Lista ${n}`,
}))

/** More Listas than the first cards: the rest come once asked. */
export const ManyLists: StoryObj<typeof ProfileScreen> = {
  args: {
    lists: <ProfileLists lists={MANY} covers={POSTERS} href={(l) => l.id} />,
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByText('Lista 5')).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver as 6 Listas' }),
    )
    await expect(canvas.getByText('Lista 6')).toBeVisible()
  },
}

export const Loading: StoryObj<typeof ProfileScreen> = {
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle={SAMPLE_PROFILE.handle}>
      <ProfileSkeleton back={args.back} />
    </PublicShell>
  ),
}

/** `/u/olga/historico/tudo`: the whole Diário, where "Ver tudo" leads. */
export const Diary: StoryObj<typeof ProfileScreen> = {
  render: () => (
    <PublicShell owner={STORY_OWNER} handle={SAMPLE_PROFILE.handle}>
      <Screen
        title="Diário de Olga"
        lead="214 filmes · 231 vezes · 6 séries"
        back={{ href: '/u/olga', label: 'Olga' }}
        wide
      >
        <ProfileDiaryMonths
          handle={SAMPLE_PROFILE.handle}
          diary={{
            items: HISTORY,
            counts: { films: 214, viewings: 231, shows: 6 },
            kinds: ['film', 'show', 'anime'],
            more: false,
          }}
        />
      </Screen>
    </PublicShell>
  ),
}
