// The whole Cartaz: on the page, open and closed (the chosen film with its
// reactions, on its card or, without one, in a block above the cards),
// without sections, empty, short of films (#357); "Mostrar QR" with the
// Link da Sessão (#396); the Painel off its default on top (#495); a
// Session with a child, each card with the rating that let it in (#1094);
// the Refeito toast docked above the Enviar bar on a 390×844 phone (#1351).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Billboard } from './billboard'
import { CHOSEN_OUTSIDE, CLOSED, MODEL } from './billboard.fixture'
import { BILLBOARD } from './billboard.copy'
import { NEW_STICKER } from './session-marks'
import { AppShell } from './shell'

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

const headings = (canvasElement: HTMLElement, level: number) =>
  within(canvasElement)
    .getAllByRole('article')
    .map((card) => within(card).getByRole('heading', { level }).textContent)

/** One card per film in the screen's order, each under the title of its
 * Motivo, the NOVO sticker and the Aposta's stamp on their film only. */
const cardsUnderTheirMotivo = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  const [hours, salt] = canvas.getAllByRole('article')
  await expect(headings(canvasElement, 3)).toEqual([
    '1 As Horas Lentas',
    '2 Sal & Ferrugem',
  ])
  await expect(within(salt!).getByText(NEW_STICKER)).toBeInTheDocument()
  await expect(within(hours!).queryByText(NEW_STICKER)).toBeNull()
  const helena = canvas.getByRole('region', {
    name: 'Porque você e Iara gostam de Helena Prado',
  })
  const bet = canvas.getByRole('region', { name: 'Aposta' })
  await expect(within(helena).getAllByRole('article')).toEqual([hours])
  await expect(within(bet).getAllByRole('article')).toEqual([salt])
  await expect(
    within(helena)
      .getByRole('heading', { level: 2 })
      .compareDocumentPosition(hours!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  // Why it is a bet goes in its text: a hover `title` never opens on the
  // phone.
  const stamp = within(salt!).getByText(BILLBOARD.card.bet)
  await expect(stamp).not.toHaveAttribute('title')
  await expect(
    within(salt!).getByText(BILLBOARD.card.betHint),
  ).toBeInTheDocument()
  await expect(within(hours!).queryByText(BILLBOARD.card.bet)).toBeNull()
}

/** The cover and the title open the film page, and the Ficha técnica
 * sits in "Mais sobre", with no fold of its own (#572, #1039). */
const coverAndFicha = async (canvasElement: HTMLElement) => {
  const [first, second] = within(canvasElement).getAllByRole('article')
  const hours = within(first!)
  const cover = hours.getByRole('link', { name: 'Capa de As Horas Lentas' })
  await expect(cover).toHaveAttribute('href', '/filme/tt9000104')
  await expect(
    hours.getByRole('link', { name: 'As Horas Lentas' }),
  ).toHaveAttribute('href', '/filme/tt9000104')
  await expect(hours.getByRole('link', { name: /IMDb/ })).toHaveAttribute(
    'href',
    'https://www.imdb.com/title/tt9000104/',
  )
  // No dot or number on the case.
  await expect(within(cover).queryByRole('button')).toBeNull()
  await expect(
    within(cover.parentElement!.parentElement!).queryByText('8,3'),
  ).toBeNull()
  await expect(
    hours.getByRole('img', { name: 'Classificação indicativa: 12 anos' }),
  ).toBeVisible()
  const more = within(
    hours.getByText(BILLBOARD.marks.more('film')).closest('details')!,
  )
  await expect(
    more.getByText('Brasil · português · Marta Lume, Caio Pena, Lia Torres'),
  ).toBeInTheDocument()
  await expect(more.getByText('Helena Prado')).toBeInTheDocument()
  await expect(more.getByText('Nuno Brás')).toBeInTheDocument()
  await expect(hours.queryByText('Ficha técnica')).toBeNull()
  // A film with nothing known has neither badge nor Ficha.
  const salt = within(second!)
  await expect(salt.queryByRole('img', { name: /Classificação/ })).toBeNull()
  await expect(salt.queryByText('Ficha técnica')).toBeNull()
}

/** Enviar and the summary sit in the bar at the foot, apart from the
 * acrescentar, and Enviar is off until the first mark (#934). */
const sendBar = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  const bar = within(canvas.getByRole('region', { name: BILLBOARD.reply.bar }))
  const box = canvas.getByRole('region', { name: BILLBOARD.reply.title })
  const send = bar.getByRole('button', { name: BILLBOARD.reply.send })
  await expect(
    within(box).queryByRole('button', { name: BILLBOARD.reply.send }),
  ).toBeNull()
  await expect(
    box.compareDocumentPosition(
      canvas.getByRole('region', { name: BILLBOARD.reply.bar }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  await expect(send).toBeDisabled()
  await expect(bar.getByText(BILLBOARD.reply.hint)).toBeVisible()
  const swap = within(canvas.getAllByRole('article')[1]!).getByRole('button', {
    name: 'Trocar',
  })
  await userEvent.click(swap)
  await expect(send).toBeEnabled()
  await expect(bar.getByText('1 trocado')).toBeVisible()
  // Unmarked again, so the mark kept in the browser reaches no other story.
  await userEvent.click(swap)
  await expect(send).toBeDisabled()
}

export const Page: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await cardsUnderTheirMotivo(canvasElement)
    await coverAndFicha(canvasElement)
    await sendBar(canvasElement)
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

/** A section whose only line for its Presente weighs against the film
 * (#1348): the engine names the link alone, never "gosta de", and the line
 * says "pesa contra" after its text, as the film page does; her own
 * import is "seu Letterboxd". */
export const AgainstOnlySection: Story = {
  args: {
    billboard: {
      ...LOCAL,
      sections: LOCAL.sections.map((section, i) =>
        i === 0 ? { ...section, title: 'Dirigido por Helena Prado' } : section,
      ),
      films: LOCAL.films.map((film, i) =>
        i === 0
          ? {
              ...film,
              lines: [
                {
                  people: ['bruno'],
                  strength: 'moderate' as const,
                  text: 'deu 3 de 10 a Cais (2010), também de Helena Prado',
                  source: 'seu Letterboxd',
                  against: true,
                },
              ],
            }
          : film,
      ),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const section = canvas.getByRole('region', {
      name: 'Dirigido por Helena Prado',
    })
    const line = within(section).getByText('Cais', {
      selector: 'cite',
    }).parentElement!
    await expect(line).toHaveTextContent(
      /deu 3 de 10 a Cais \(2010\), também de Helena Prado pesa contra/u,
    )
    await expect(within(section).getByText('seu Letterboxd')).toBeVisible()
    await expect(canvas.queryByText(/gosta de Helena Prado/u)).toBeNull()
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
    const fold = canvasElement.querySelector<HTMLDetailsElement>('#painel')!
    await expect(fold.open).toBe(false)
    await userEvent.click(line)
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ou Desconhecido' }),
    ).toBeVisible()
  },
}

/** A Session from before the Motivos: the cards with no section. */
export const WithoutSections: Story = {
  args: { billboard: { ...LOCAL, sections: [] } },
  play: async ({ canvasElement }) => {
    const cards = within(canvasElement).getAllByRole('article')
    await expect(cards.some((card) => card.closest('section') !== null)).toBe(
      false,
    )
    await expect(headings(canvasElement, 2)).toEqual([
      '1 As Horas Lentas',
      '2 Sal & Ferrugem',
    ])
  },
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
    // No marks and no bar once the Session has its Feedback.
    await expect(canvas.getAllByRole('article')).toHaveLength(2)
    await expect(canvas.queryByRole('button', { name: 'Trocar' })).toBeNull()
    await expect(
      canvas.queryByRole('region', { name: BILLBOARD.reply.bar }),
    ).toBeNull()
  },
}

export const ClosedChosenWithoutCard: Story = {
  args: { billboard: local(CHOSEN_OUTSIDE) },
  play: async ({ canvasElement }) => {
    const block = within(
      within(canvasElement).getByRole('region', { name: 'Filme escolhido' }),
    )
    await expect(block.getByText('Curta da Madrugada (2010)')).toBeVisible()
    // Each line opens with her avatar, whose initial a screen reader skips.
    await expect(
      block.getAllByRole('listitem').map((li) => li.textContent),
    ).toEqual(['BVocê: deu 8 de 10', 'IIara: não gostou'])
    await expect(
      block.getByRole('img', { name: 'Classificação indicativa: 16 anos' }),
    ).toBeVisible()
    await expect(block.getByText('Brasil · português')).toBeVisible()
    await expect(within(canvasElement).getAllByRole('article')).toHaveLength(2)
  },
}

/** A show Sessão (#804): the marks say série where a film's say filme. */
export const Show: Story = {
  args: { billboard: { ...LOCAL, kind: 'show' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // In the Já vi sheet (#1409).
    await userEvent.click(
      within(canvas.getAllByRole('article')[0]!).getByRole('button', {
        name: 'Já vi',
      }),
    )
    await expect(
      canvas.getByRole('group', { name: 'Já vi a série 1' }),
    ).toBeVisible()
  },
}

export const Empty: Story = {
  args: { billboard: { ...LOCAL, films: [], sections: [], dropped: [] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(BILLBOARD.empty())).toBeVisible()
    await expect(canvas.queryByRole('form')).toBeNull()
  },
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
    const alert = within(canvasElement).getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert.textContent).toBe(SHORT.shortfall)
  },
}

/** A short list the year let in (#358, #1229): the request asked the
 * 1940s, and the second film came from outside them. */
const RELAXED = {
  ...LOCAL,
  request: { ...LOCAL.request, parts: ['entre 1940 e 1949'] },
  shortfall: 'Faltaram filmes; entrou 1 de fora de 1940 a 1949.',
  films: LOCAL.films.map((film, i) =>
    i === 1
      ? {
          ...film,
          chips: ['1951', ...film.chips.slice(1)],
          outsideRequest: 'de 1951',
        }
      : { ...film, chips: ['1944', ...film.chips.slice(1)] },
  ),
}

/** The Falta of a relaxed list is an alert, and the relaxed card says
 * what puts it outside the request (#1229). */
export const Relaxed: Story = {
  args: { billboard: RELAXED },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Cada um está marcado como fora do pedido.',
    )
    const [inside, outside] = canvas.getAllByRole('article')
    await expect(
      within(outside!).getByText('Fora do pedido: de 1951'),
    ).toBeVisible()
    await expect(within(inside!).queryByText(/Fora do pedido/u)).toBeNull()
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

/** A Session with a child of 8 (#1094): each card says the rating that
 * let it in and where it came from, and OMDb's absence reads as the
 * child's rule, in the badges' steps and with her age (#1212). */
export const WithChild: Story = {
  args: {
    billboard: {
      ...LOCAL,
      request: {
        ...LOCAL.request,
        parts: [...LOCAL.request.parts, 'com criança de 8 anos'],
        childMaxRating: '6',
        childAge: 8,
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
            : {
                rating: '10' as const,
                from: 'convertida do FSK 6 (Alemanha)',
              },
      })),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(
        'Criança de 8 anos: só entram filmes livres ou que outro país libera a partir de 6 anos, com classificação conhecida.',
      ),
    ).toBeVisible()
    await expect(
      canvas.getAllByText('classificação da Alemanha')[0],
    ).toBeVisible()
    await expect(canvas.getByText('ClassInd')).toBeVisible()
  },
}

