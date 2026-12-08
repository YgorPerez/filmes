// The whole Cartaz: on the page, open and closed (the chosen film with its
// reactions, on its card or, without one, in a block above the cards),
// without sections, empty, short of films (#357); "Mostrar QR" with the
// Link da Sessão (#396); the Painel off its default on top (#495); a
// Session with a child, each card with the rating that let it in (#1094).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Billboard } from './billboard'
import { CHOSEN_OUTSIDE, CLOSED, MODEL } from './billboard.fixture'

// A poster drawn here, so no story reaches the network for TMDB's.
const POSTER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 3'%3E%3Crect width='2' height='3' fill='%23476'/%3E%3C/svg%3E"

/** The model with the posters drawn here. */
const local = (model: typeof MODEL) => ({
  ...model,
  films: model.films.map((film) => ({
    ...film,
    poster: film.poster && POSTER,
  })),
})

const LOCAL = local(MODEL)

const meta = {
  component: Billboard,
  args: { billboard: LOCAL, action: '/sessoes/x/responder' },
} satisfies Meta<typeof Billboard>

export default meta

type Story = StoryObj<typeof meta>

export const Page: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Every step of the Painel at its default: no line on top (#495).
    await expect(canvas.queryByRole('link', { name: /^Painel:/ })).toBeNull()
    await expect(
      canvas.getByRole('heading', { name: '1 As Horas Lentas' }),
    ).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Enviar' })).toBeVisible()
  },
}

/** A film inside a line is in italics, apart from the scores, and a Sessão
 * as a Fonte is its day, not its id (#1088). */
export const EvidenceWording: Story = {
  args: {
    billboard: {
      ...LOCAL,
      films: LOCAL.films.map((film, i) =>
        i === 1
          ? {
              ...film,
              lines: [
                {
                  people: ['bruno'],
                  strength: 'strong' as const,
                  text: 'deu 8,5 de 10 a 50% (2011), também com Anjelica Huston',
                  source: 'cartaz 2026-11-25-lilise-2',
                  against: false,
                },
              ],
            }
          : film,
      ),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('50%', { selector: 'cite' })).toBeVisible()
    await expect(canvas.getByText('Sessão de 25 nov')).toBeVisible()
  },
}

/** A step off the default: its line on top, which opens the Painel's
 * fold above Enviar (#495). With every step at the default, `Page` has no
 * line. */
export const PanelOffDefault: Story = {
  args: { billboard: { ...LOCAL, panel: { popularity: 4, era: 5 } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const line = canvas.getByRole('link', { name: /^Painel:/ })
    await expect(line).toHaveTextContent('Desconhecido · Bem clássico')
    await userEvent.click(line)
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ou Desconhecido' }),
    ).toBeVisible()
  },
}

export const WithoutSections: Story = {
  args: { billboard: { ...LOCAL, sections: [] } },
}

export const Closed: Story = {
  args: { billboard: local(CLOSED) },
  play: async ({ canvasElement }) => {
    // Only the chosen film has its reactions, and nothing takes a reply.
    const canvas = within(canvasElement)
    const lists = canvas.getAllByRole('list', { name: 'Filme escolhido' })
    await expect(lists).toHaveLength(1)
    await expect(lists[0]).toHaveTextContent('Você: previsto 8,3 · deu 6 de 10')
    await expect(lists[0]).toHaveTextContent('Iara: gostou')
    await expect(canvas.queryByRole('button', { name: 'Enviar' })).toBeNull()
  },
}

export const ClosedChosenWithoutCard: Story = {
  args: { billboard: local(CHOSEN_OUTSIDE) },
  play: async ({ canvasElement }) => {
    const block = within(
      within(canvasElement).getByRole('region', { name: 'Filme escolhido' }),
    )
    await expect(block.getByText('Curta da Madrugada (2010)')).toBeVisible()
    const list = block.getByRole('list')
    await expect(list).toHaveTextContent('Você: deu 8 de 10')
    await expect(list).toHaveTextContent('Iara: não gostou')
  },
}

/** A show Sessão (#804): the marks say série where a film's say filme. */
export const Show: Story = {
  args: { billboard: { ...LOCAL, kind: 'show' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('group', { name: 'Já vi a série 1' }),
    ).toBeVisible()
  },
}

export const Empty: Story = {
  args: { billboard: { ...LOCAL, films: [], sections: [], dropped: [] } },
}

const SHORT = {
  ...LOCAL,
  shortfall:
    'Acabaram os parecidos com Esqueceram de Mim: vieram 2 dos 9 filmes pedidos.',
}

/** The Falta strip under the request (#357). */
export const ShortOfFilms: Story = {
  args: { billboard: SHORT },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('note')).toBeVisible()
  },
}

const LINK = 'https://cinema.temestudo.cloud/participar?sessao=x&chave=y'

/** "Mostrar QR" under the request, for the Dono who has the Link da
 * Sessão (#396). */
export const WithSessionLink: Story = {
  args: { sessionLink: LINK },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Mostrar QR' }),
    ).toBeVisible()
  },
}

/** A Session with a child (#1094): each card says the rating that let it
 * in and where it came from, and OMDb's absence reads as the child's
 * rule. */
export const WithChild: Story = {
  args: {
    billboard: {
      ...LOCAL,
      request: {
        ...LOCAL.request,
        parts: [...LOCAL.request.parts, 'com criança'],
        childMaxRating: 'L',
      },
      warnings: [
        'OMDb sem chave de API (defina FILMES_OMDB_CHAVE); filmes sem classificação local saem da Sessão com criança',
      ],
      films: LOCAL.films.map((film, index) => ({
        ...film,
        details: {
          ...film.details,
          ageRating: index === 0 ? ('L' as const) : null,
        },
        childRating:
          index === 0
            ? { rating: 'L' as const, from: 'ClassInd' }
            : { rating: 'L' as const, from: 'convertida do MPA G' },
      })),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Só entram filmes com classificação conhecida até L.'),
    ).toBeVisible()
    await expect(canvas.getByText('convertida do MPA G')).toBeVisible()
    await expect(canvas.getByText('ClassInd')).toBeVisible()
  },
}
