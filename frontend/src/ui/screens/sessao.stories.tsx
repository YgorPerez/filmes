import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { LONG_MODEL, MODEL } from '../billboard.fixture'
import { SessionScreen } from '../sessions'
import { saveVoting } from '../vote-sides'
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

/** Fifteen films (#2957): the first on the first screen, four on one, and
 * what the Restrições took out in one line after the last. */
export const Long: StoryObj<typeof SessionScreen> = {
  args: { page: { ...open, billboard: LONG_MODEL } },
  play: async ({ canvas }) => {
    const rows = canvas.getAllByRole('article')
    await expect(rows).toHaveLength(15)
    const at = rows.map((row) => row.getBoundingClientRect())
    const tabs = 57
    await expect(at[0]!.bottom).toBeLessThan(844 - tabs)
    await expect(at[3]!.bottom - at[0]!.top).toBeLessThan(844 - tabs)
    const removed = canvas.getByText('34 tirados pelos limites')
    await expect(removed.getBoundingClientRect().top).toBeGreaterThan(
      at[14]!.bottom,
    )
    await expect(canvas.getAllByText('Trazer de volta')[0]).not.toBeVisible()
  },
}

/** The day that takes the most room, "dom, 29 mar". */
const LONGEST_DATE = '2026-03-29'

/** The date, the vote and the ⋯ on one line, whole and 44px tall; at 360px,
 * in `phone-swipe.e2e.ts`. */
async function onOneLine(
  { canvas }: { canvas: ReturnType<typeof within> },
  words: string,
) {
  const all = [
    canvas.getByRole('heading', { level: 1 }),
    canvas.getByRole('link', { name: words }),
    canvas.getByRole('button', { name: 'Mais ações da Sessão' }),
  ]
  const [date, vote, menu] = all.map((part) => part.getBoundingClientRect())
  await expect(date!.right).toBeLessThan(vote!.left)
  await expect(vote!.right).toBeLessThan(menu!.left)
  await expect([vote!.height, menu!.height]).toEqual([44, 44])
  await expect(vote!.top).toBe(menu!.top)
  for (const part of all)
    await expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth)
}

/** While she still has Votos to give, Votar stands beside the ⋯ (#3132). */
export const Voting: StoryObj<typeof SessionScreen> = {
  args: {
    page: {
      ...open,
      session: { ...open.session, date: LONGEST_DATE },
      billboard: MODEL,
      voteLink: '/participar/votar?sessao=s-1',
    },
  },
  play: (story) => onOneLine(story, 'Votar'),
}

/** The turns this browser keeps: the longest words fit there too. */
export const Resuming: StoryObj<typeof SessionScreen> = {
  args: Voting.args,
  beforeEach: () => {
    saveVoting(MODEL.session, {})
    return () => saveVoting(MODEL.session, null)
  },
  play: (story) => onOneLine(story, 'Retomar votação'),
}

/** A film's row, open among its neighbours. */
export const RowOpen: StoryObj<typeof SessionScreen> = {
  args: Long.args,
  play: async ({ canvas, userEvent }) => {
    const row = within(canvas.getAllByRole('article')[0]!)
    const [title] = row.getAllByRole('button')
    await userEvent.click(title!)
    await expect(title).toHaveAttribute('aria-expanded', 'true')
    await expect(row.getByText('Ver detalhes')).toBeVisible()
  },
}

/** One tap opens each Presente's reasons, with Trocar and Já vi. */
export const Opened: StoryObj<typeof SessionScreen> = {
  args: { page: { ...open, billboard: LONG_MODEL } },
  play: async ({ canvas, userEvent }) => {
    const row = within(canvas.getAllByRole('article')[1]!)
    const title = row.getByRole('button', { name: /Sal & Ferrugem/ })
    await expect(title).toHaveAttribute('aria-expanded', 'false')
    await expect(row.queryByRole('button', { name: 'Trocar' })).toBeNull()
    await userEvent.click(title)
    const why = row.getByRole('list', { name: 'Por que cada um vai gostar' })
    await expect(why).toContainElement(
      within(why).getByRole('img', { name: 'Força forte' }),
    )
    await expect(why).toHaveTextContent('MovieLens')
    await expect(why).toHaveTextContent('Iara: sem fato sobre este filme')
    await userEvent.click(row.getByRole('button', { name: 'Trocar' }))
    await expect(row.getByRole('button', { name: 'Já vi' })).toBeVisible()
    await userEvent.click(title)
    // Closed, the row still says what she marked.
    await expect(row.getByText('Trocar')).toBeVisible()
    const removed = canvas.getByText('34 tirados pelos limites')
    await userEvent.click(removed)
    await expect(canvas.getByText('22 tirados por nada triste')).toBeVisible()
  },
}

/** Iara's Já vi takes her Nota in stars, and the film's sheet asks how much
 * the Dono wants to see it in words: nothing else there reads as a Nota
 * (#2965). */
export const Marks: StoryObj<typeof SessionScreen> = {
  args: { page: { ...open, billboard: { ...MODEL, films: cards } } },
  play: async ({ canvas, userEvent }) => {
    const page = within(document.body)
    const [card] = canvas.getAllByRole('article')
    const film = within(card!)
    await userEvent.click(film.getByRole('button', { name: /As Horas Lentas/ }))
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
    await userEvent.click(film.getByRole('button', { name: 'Ver detalhes' }))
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
