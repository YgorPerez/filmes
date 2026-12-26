import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import type { ProfileMenuProps } from '../ds/profile-menu-props'
import { SettingsLanding, YouLanding } from '../you-landing'
import { ToWatchRow } from '../to-watch-row'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/voce`, Você's landing (#987): on a phone, the faces of the Casa to change
// profile (#3685); from 900px, Bruno's face and name; then a row for each of
// his pages and Sair, under the Você tab. And Ajustes (#2972), as an admin
// sees it.

const watcher = (person: string, name: string, color: number) => ({
  person,
  name,
  avatar: { initial: name[0]!, color },
})
const BRUNO = watcher('bruno', 'Bruno', 1)
const IARA = watcher('iara', 'Iara', 2)
const CASA = {
  id: 'casa-do-bruno',
  name: 'Casa do Bruno',
  faces: [BRUNO, { ...IARA, pin: true }, watcher('teo', 'Teo', 3)],
}
/** No story leaves its page: every change is refused. */
const MENU: ProfileMenuProps = {
  viewers: [BRUNO],
  households: [CASA],
  change: async () => ({ error: 'falha' }),
  createHref: '/casas/nova',
}
const isPhone = () => !window.matchMedia('(min-width: 900px)').matches

export default {
  title: 'Screens/Voce',
  component: YouLanding,
  ...onScreen('/voce'),
  args: {
    avatar: undefined,
    profile: true,
    name: STORY_OWNER.name,
    email: STORY_OWNER.email,
    handle: STORY_OWNER.person,
    stats: '/pessoas/bruno/estatisticas',
    toWatch: <ToWatchRow films={[]} />,
    menu: MENU,
  },
} satisfies Meta<typeof YouLanding>

const toWatch = (
  <ToWatchRow
    films={SAMPLE_CARDS.map((film, i) => ({
      ...film,
      ...(i === 1 && { started: true, household: 'casa' }),
    }))}
  />
)

export const Web: StoryObj<typeof YouLanding> = {
  args: { toWatch },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.querySelector('main')!)
    await expect(page.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: isPhone() ? 'Quem está assistindo' : 'Bruno',
      }),
    ).toBeVisible()
    // The bar has the faces from 900px.
    await expect(
      page.queryAllByRole('button', { name: /^(Bruno|Iara|Teo)/ }),
    ).toHaveLength(isPhone() ? 3 : 0)
    await expect(
      page.getByRole('link', { name: 'Editar perfil' }),
    ).toHaveAttribute('href', '/voce/perfil')
    await expect(
      page.getByRole('link', { name: /Seu Perfil$/ }),
    ).toHaveAttribute('href', '/u/bruno')
    const rows = page
      .getAllByRole('link')
      .map((row) => row.getAttribute('href'))
    // The app's place for it; from 900px her face and name are the link.
    await expect(rows.indexOf('/u/bruno')).toBe(
      isPhone() ? rows.indexOf('/voce/ajustes') + 1 : 0,
    )
    await expect(canvasElement.querySelector('header [href="/"]')).toBeNull()
    await expect(
      within(canvasElement).getByRole('link', { name: 'Você' }),
    ).toHaveAttribute('aria-current', 'page')
  },
}

/** What she touched last, and the way to all of it; a started film resumes. */
export const ToWatchPosters: StoryObj<typeof YouLanding> = {
  args: { toWatch },
  play: async ({ canvasElement }) => {
    const row = within(
      within(canvasElement).getByRole('region', { name: 'Para ver' }),
    )
    await expect(
      row.getByRole('link', { name: 'Ver todos: Para ver' }),
    ).toHaveAttribute('href', '/para-ver')
    await expect(
      row.getByRole('link', { name: /^Milagres de Domingo/ }),
    ).toHaveAttribute('href', '/filme/tt9000601#continuar')
  },
}

/** Nothing to watch yet: the way to Para ver alone. */
export const NothingToWatch: StoryObj<typeof YouLanding> = {}

/** In no Casa: her face, and the way to create one. */
export const NoHousehold: StoryObj<typeof YouLanding> = {
  args: { menu: { ...MENU, households: [] } },
}

/** More than one Casa: each under its name. */
export const SeveralHouseholds: StoryObj<typeof YouLanding> = {
  args: {
    menu: {
      ...MENU,
      households: [CASA, { id: 'praia', name: 'Praia', faces: [BRUNO, IARA] }],
    },
  },
}

/** Iara's profile, opened by Bruno (#3677): no e-mail. */
export const Borrowed: StoryObj<typeof YouLanding> = {
  args: {
    name: 'Iara',
    email: undefined,
    handle: 'iara',
    stats: '/pessoas/iara/estatisticas',
    menu: { ...MENU, viewers: [IARA] },
  },
}

/** On a browser that entered with the Casa's password (#3679): nobody is
 * signed in, and leaving is in the settings of this browser. A group watches. */
export const CasaBrowser: StoryObj<typeof YouLanding> = {
  args: {
    name: 'Iara',
    email: undefined,
    handle: 'iara',
    stats: '/pessoas/iara/estatisticas',
    casa: '/perfis?pessoa=iara',
    menu: {
      ...MENU,
      viewers: [BRUNO, IARA],
      groupHref: '/perfis?grupo=sim',
    },
  },
}

export const Settings: StoryObj<typeof YouLanding> = {
  ...onScreen('/voce/ajustes'),
  render: () => (
    <SettingsLanding handle={STORY_OWNER.person} admin pushFailing={false} />
  ),
}

/** In Iara's profile, opened by Bruno (#3671): what only answers that it takes
 * her own sign-in has no row. */
export const BorrowedSettings: StoryObj<typeof YouLanding> = {
  ...onScreen('/voce/ajustes'),
  render: () => (
    <SettingsLanding handle="iara" admin={false} borrowed pushFailing={false} />
  ),
  play: async ({ canvasElement }) => {
    const rows = within(canvasElement.querySelector('main')!)
      .getAllByRole('link')
      .map((row) => row.getAttribute('href'))
    await expect(rows).toEqual(['/voce', '/reproducao'])
  },
}
