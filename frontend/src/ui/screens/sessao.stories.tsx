import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { CinemaMatches } from '../cinema-matches'
import { LONG_MODEL, MODEL } from '../billboard.fixture'
import { SessionScreen } from '../sessions'
import { saveVoting } from '../vote-sides'
import { onScreen } from './screen.fixture'
import { OPEN_SESSION, TOLD_SESSION } from './session-samples.fixture'

// `/sessoes/$sessao`, a Sessão's Cartaz: Bruno and Iara's open one, with the
// Cartaz the component tests read (`billboard.fixture.ts`), its posters left
// out so the story asks no network for them.

type PlayContext = Parameters<
  NonNullable<StoryObj<typeof SessionScreen>['play']>
>[0]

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

export const InCinemas: StoryObj<typeof SessionScreen> = {
  decorators: [
    (Story) => (
      <CinemaMatches value={{ tt9000104: 'As Horas Lentas' }}>
        <Story />
      </CinemaMatches>
    ),
  ],
  play: async (story) => {
    const found = await opened(story, 0)
    const link = found.getByRole('link', {
      name: 'Horários de As Horas Lentas nos cinemas (nova aba)',
    })
    await expect(link).toHaveAttribute(
      'href',
      '/cinemas?filme=As%20Horas%20Lentas',
    )
    await expect(link).toHaveAttribute('target', '_blank')
    const absent = await opened(story, 1)
    await expect(absent.queryByRole('link', { name: /Horários de/ })).toBeNull()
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

// Neither edition has a link when the listing says only "Reprise".
export const Remakes: StoryObj<typeof SessionScreen> = {
  args: {
    page: {
      ...open,
      billboard: {
        ...MODEL,
        films: cards.map((film, index) => ({
          ...film,
          title: 'Reprise',
          chips: [index === 0 ? '2011' : '2004'],
        })),
      },
    },
  },
  play: async (story) => {
    await opened(story, 0)
    await opened(story, 1)
    await expect(
      story.canvas.queryByRole('link', { name: /Horários de/ }),
    ).toBeNull()
  },
}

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
    const why = row.getByRole('region', { name: 'Por que cada um vai gostar' })
    await expect(why).toHaveTextContent(/Você.*62% fizeram o mesmo com este/u)
    await expect(why).toHaveTextContent('Fonte: MovieLens')
    await expect(row.getByText('Iara: sem fato sobre este filme')).toBeVisible()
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

/** The film `at`, open: its row and what the screen reader calls each side. */
async function opened({ canvas, userEvent }: PlayContext, at: number) {
  const row = canvas.getAllByRole('article')[at]!
  await userEvent.click(within(row).getAllByRole('button')[0]!)
  // The Força is gone, and its key with it (#3826).
  await expect(canvas.queryByRole('img', { name: /^Força/u })).toBeNull()
  await expect(document.body).not.toHaveTextContent('O que querem dizer')
  return within(row)
}

/** More than three reasons: three under her name, the rest one tap away, the
 * one against it apart, and Iara's under hers (#3826). */
export const ManyReasons: StoryObj<typeof SessionScreen> = {
  args: Long.args,
  play: async (story) => {
    const row = await opened(story, 0)
    const why = within(
      row.getByRole('region', { name: 'Por que cada um vai gostar' }),
    )
    const hers = why.getByRole('list', { name: /Você$/u })
    await expect(hers.children).toHaveLength(3)
    const last = why.getByText(/31 filmes do gênero Mistério/u)
    await expect(last).not.toBeVisible()
    await story.userEvent.click(why.getByText('Mais 1 motivo'))
    await expect(last).toBeVisible()
    await expect(why.getByRole('list', { name: /Iara$/u })).toHaveTextContent(
      'Deu nota a 3 filmes de Helena Prado: média 9,0',
    )
    await expect(
      row.getByRole('region', { name: 'Por que alguém pode não gostar' }),
    ).toHaveTextContent('0,9 abaixo da sua média')
  },
}

/** Three reasons need no fold. */
export const ThreeReasons: StoryObj<typeof SessionScreen> = {
  args: Long.args,
  play: async (story) => {
    const row = await opened(story, 3)
    await expect(
      row.getByRole('list', { name: /Você$/u }).children,
    ).toHaveLength(3)
    await expect(row.queryByText(/^Mais \d motivo/u)).toBeNull()
  },
}

/** Only a reason against the film: the row says it, and that it is one. */
export const OnlyAgainst: StoryObj<typeof SessionScreen> = {
  args: Long.args,
  play: async (story) => {
    const mark = within(story.canvas.getAllByRole('article')[2]!).getByText(
      'pesa contra',
    )
    // The row cuts the reason at two lines, never the mark.
    const line = mark.parentElement!.getBoundingClientRect()
    await expect(mark.getBoundingClientRect().bottom).toBeLessThan(line.bottom)
    await expect(mark.parentElement).toHaveTextContent(
      'pesa contra Você deu nota a 58 filmes',
    )
    const row = await opened(story, 2)
    await expect(
      row.queryByRole('region', { name: 'Por que cada um vai gostar' }),
    ).toBeNull()
    await expect(
      row.getByRole('region', { name: 'Por que alguém pode não gostar' }),
    ).toBeVisible()
  },
}

/** No reason at all: the app says it does not know. */
export const NoReasons: StoryObj<typeof SessionScreen> = {
  args: Long.args,
  play: async (story) => {
    const row = await opened(story, 4)
    await expect(
      row.getByText('Você e Iara: sem fato sobre este filme'),
    ).toBeVisible()
  },
}

/** A Sessão saved before the numbers shows the reasons it recorded, as they
 * were, without the dots (#3826). */
export const SavedBefore: StoryObj<typeof SessionScreen> = {
  args: {
    page: {
      ...open,
      billboard: {
        ...LONG_MODEL,
        films: LONG_MODEL.films.map((film) => ({
          ...film,
          reasons: undefined,
        })),
      },
    },
  },
  play: async (story) => {
    await expect(story.canvas.getAllByRole('article')[1]!).toHaveTextContent(
      'Você: deu 4,5 estrelas a Pequenos Milagres (2014)',
    )
    const row = await opened(story, 1)
    const why = row.getByRole('list', { name: 'Por que cada um vai gostar' })
    await expect(why).toHaveTextContent('MovieLens')
    await expect(why).toHaveTextContent('Iara: sem fato sobre este filme')
  },
}

/** The film's details: each Presente's own reasons under her tab. */
export const Details: StoryObj<typeof SessionScreen> = {
  args: { page: { ...open, billboard: { ...MODEL, films: cards } } },
  play: async (story) => {
    const row = await opened(story, 0)
    await story.userEvent.click(
      row.getByRole('button', { name: 'Ver detalhes' }),
    )
    const page = within(document.body)
    await story.userEvent.click(await page.findByRole('tab', { name: 'Iara' }))
    const panel = page.getByRole('tabpanel', { name: 'Iara' })
    await expect(
      within(panel).getByRole('region', { name: 'Por que vai gostar' }),
    ).toHaveTextContent('1,5 acima da própria média')
    await expect(panel).not.toHaveTextContent('sua média')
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
