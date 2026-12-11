// The same-phone swipe (#1482, #1530): Bruno's phone goes around the
// sofa, a Presente at a time, turn after turn, each the engine's deck for
// her (the others' sins first), until the first film everyone said sim to,
// the match (#1511, #1529).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import type { DealAsk, PhoneDeal, PhoneFilm } from '#/platform/phone-swipe'
import { PhoneLoading, PhoneSwipe } from './phone-swipe'
import type { SavedTurns } from './phone-saved'
import { PHONE_SWIPE } from './phone-swipe.copy'
import { VOTES } from './session-votes.copy'
import { VOTE_ASK } from './vote-ask.copy'
import { OWNER_DECK } from './session-votes.fixture'
import { PEOPLE } from './session-link.fixture'

const film = (i: number, yes: readonly string[] = []): PhoneFilm => ({
  ...OWNER_DECK.films[i]!,
  yes,
})

const BASE = {
  people: OWNER_DECK.people,
  turns: PEOPLE.slice(0, 2),
  match: null,
  most: null,
  tonight: null,
}

const turn = (person: string, films: PhoneFilm[]): PhoneDeal => ({
  ...BASE,
  person,
  films,
})

/** The server's deals, one per ask, in order; then nothing. */
const dealing = (...deals: (PhoneDeal | null)[]) => {
  // The same ask gets the same deal: StrictMode asks twice.
  const given = new Map<string, PhoneDeal | null>()
  return fn(async (ask: DealAsk) => {
    const key = JSON.stringify(ask)
    if (!given.has(key)) given.set(key, deals[given.size] ?? null)
    return given.get(key) ?? null
  })
}

const meta = {
  component: PhoneSwipe,
  args: {
    session: '2026-11-20-iara',
    resume: null,
    deal: dealing(
      turn('bruno', [film(0), film(1), film(2)]),
      turn('iara', [film(0, ['bruno']), film(2, ['bruno'])]),
    ),
    send: fn(async () => true),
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
    // The hand-off hides the votes: whose turn, and how many films.
    await expect(
      await canvas.findByRole('heading', {
        name: PHONE_SWIPE.handoff.title('Iara'),
      }),
    ).toBeVisible()
    // Her deck loads while the phone changes hands (#1584).
    await expect(
      await canvas.findByText(PHONE_SWIPE.handoff.task(2)),
    ).toBeVisible()
    await expect(canvas.queryByText('Pequenos Milagres')).toBeNull()
    await expect(args.deal).toHaveBeenLastCalledWith({
      after: 'bruno',
      again: false,
      away: [],
    })
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.handoff.start('Iara') }),
    )
    // Iara's deck starts with Bruno's sins; her sim on one is the match,
    // and tonight's film.
    await answer(
      canvas,
      ['O Farol de Areia', 'Noite de Estreia'],
      ['Não', 'Sim'],
    )
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.match.title }),
    ).toBeVisible()
    await expect(canvas.getByText('Bruno e Iara toparam.')).toBeVisible()
    await waitFor(() => expect(args.confirm).toHaveBeenCalledWith('tt9000701'))
    await expect(args.send).toHaveBeenCalledWith(
      expect.objectContaining({
        person: 'bruno',
        deck: ['tt9000101', 'tt9000601', 'tt9000701'],
        yes: ['tt9000101', 'tt9000701'],
      }),
    )
    await expect(args.send).toHaveBeenLastCalledWith(
      expect.objectContaining({ person: 'iara', yes: ['tt9000701'] }),
    )
  },
}