/** Whether two boxes share any area. */
const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Right after Enviar, in the app's shell on a 390×844 phone (#1351): the
 * Refeito, in the ok Notice's look, sits above the Enviar bar, never over
 * it, and goes as soon as she types in the acrescentar. */
export const RedoneAboveTheBar: Story = {
  args: { justSent: true },
  parameters: {
    layout: 'fullscreen',
    viewport: {
      options: {
        phone390: {
          name: 'Phone 390×844',
          styles: { width: '390px', height: '844px' },
          type: 'mobile',
        },
      },
    },
  },
  globals: { viewport: { value: 'phone390', isRotated: false } },
  render: (args) => (
    <AppShell
      owner={{ name: 'Bruno', person: 'bruno', admin: false, email: '' }}
      path="/sessoes"
      alert={null}
    >
      <main className="p-lg">
        <Billboard {...args} />
      </main>
    </AppShell>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const bar = canvasElement.querySelector('[data-action-bar]') as Element
    const toast = canvasElement.querySelector('.ds-toast') as Element
    await expect(toast).toHaveTextContent(/^Refeito:/)
    // The shell measured the bar, and the toast rose above it.
    await waitFor(() =>
      expect(
        overlap(toast.getBoundingClientRect(), bar.getBoundingClientRect()),
      ).toBe(false),
    )
    await userEvent.type(
      canvas.getByRole('textbox', { name: /Acrescentar/ }),
      'c',
    )
    await expect(canvasElement.querySelector('.ds-toast')).toBeNull()
    await userEvent.clear(canvas.getByRole('textbox', { name: /Acrescentar/ }))
  },
}
