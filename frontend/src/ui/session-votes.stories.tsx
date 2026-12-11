// The group swipe: one film at a time, Não or Sim, the recap, her Ordem,
// and the night's list after the Votos went.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
import { VoteCards, VoteScreen } from './session-votes'
import { VOTES } from './session-votes.copy'
import { NEW_STICKER } from './session-marks'
import { REWATCH } from './billboard-rewatch.copy'
import {
  GUEST_AFTER as AFTER,
  GUEST_DECK as DECK,
  OWNER_DECK,
} from './session-votes.fixture'
import { VIEW } from './session-link.fixture'
import { PARTICIPATION } from './session-link.copy'
import { FILM_PAGE } from './film-page.copy'
import { QueryClientProvider } from '@tanstack/react-query'
import { filmPagesClient } from './session-votes.fixture'

const LINK = { sessao: '2026-11-20-iara', chave: 'k', presente: 'iara' }
const HOME = '/participar?sessao=2026-11-20-iara&chave=k&presente=iara'
const VOTE = '/participar/votar?sessao=2026-11-20-iara&chave=k&presente=iara'
const QUESTIONS = '/participar/perguntas?sessao=2026-11-20-iara&chave=k'

const linkTexts = (canvasElement: HTMLElement) =>
  within(canvasElement)
    .getAllByRole('link')
    .map((a) => a.getAttribute('aria-label') ?? a.textContent)

const meta = {
  component: VoteScreen,
  args: {
    deck: DECK,
    search: LINK,
    home: HOME,
    owner: 'Bruno',
    questions: QUESTIONS,
    voter: VIEW.selected,
  },
  // The swipe in progress is kept in localStorage per Sessão and Presente
  // (#967): each story starts on a fresh deck.
  beforeEach: () => localStorage.clear(),
  // The link's page column, as `routes/participar.tsx` lays it out.
  decorators: [
    // The film's sheet reads its page (#1534): here, from a filled cache.
    (Story) => (
      <QueryClientProvider client={filmPagesClient()}>
        <Story />
      </QueryClientProvider>
    ),
    (Story) => (
      <div className="min-h-dvh bg-canvas">
        <main className="mx-auto flex w-full max-w-[640px] flex-col gap-xl px-2xl py-3xl max-[480px]:px-lg">
          <Story />
        </main>
      </div>
    ),
  ],
} satisfies Meta<typeof VoteScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Taps the button named `name` once it is there and on: a card answered
 * flies off first, and the buttons wait until it is gone (#420). */
async function tap(canvas: ReturnType<typeof within>, name: string) {
  const button = await canvas.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  await userEvent.click(button)
}

export const Deck: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'O Farol de Areia' }),
    ).toBeVisible()
    // No text above the card: "?" opens the tutorial (#1341).
    await expect(
      await canvas.findByRole('button', { name: VOTES.help }),
    ).toBeVisible()
    await tap(canvas, VOTES.yes)
    await expect(
      await canvas.findByRole('heading', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
  },
}

/** A drag past the line to the right (#1340): the whole screen green,
 * SIM on the card, the Sim button lit; letting go throws the card. */
export const DraggedPastTheLine: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = canvasElement.ownerDocument
    const card = canvas.getByRole('article')
    // A synthetic pointer is no live one for the browser to capture.
    card.setPointerCapture = () => undefined
    const { left, top, width } = card.getBoundingClientRect()
    const at = (dx: number) => ({
      clientX: left + width / 2 + dx,
      clientY: top + 100,
      pointerId: 1,
      button: 0,
    })
    await fireEvent.pointerDown(card, at(0))
    await fireEvent.pointerMove(card, at(20))
    await fireEvent.pointerMove(card, at(width))
    // The card's stamp, not the Sim button's word nor the rule's.
    await expect(
      canvas.getByText(VOTES.stampYes, { selector: 'article span' }),
    ).toBeVisible()
    const tint = page.querySelector<HTMLElement>('[data-swipe-tint="yes"]')
    await expect(Number(tint?.style.opacity)).toBeGreaterThan(0.4)
    await fireEvent.pointerUp(card, at(width))
    await expect(
      await canvas.findByRole('heading', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
  },
}

/** A tap on Não plays the same (#1340): the card flies left with NÃO on
 * a red screen, and the next one comes up. */
export const TappedNo: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: VOTES.no }))
    await expect(
      canvasElement.ownerDocument.querySelector('[data-swipe-tint="no"]'),
    ).not.toBeNull()
    await expect(
      await canvas.findByRole('heading', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
  },
}

/** The Dono's deck: her own Nota prevista on the card, and everyone's
 * lines on the sheet (#377). */