export const Alone: Story = {
  args: {
    deal: dealing({
      ...turn('bruno', [film(0), film(1)]),
      turns: PEOPLE.slice(0, 1),
    }),
  },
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

export const OnlyNosGoAgain: Story = {
  args: {
    deal: dealing(
      turn('bruno', [film(0)]),
      turn('bruno', [film(1), film(2)]),
      turn('iara', [film(1, ['bruno'])]),
    ),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Não'])
    // No sim yet: more films for Bruno, no hand-off.
    await expect(
      await canvas.findByRole('heading', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
    await expect(canvas.getByText(PHONE_SWIPE.again(2))).toBeVisible()
    // A batch of 5 at most (#1586).
    await expect(args.deal).toHaveBeenLastCalledWith({
      after: 'bruno',
      again: true,
      away: [],
      batch: true,
    })
    await answer(
      canvas,
      ['Pequenos Milagres', 'Noite de Estreia'],
      ['Sim', 'Não'],
    )
    await expect(
      await canvas.findByRole('heading', {
        name: PHONE_SWIPE.handoff.title('Iara'),
      }),
    ).toBeVisible()
    await expect(
      await canvas.findByText(PHONE_SWIPE.handoff.task(1)),
    ).toBeVisible()
  },
}

/** Iara's deck comes only after she tapped Começar: the hand-off showed
 * at once, and her cards load (#1584). */
let release: () => void = () => undefined
export const StartsBeforeHerCards: Story = {
  args: {
    deal: fn(async (ask: DealAsk) => {
      if (ask.after === null) return turn('bruno', [film(0)])
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return turn('iara', [film(0, ['bruno'])])
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Sim'])
    await userEvent.click(
      await canvas.findByRole('button', {
        name: PHONE_SWIPE.handoff.start('Iara'),
      }),
    )
    await expect(
      await canvas.findByText(PHONE_SWIPE.loading.cards.lead),
    ).toBeVisible()
    release()
    await expect(
      await canvas.findByRole('heading', { name: 'O Farol de Areia' }),
    ).toBeVisible()
  },
}

/** Her deck and her batch with no sim, and nobody waits after her:
 * Nada agradou? (#1586). Each não went the moment she tapped it. */
export const NothingPleased: Story = {
  args: {
    deal: dealing(
      {
        ...turn('bruno', [film(0)]),
        turns: PEOPLE.slice(0, 1),
        moods: ['leve', 'tenso'],
      },
      { ...turn('bruno', [film(1)]), turns: PEOPLE.slice(0, 1) },
    ),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Não'])
    await answer(canvas, ['Pequenos Milagres'], ['Não'])
    await expect(
      await canvas.findByRole('heading', { name: VOTE_ASK.title }),
    ).toBeVisible()
    // Option draws the chip over a transparent checkbox: the box is there,
    // its label is what shows.
    const leve = canvas.getByRole('checkbox', { name: 'leve' })
    await expect(leve).toBeEnabled()
    await expect(leve.closest('label')).toBeVisible()
    await waitFor(() =>
      expect(args.send).toHaveBeenCalledWith(
        expect.objectContaining({ person: 'bruno', no: ['tt9000601'] }),
      ),
    )
  },
}

/** Nada agradou? while Iara still waits for her turn: Bruno passes it on
 * (#1643), and only the last one asks for another list. */
export const PassTheTurn: Story = {
  args: {
    deal: dealing(
      turn('bruno', [film(0)]),
      turn('bruno', [film(1)]),
      turn('iara', [film(2)]),
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Não'])
    await answer(canvas, ['Pequenos Milagres'], ['Não'])
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.pass.title }),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: VOTE_ASK.send }),
    ).not.toBeInTheDocument()
    await tap(canvas, PHONE_SWIPE.pass.button('Iara'))
    await expect(
      await canvas.findByRole('heading', {
        name: PHONE_SWIPE.handoff.title('Iara'),
      }),
    ).toBeVisible()
  },
}

export const NotHere: Story = {
  args: {
    deal: dealing(
      { ...turn('bruno', [film(0), film(1)]), turns: PEOPLE },
      { ...turn('iara', [film(1, ['bruno'])]), turns: PEOPLE },
      { ...turn('quim', [film(1, ['bruno'])]), turns: PEOPLE },
      { ...BASE, turns: PEOPLE, person: null, films: [], match: film(1) },
    ),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(
      canvas,
      ['O Farol de Areia', 'Pequenos Milagres'],
      ['Não', 'Sim'],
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
    // Without Quim too, Bruno is the last here: his sim is the match, the
    // light version, since he chose alone.
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.handoff.away('Quim') }),
    )
    await expect(args.deal).toHaveBeenLastCalledWith({
      after: 'quim',
      again: false,
      away: ['iara', 'quim'],
    })
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.match.alone }),
    ).toBeVisible()
    await expect(
      canvas.getByText('Pequenos Milagres', { selector: 'p' }),
    ).toBeVisible()
  },
}

export const MostSinsWin: Story = {
  args: {
    deal: dealing(turn('bruno', [film(0)]), {
      ...BASE,
      person: null,
      films: [],
      most: film(0),
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Sim'])
    // Nobody has a film left: the one with the most sins is tonight's.
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.match.most }),
    ).toBeVisible()
    await expect(canvas.getByText(PHONE_SWIPE.match.mostLead)).toBeVisible()
    await waitFor(() => expect(args.confirm).toHaveBeenCalledWith('tt9000101'))
  },
}

export const NoSimAtAll: Story = {
  args: {
    deal: dealing(turn('bruno', [film(0)]), {
      ...BASE,
      person: null,
      films: [],
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await answer(canvas, ['O Farol de Areia'], ['Não'])
    await expect(
      await canvas.findByRole('heading', { name: PHONE_SWIPE.out.title }),
    ).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: PHONE_SWIPE.cartaz }),
    )
    await expect(args.close).toHaveBeenCalledOnce()
    await expect(args.confirm).not.toHaveBeenCalled()
  },
}

/** Bruno left on his second card: the flow reopens there (#1530). */
const KEPT: SavedTurns = {
  turns: {
    people: ['bruno', 'iara'],
    away: [],
    person: 'bruno',
    deck: [film(0), film(1), film(2)],
    answers: ['yes'],
    again: false,
    ask: { after: null, again: false },
    screen: 'cards',
    film: null,
    confirmed: false,
  },
  rewatch: [],
  people: OWNER_DECK.people,
  voters: PEOPLE.slice(0, 2),
}

export const BackToTheVoting: Story = {
  args: { resume: KEPT },
  play: async ({ canvasElement, args }) => {
    const canvas = page(canvasElement)
    await expect(
      await canvas.findByRole('heading', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
    await expect(args.deal).not.toHaveBeenCalled()
    const kept = JSON.parse(
      localStorage.getItem('filmes-votacao:2026-11-20-iara') ?? '{}',
    ) as Partial<SavedTurns>
    await expect(kept.turns?.answers).toEqual(['yes'])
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
