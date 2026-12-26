import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { FilmScreen } from '../film-screen'
import { ALL } from '../title-writeups.fixture'
import { onScreen } from './screen.fixture'
import { withSimilar } from './similar.fixture'
import { FILM_PAGE, playable } from './title-samples.fixture'

// `/filme/$id`, a film's page (#472) as a Dono reads it in the app shell:
// the Catálogo's part, her Nota prevista and why, and her actions.

export default {
  title: 'Screens/Filme',
  component: FilmScreen,
  ...onScreen('/filme/tt9000101'),
  args: {
    page: FILM_PAGE,
    view: null,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
  },
} satisfies Meta<typeof FilmScreen>

export const Web: StoryObj<typeof FilmScreen> = {
  play: async ({ canvas }) => {
    // Nobody wrote of it here (#3832).
    await expect(canvas.queryByRole('region', { name: 'Resenhas' })).toBeNull()
    // Nor has the Guardian (#3850).
    await expect(canvas.queryByText('Notícias')).toBeNull()
    // The still runs from edge to edge, at every width.
    const still = canvas.getByTestId('film-backdrop')
    await expect(still.offsetWidth).toBe(still.parentElement!.offsetWidth)
  },
}

/** A film her Casa plays, already on her list and stopped halfway. */
export const ComFonte: StoryObj<typeof FilmScreen> = {
  args: { page: playable(FILM_PAGE) },
  play: async ({ canvas, userEvent }) => {
    const own = () => canvas.getByText('Usar arquivo ou link próprio')
    await expect(own()).not.toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Mais opções' }))
    await expect(own()).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Baixar no celular' }),
    ).toBeVisible()
  },
}

/** Sobre is open first, in this order, and Elenco one tap or arrow away. */
export const Abas: StoryObj<typeof FilmScreen> = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const tab = (name: string) => canvas.getByRole('tab', { name })
    await expect(
      canvas.getAllByRole('tab').map((item) => item.textContent),
    ).toEqual(['Sobre', 'Elenco'])
    await expect(tab('Sobre')).toHaveAttribute('aria-selected', 'true')
    const order = ['sinopse', 'por-que', 'onde-assistir', 'ficha'].map((id) =>
      canvasElement.querySelector('#' + id)!,
    )
    for (const [n, section] of order.slice(1).entries())
      await expect(
        order[n]!.compareDocumentPosition(section) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    await userEvent.click(tab('Elenco'))
    await expect(canvas.getByText('Marta Lume')).toBeVisible()
    await expect(order[0]).not.toBeVisible()
    await expect(window.location.hash).toBe('#elenco')
    await userEvent.keyboard('{ArrowRight}')
    await expect(tab('Sobre')).toHaveFocus()
    await expect(order[0]).toBeVisible()
    await expect(window.location.hash).toBe('')
  },
}

/** Resenhas (#3832), after Onde assistir. */
export const Resenhas: StoryObj<typeof FilmScreen> = {
  args: {
    view: {
      id: FILM_PAGE.id,
      about: { imdbUrl: `https://www.imdb.com/title/${FILM_PAGE.id}/` },
      writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
      outside: true,
    },
  },
  play: async ({ canvas, canvasElement }) => {
    const section = canvas.getByRole('region', { name: 'Resenhas' })
    await expect(
      canvasElement
        .querySelector('#onde-assistir')!
        .compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  },
}

/** Notícias (#3850), closed, after the Resenhas and the ones from Trakt
 * (#3833). */
export const Noticias: StoryObj<typeof FilmScreen> = {
  args: {
    view: {
      id: FILM_PAGE.id,
      about: { imdbUrl: `https://www.imdb.com/title/${FILM_PAGE.id}/` },
      writeups: { total: 3, canReact: true, items: ALL.slice(0, 3) },
      outside: true,
      news: true,
    },
  },
  play: async ({ canvas }) => {
    const fold = canvas.getByText('Notícias')
    await expect(fold.closest('details')).not.toHaveAttribute('open')
    const order = [
      canvas.getByRole('region', { name: 'Resenhas' }),
      canvas.getByText('Resenhas do Trakt'),
      fold,
    ]
    for (const [i, section] of order.slice(1).entries())
      await expect(
        order[i]!.compareDocumentPosition(section) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
  },
}

/** Parecidos, once they are read: the Nova Sessão parecida over them, and
 * what she saw marked. */
export const Parecidos: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(FILM_PAGE)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await expect(window.location.hash).toBe('#parecidos')
    await expect(
      canvas.getByRole('link', { name: 'O que assistir parecido com este?' }),
    ).toHaveAttribute('href', '/sessoes/nova?parecido=tt9000101')
    await expect(
      canvas.getByRole('link', { name: /^Cidade de Deus/ }),
    ).toHaveAccessibleName(/Já vi/)
  },
}