export const OwnerSheet: Story = {
  args: { deck: OWNER_DECK },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: VOTES.more }))
    const page = within(canvasElement.ownerDocument.body)
    // The sheet over the deck, which is a dialog too.
    const sheet = page.getByRole('dialog', { name: FILM_PAGE.sheetTitle.film })
    await expect(sheet).toBeVisible()
    // The whole film page (#1534), and a tab per Presente.
    await expect(
      await within(sheet).findByRole('heading', {
        name: OWNER_DECK.films[0]?.title,
      }),
    ).toBeVisible()
    await expect(
      within(sheet).getByRole('tab', { name: 'Iara' }),
    ).toBeInTheDocument()
  },
}

/** Vi e gostei goes at once, as no rewatch (#1510): "Já vi, mas
 * reveria" is only in the film's sheet, and the recap marks it. */
export const SeenAgain: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: VOTES.more }))
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog', {
        name: FILM_PAGE.sheetTitle.film,
      }),
    )
    await userEvent.click(sheet.getByRole('button', { name: REWATCH.sheet }))
    await userEvent.click(sheet.getByRole('button', { name: VOTES.yes }))
    for (const name of [VOTES.no, VOTES.yes]) await tap(canvas, name)
    await expect(
      await canvas.findByRole('heading', { name: VOTES.summary(2, 1) }),
    ).toBeVisible()
    await expect(canvas.getByText(REWATCH.label)).toBeVisible()
  },
}

/** Back after her Votos: the film that came in since has NOVO (#380). */
export const NewFilm: Story = {
  args: { deck: AFTER },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Ponte Aérea' }),
    ).toBeVisible()
    // Not `toBeVisible`: the sticker comes in from transparent.
    await expect(canvas.getByText(NEW_STICKER)).toBeInTheDocument()
  },
}

export const Recap: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const name of [VOTES.yes, VOTES.no, VOTES.yes]) await tap(canvas, name)
    await expect(
      await canvas.findByRole('heading', { name: VOTES.summary(2, 1) }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('heading', { level: 1, name: VOTES.review }),
    ).toBeVisible()
    await expect(
      canvas.getByText(VOTES.leaving(['Pequenos Milagres'])),
    ).toBeVisible()
    // Each row shows only her Voto, and "mudar" opens the four (#1457).
    const row = within(
      canvas.getByRole('group', { name: VOTES.voteOn('Pequenos Milagres') }),
    )
    await expect(row.getByText(VOTES.no)).toBeVisible()
    await userEvent.click(
      row.getByRole('button', { name: VOTES.changeOn('Pequenos Milagres') }),
    )
    await expect(row.getByRole('button', { name: VOTES.no })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(row.getByRole('button', { name: VOTES.yes }))
    await expect(
      canvas.getByRole('heading', { name: VOTES.summary(3, 0) }),
    ).toBeVisible()
  },
}

/** Her Ordem (#379): three yes films, the handle moves the last one up. */
export const Ranking: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const name of [VOTES.yes, VOTES.yes, VOTES.yes, VOTES.rankStart])
      await tap(canvas, name)
    await expect(
      canvas.getByRole('heading', { level: 1, name: VOTES.rankPage }),
    ).toBeVisible()
    canvas
      .getByRole('button', { name: VOTES.rankMove('Noite de Estreia', 3, 3) })
      .focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect(
      canvas.getByRole('button', {
        name: VOTES.rankMove('Noite de Estreia', 2, 3),
      }),
    ).toBeVisible()
    await expect(canvas.getByRole('button', { name: VOTES.send })).toBeVisible()
  },
}

/** Sent: she is done, whatever comes in later (#939). */
export const Sent: Story = {
  args: { deck: AFTER, search: { ...LINK, feito: 'regerada' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(VOTES.after)).toBeVisible()
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      VOTES.sent,
    )
    // No "Cada não" after a single não: the line under the list names
    // what left (pass 5 F3).
    await expect(canvas.getByRole('status').textContent).toBe(
      'Pronto, seus votos contaram e a lista da noite foi refeita.',
    )
    await expect(canvas.queryByRole('form')).toBeNull()
    await expect(canvas.queryByText(/antes do seu sim/u)).toBeNull()
    // What came in later is an optional extra, before the Perguntas.
    await expect(canvas.getAllByText(PARTICIPATION.arrived)).toHaveLength(1)
    await expect(linkTexts(canvasElement)).toEqual([
      'Votar no que chegou',
      VOTES.questions,
      VOTES.revote,
    ])
    await expect(
      canvas.getByRole('link', { name: 'Votar no que chegou' }),
    ).toHaveAttribute('href', VOTE)
  },
}

