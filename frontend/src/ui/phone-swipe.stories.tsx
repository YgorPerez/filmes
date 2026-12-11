// The same-phone swipe (#1482): Bruno's phone goes around the sofa, a
// Presente at a time, each on the same N films, until the first film
// everyone said sim to, the match (#1511).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import type { PhoneDeck } from '#/platform/phone-swipe'
import { PhoneLoading, PhoneSwipe } from './phone-swipe'
import { PHONE_SWIPE } from './phone-swipe.copy'
import { VOTES } from './session-votes.copy'
import { OWNER_DECK } from './session-votes.fixture'
import { PEOPLE } from './session-link.fixture'

const DECK: PhoneDeck = {
  version: OWNER_DECK.version,
  films: OWNER_DECK.films,
  people: OWNER_DECK.people,
  turns: PEOPLE.slice(0, 2),
}

const ALONE: PhoneDeck = { ...DECK, turns: PEOPLE.slice(0, 1) }

const meta = {
  component: PhoneSwipe,
  args: {
    deck: DECK,
    session: '2026-11-20-iara',
    send: fn(async () => true),
    more: fn(async (): Promise<PhoneDeck | null> => DECK),
    confirm: fn(async () => undefined),
    close: fn(),
  },
  // The tutorial shows once per device: each story starts past it, but
  // the one that shows it.
  beforeEach: () => {
    localStorage.clear()
    localStorage.setItem('filmes-swipe-tutorial', 'visto')
  },
} satisfies Meta<typeof PhoneSwipe>

export default meta

type Story = StoryObj<typeof meta>

/** The whole page, the dialog included: it is in the top layer. */
const page = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body)

/** Taps `name` once it is on: a card answered flies off first. */
async function tap(canvas: ReturnType<typeof within>, name: string) {
  const button = await canvas.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  await userEvent.click(button)
}

/** Answers the cards on screen, in order, waiting for each one. */
async function answer(
  canvas: ReturnType<typeof within>,
  titles: readonly string[],
  votes: readonly ('Sim' | 'Não')[],
) {
  for (const [i, title] of titles.entries()) {
    await expect(
      await canvas.findByRole('heading', { name: title }),
    ).toBeVisible()
    await tap(canvas, votes[i] === 'Sim' ? VOTES.yes : VOTES.no)
  }
}

export const TwoPeopleMatch: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(
      canvas,
      ['O Farol de Areia', 'Pequenos Milagres', 'Noite de Estreia'],
      ['Sim', 'Não', 'Sim'],
    )
    // The hand-off hides the votes: only whose turn it is.
    await expect(
      await canvas.findByRole('heading', {
        name: PHONE_SWIPE.handoff.title('Iara'),
      }),
    ).toBeVisible()
    await expect(canvas.queryByText('O Farol de Areia')).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.handoff.start('Iara') }),
    )
    // Iara votes on the same films; her sim on one Bruno said sim to is
    // the match, and tonight's film.
    await answer(
      canvas,
      ['O Farol de Areia', 'Pequenos Milagres', 'Noite de Estreia'],
      ['Não', 'Não', 'Sim'],
    )
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.match.title }),
    ).toBeVisible()
    await expect(canvas.getByText('Bruno e Iara toparam.')).toBeVisible()
    await expect(canvas.getByText(PHONE_SWIPE.match.closed)).toBeVisible()
    await waitFor(() => expect(args.confirm).toHaveBeenCalledWith('tt9000701'))
    await expect(args.send).toHaveBeenCalledWith(
      expect.objectContaining({
        person: 'bruno',
        yes: ['tt9000101', 'tt9000701'],
      }),
    )
    await expect(args.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        person: 'iara',
        yes: ['tt9000701'],
      }),
    )
  },
}

export const Alone: Story = {
  args: { deck: ALONE },
  play: async ({ canvasElement }) => {
    const canvas = page(canvasElement)
    await answer(
      canvas,
      ['O Farol de Areia', 'Pequenos Milagres'],
      ['Não', 'Sim'],
    )
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.match.alone }),
    ).toBeVisible()
    await expect(canvas.queryByText(/toparam/u)).toBeNull()
    // The match ends the voting: the way out is the Cartaz.
    await expect(
      canvas.getByRole('button', { name: PHONE_SWIPE.cartaz }),
    ).toBeVisible()
  },
}

export const NotHere: Story = {
  args: { deck: { ...DECK, turns: PEOPLE } },
  play: async ({ canvasElement }) => {
    const canvas = page(canvasElement)
    await answer(
      canvas,
      ['O Farol de Areia', 'Pequenos Milagres', 'Noite de Estreia'],
      ['Não', 'Sim', 'Não'],
    )
    await userEvent.click(
      await canvas.findByRole('button', {
        name: PHONE_SWIPE.handoff.away('Iara'),
      }),
    )
    await expect(
      await canvas.findByRole('heading', {
        name: PHONE_SWIPE.handoff.title('Quim'),
      }),
    ).toBeVisible()
    // Without Quim too, Bruno is the last here: his first sim is the
    // match, the light version, since he chose alone.
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.handoff.away('Quim') }),
    )
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.match.alone }),
    ).toBeVisible()
    await expect(
      canvas.getByText('Pequenos Milagres', { selector: 'p' }),
    ).toBeVisible()
  },
}

export const ReplacedForTheNext: Story = {
  args: {
    deck: { ...DECK, films: DECK.films.slice(0, 1) },
    // Bruno's não took O Farol de Areia out: Iara's deck has the film in
    // its place.
    more: fn(async () => ({ ...DECK, films: DECK.films.slice(1, 2) })),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Não'])
    await expect(
      await canvas.findByRole('heading', {
        name: PHONE_SWIPE.handoff.title('Iara'),
      }),
    ).toBeVisible()
    await expect(args.more).toHaveBeenCalledOnce()
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.handoff.start('Iara') }),
    )
    await answer(canvas, ['Pequenos Milagres'], ['Sim'])
    // No film had everyone's sim: the Ordem, on the link, is the
    // fallback.
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.empty.title }),
    ).toBeVisible()
  },
}

export const ListRanOut: Story = {
  args: {
    deck: { ...ALONE, films: DECK.films.slice(0, 1) },
    more: fn(async () => null),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Não'])
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.empty.title }),
    ).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.cartaz }),
    )
    await expect(args.close).toHaveBeenCalledOnce()
  },
}

export const Tutorial: Story = {
  beforeEach: () => {
    localStorage.clear()
  },
  play: async ({ canvasElement }) => {
    const canvas = page(canvasElement)
    await tap(canvas, VOTES.tutorial.skip)
    await expect(
      await canvas.findByRole('heading', { name: 'O Farol de Areia' }),
    ).toBeVisible()
    await expect(localStorage.getItem('filmes-swipe-tutorial')).toBe('visto')
  },
}

export const Loading: StoryObj<typeof PhoneLoading> = {
  render: () => <PhoneLoading close={() => {}} />,
  play: async ({ canvasElement }) => {
    await expect(
      await page(canvasElement).findByRole('heading', {
        name: PHONE_SWIPE.loading.title,
      }),
    ).toBeVisible()
  },
}
