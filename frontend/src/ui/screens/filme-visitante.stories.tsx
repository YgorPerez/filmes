import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { FilmScreen } from '../film-screen'
import { onScreen } from './screen.fixture'
import { withSimilar } from './similar.fixture'
import { FILM_PAGE } from './title-samples.fixture'

// `/filme/$id` for whoever has no Conta (#1175), in the visitor's shell:
// Assistir leads to Entrar and back.

export default {
  title: 'Screens/Filme visitante',
  component: FilmScreen,
  ...onScreen('/filme/tt9000101', 'visitor'),
  args: {
    page: { ...FILM_PAGE, viewer: null },
    view: null,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
    visitor: true,
  },
} satisfies Meta<typeof FilmScreen>

export const Web: StoryObj<typeof FilmScreen> = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Assistir' }),
    ).toHaveAttribute('href', '/entrar?voltar=%2Ffilme%2Ftt9000101')
  },
}

/** A visitor has the Parecidos, and no Sessão to ask for. */
export const Parecidos: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar({ ...FILM_PAGE, viewer: null })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await expect(
      canvas.getByRole('link', { name: /^Central do Brasil/ }),
    ).toBeVisible()
    await expect(canvas.queryByText(/Nova Sessão parecida/)).toBeNull()
  },
}