/** Sent from a deck that went stale: another Presente's não had taken a
 * film out before her sim on it arrived. */
export const SentLate: Story = {
  args: {
    deck: { ...AFTER, stale: ['Quermesse'] },
    search: { ...LINK, feito: 'regerada' },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(VOTES.stale(['Quermesse'])),
    ).toBeVisible()
  },
}

export const AllVoted: Story = {
  args: {
    deck: {
      ...AFTER,
      films: AFTER.films.map((f) => ({ ...f, mine: 'yes' as const })),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      VOTES.sent,
    )
    // The same order as the film list: the "Se quiser" rows, then Mudar
    // votos as a quiet link (#1355), and who sees the answers.
    await expect(linkTexts(canvasElement)).toEqual([
      VOTES.questions,
      VOTES.revote,
    ])
    await expect(
      canvas.getByText(PARTICIPATION.questionsLead('Bruno')),
    ).toBeVisible()
    await expect(canvas.queryByRole('form')).toBeNull()
    await expect(canvas.getAllByText('Você topou')).toHaveLength(
      AFTER.films.length,
    )
    await expect(
      canvas.getByRole('link', { name: VOTES.questions }),
    ).toHaveAttribute('href', QUESTIONS)
    await expect(
      canvas.getByRole('link', { name: VOTES.revote }),
    ).toHaveAttribute('href', `${VOTE}&mudar=true`)
  },
}

/** No Perguntas left: only Mudar votos. */
export const AllVotedNoQuestions: Story = {
  args: { ...AllVoted.args, questions: undefined },
  play: async ({ canvasElement }) => {
    await expect(linkTexts(canvasElement)).toEqual([VOTES.revote])
  },
}

/** Mudar votos: her Votos come back chosen, on the recap (#340). */
export const Revote: Story = {
  args: {
    deck: {
      ...AFTER,
      films: AFTER.films.map((f, i) => ({
        ...f,
        mine: i === 0 ? ('no' as const) : ('yes' as const),
      })),
    },
    search: { ...LINK, mudar: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: VOTES.review }),
    ).toBeVisible()
    await expect(canvas.getByText(VOTES.kept)).toBeVisible()
  },
}

export const Failure: Story = {
  args: { search: { ...LINK, erro: 'falha' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: VOTES.stuck.falha,
      }),
    ).toBeVisible()
    // It names the Dono and leaves only the list.
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert').textContent).toBe(
      VOTES.refusals.falha('Bruno'),
    )
    await expect(canvas.queryByRole('form')).toBeNull()
    await expect(
      canvas.getAllByRole('link').map((a) => a.getAttribute('href')),
    ).toEqual([HOME])
  },
}

/** The Votos were counted; the redo was not: the title and the alert. */
export const RedoFailed: Story = {
  args: { deck: AFTER, search: { ...LINK, erro: 'regerar' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      VOTES.stuck.regerar,
    )
    await expect(canvas.getByRole('alert').textContent).toBe(
      VOTES.refusals.regerar('Bruno'),
    )
  },
}

export const WithoutLink: Story = {
  args: { deck: null, search: {}, home: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('form')).toBeNull()
    await expect(canvas.queryByRole('link', { name: VOTES.list })).toBeNull()
  },
}

/** The link reads, the deck does not: the way back to the link's list. */
export const WithoutDeck: Story = {
  args: { deck: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      VOTES.title,
    )
    await expect(
      canvas.getByRole('link', { name: VOTES.list }),
    ).toHaveAttribute('href', HOME)
  },
}

export const Cards: Story = {
  render: () => <VoteCards deck={DECK} action="/participar/votos?sessao=s" />,
}

/** Her first swipe (#1341): the tutorial over the deck, the example card
 * playing Sim and the Sim button lit; Próximo through the four moves to
 * the rule, and Começar leaves the deck. */
export const FirstTime: Story = {
  render: () => (
    <VoteCards
      deck={DECK}
      action="/participar/votos?sessao=s"
      tutorial={{ due: true, done: () => {} }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    const { tutorial } = VOTES
    await expect(
      await page.findByRole('heading', { name: tutorial.yes.title }),
    ).toBeVisible()
    for (const step of [tutorial.no, tutorial.like, tutorial.dislike]) {
      await userEvent.click(page.getByRole('button', { name: tutorial.next }))
      await expect(
        page.getByRole('heading', { name: step.title }),
      ).toBeVisible()
    }
    await userEvent.click(page.getByRole('button', { name: tutorial.next }))
    await expect(page.getByText(tutorial.ruleText)).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: tutorial.start }))
    await expect(
      page.getByRole('heading', { name: 'O Farol de Areia' }),
    ).toBeVisible()
  },
}
