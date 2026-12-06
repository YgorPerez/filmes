// The whole Cartaz: on the page, open and closed (the chosen film with its
// reactions, on its card or, without one, in a block above the cards),
// without sections, empty, short of films (#357),
// and in the MCP Apps view's inline and fullscreen layouts, and in a host
// without fullscreen; "Mostrar QR" with the Link da Sessão (#396); the
// Painel off its default on top, on the page and in Claude (#495).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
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
      canvas.getByRole('slider', { name: 'Conhecido ↔ Desconhecido' }),
    ).toBeVisible()
  },
}

export const PanelOffDefaultFullscreen: Story = {
  args: {
    billboard: { ...LOCAL, panel: { popularity: 4 } },
    action: undefined,
    onSend: fn(),
    layout: 'fullscreen',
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

export const ShortOfFilmsInline: Story = {
  args: {
    billboard: SHORT,
    action: undefined,
    layout: 'inline',
    onExpand: fn(),
    onSend: fn(),
  },
}

export const Inline: Story = {
  args: {
    action: undefined,
    layout: 'inline',
    onExpand: fn(),
    onSend: fn(),
  },
}

export const Fullscreen: Story = {
  args: { action: undefined, layout: 'fullscreen', onSend: fn() },
}

/** A host without fullscreen, the Dono's words long enough to wrap: on a
 * phone the paper takes the fullscreen's compact hand, and its turned
 * corners stay inside the frame, which never scrolls sideways (#351). */
export const ViewWithoutFullscreen: Story = {
  args: {
    action: undefined,
    onSend: fn(),
    billboard: {
      ...LOCAL,
      request: {
        ...LOCAL.request,
        speech: 'algo leve pra hoje, eu, a Vera e o Teo, sem nada de terror',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const paper = within(canvasElement).getByText(/^algo leve pra hoje/u)
    const narrow = window.innerWidth < 560
    await expect(getComputedStyle(paper).fontSize).toBe(
      narrow ? '16px' : '18px',
    )
    const box = paper.getBoundingClientRect()
    const row = paper.parentElement!.getBoundingClientRect()
    await expect(box.left).toBeGreaterThanOrEqual(row.left)
    await expect(box.right).toBeLessThanOrEqual(row.right)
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

export const WithSessionLinkInline: Story = {
  args: { ...Inline.args, sessionLink: LINK },
  play: WithSessionLink.play,
}

export const WithSessionLinkFullscreen: Story = {
  args: { ...Fullscreen.args, sessionLink: LINK },
  play: WithSessionLink.play,
}
