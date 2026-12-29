import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { MyProfile } from '../my-profile-page'
import { onScreen } from './screen.fixture'
import { PLAYBACK_PROFILE } from './shared-household.fixture'

// `/voce/perfil`, Bruno's Avatar, his PIN and his theme (#2961).

export default {
  title: 'Screens/MeuPerfil',
  component: MyProfile,
  ...onScreen('/voce/perfil'),
  args: {
    profile: { person: 'bruno', name: 'Bruno', profile: PLAYBACK_PROFILE },
    other: false,
  },
} satisfies Meta<typeof MyProfile>

export const Web: StoryObj<typeof MyProfile> = {}

/** The names of a title she reads (#4187): her choice, and all she can pick. */
export const TitleNames: StoryObj<typeof MyProfile> = {
  args: {
    profile: {
      person: 'bruno',
      name: 'Bruno',
      profile: PLAYBACK_PROFILE,
      titleNames: { main: 'romaji', second: 'none' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const main = await canvas.findByLabelText('Nome principal')
    await expect(main).toHaveValue('romaji')
    await expect(canvas.getByLabelText('Segundo nome')).toHaveValue('none')
    await expect(within(main).getAllByRole('option')).toHaveLength(4)
  },
}

/** A keeper on the page of who she keeps, whose profile has a PIN. */
export const Kept: StoryObj<typeof MyProfile> = {
  args: {
    profile: {
      person: 'iara',
      name: 'Iara',
      avatar: 'fox',
      protected: true,
      profile: PLAYBACK_PROFILE,
    },
    other: true,
  },
}

/** Bruno's profile opened by someone else of the Casa (#3671): why the PIN does
 * not change here, and the switches of his Perfil, whose page is closed. */
export const Borrowed: StoryObj<typeof MyProfile> = {
  args: {
    borrowed: true,
    visibility: { handle: 'bruno', public: true, showHistory: true },
    notice: 'mostra',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(/^O PIN só muda com o login do Google/),
    ).toBeVisible()
    await expect(canvas.queryByLabelText('Novo PIN')).toBeNull()
    await expect(
      canvas.queryByRole('button', { name: /Salvar PIN|Remover PIN/ }),
    ).toBeNull()
    await expect(
      await canvas.findByRole('region', { name: 'Perfil público' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('switch', { name: 'Perfil público' }),
    ).toBeEnabled()
  },
}
