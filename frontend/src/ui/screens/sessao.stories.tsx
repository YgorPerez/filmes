import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { SessionScreen } from '../sessions'
import { onScreen } from './screen.fixture'
import { OPEN_SESSION, TOLD_SESSION } from './session-samples.fixture'

// `/sessoes/$sessao`, a Sessão's Cartaz: Bruno and Iara's open one, with the
// Cartaz the component tests read (`billboard.fixture.ts`), its posters left
// out so the story asks no network for them.

export default {
  title: 'Screens/Sessao',
  component: SessionScreen,
  ...onScreen(`/sessoes/${MODEL.session}`),
  args: {
    page: {
      session: { ...OPEN_SESSION, id: MODEL.session, version: MODEL.version },
      billboard: {
        ...MODEL,
        films: MODEL.films.map((film) => ({ ...film, poster: null })),
      },
      warnings: [],
      addition: null,
    },
  },
} satisfies Meta<typeof SessionScreen>

export const Web: StoryObj<typeof SessionScreen> = {}

/** A night for two: "Por que para nós" keeps a button's height beside the
 * poster (#2832). */
export const SharedReason: StoryObj<typeof SessionScreen> = {
  play: async ({ canvas }) => {
    const [button] = canvas.getAllByRole('button', { name: 'Por que para nós' })
    await expect(button!.getBoundingClientRect().height).toBeLessThan(60)
  },
}

const PREDICTED = [
  { person: 'bruno', value: 8.31, text: '8,3', raters: 12, confidence: 0.84 },
  { person: 'iara', value: 7.1, text: '7,1', raters: 9, confidence: 0.6 },
]

const open = {
  session: { ...OPEN_SESSION, id: MODEL.session, version: MODEL.version },
  warnings: [],
  addition: null,
}
const cards = MODEL.films.map((film, i) => ({
  ...film,
  poster: null,
  ...(i === 0 && { predictedRatings: PREDICTED }),
}))

/** Iara's Já vi takes her Nota in stars, and the film's sheet asks how much
 * the Dono wants to see it in words: nothing else there reads as a Nota
 * (#2965). */
export const Marks: StoryObj<typeof SessionScreen> = {
  args: { page: { ...open, billboard: { ...MODEL, films: cards } } },
  play: async ({ canvas, userEvent }) => {
    const page = within(document.body)
    const [card] = canvas.getAllByRole('article')
    const film = within(card!)
    await expect(film.getByText(/^Nota prevista para Iara/)).toHaveTextContent(
      'Nota prevista para Iara: 3,5 de 5 estrelas, com 60% de confiança',
    )
    await userEvent.click(film.getByRole('button', { name: 'Já vi' }))
    await userEvent.click(await page.findByRole('button', { name: 'Iara' }))
    await userEvent.click(page.getByRole('button', { name: 'Fechar' }))
    const scale = await film.findByRole('group', {
      name: 'nota de Iara para o filme 1',
    })
    const half = within(scale).getByRole('button', {
      name: '4,5 de 5 estrelas',
    })
    await userEvent.click(half)
    await expect(half).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(film.getAllByRole('link')[0]!)
    const interest = await page.findByRole('radiogroup', {
      name: 'Vontade de ver',
    })
    await waitFor(() => expect(interest).toBeVisible())
    const little = within(interest).getByRole('radio', { name: 'Pouca' })
    await userEvent.click(little)
    await expect(little).toBeChecked()
    await expect(interest.textContent).not.toMatch(/\d|estrela|★/)
    await expect(card!.textContent).toContain(
      'Trocar marcado: pouca vontade de ver',
    )
  },
}

/** A counted night: each one's Nota beside the one the app expected. */
export const Told: StoryObj<typeof SessionScreen> = {
  args: {
    page: {
      ...open,
      session: { ...TOLD_SESSION, version: MODEL.version },
      billboard: {
        ...MODEL,
        open: false,
        films: cards.map((film, i) =>
          i === 0
            ? {
                ...film,
                notes: { stars: 4, comments: ['o trailer é lindo'] },
                reactions: [
                  {
                    person: 'bruno',
                    predicted: '8,3',
                    rating: '9',
                    reaction: null,
                    comment: 'Vi duas vezes.',
                  },
                  {
                    person: 'iara',
                    predicted: '7,1',
                    rating: null,
                    reaction: 'liked',
                    comment: null,
                  },
                ],
              }
            : film,
        ),
      },
    },
  },
  play: async ({ canvas }) => {
    const [bruno, iara] = within(
      canvas.getByRole('list', { name: 'Filme escolhido' }),
    ).getAllByRole('listitem')
    await expect(bruno).toHaveTextContent('4,5 de 5 estrelas')
    await expect(bruno!.textContent).not.toMatch(/8,3|de 10/)
    await expect(iara).toHaveTextContent('Nota prevista para Iara: 3,5')
    await expect(iara).toHaveTextContent('gostou')
    await expect(canvas.getByText('bastante vontade de ver')).toBeVisible()
  },
}
