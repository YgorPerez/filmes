// @vitest-environment happy-dom
// The swipe's nãos saved as she taps them, her batch of 5 when her deck
// ends with no sim, Nada agradou? after a batch with none, and Desfazer
// (#1586).
import {
  cleanup,
  render as plainRender,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactElement, ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { VOTES } from './session-votes.copy'
import { VoteCards } from './session-votes'
import { VOTE_ASK } from './vote-ask.copy'
import type { LiveVotes } from './vote-live'
import { GUEST_DECK as DECK, filmPagesClient } from './session-votes.fixture'

vi.mock('#/content/session-link', async (original) => ({
  ...(await original<typeof import('#/content/session-link')>()),
  markSwipeTutorial: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function render(ui: ReactElement) {
  const client = filmPagesClient()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return plainRender(ui, { wrapper })
}

type Film = (typeof DECK.round)[number]

/** Films for her batch: the deck's first, under other ids and titles. */
const more = (n: number, from = 0): Film[] =>
  Array.from({ length: n }, (_, i) => ({
    ...DECK.round[0]!,
    id: `tt80000${String(from + i).padStart(2, '0')}`,
    title: `Mais um ${from + i + 1}`,
  }))

function liveOf(rounds: Film[][], replacements: string[] = []) {
  const calls = { no: [] as string[], undo: [] as string[], rounds: 0 }
  const live: LiveVotes<Film> = {
    no: (film) => {
      calls.no.push(film)
      return Promise.resolve(true)
    },
    undo: (film) => {
      calls.undo.push(film)
      return Promise.resolve(replacements)
    },
    round: () => Promise.resolve(rounds[calls.rounds++] ?? []),
  }
  return { live, calls }
}

const posted = () =>
  [...new FormData(document.querySelector('form')!)].filter(
    ([name]) => name !== 'deck',
  )

const deck = { ...DECK, moods: ['leve', 'tenso'] }

/** Taps the button named `name`, `times` times. */
async function tap(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  times: number,
) {
  for (let i = 0; i < times; i++)
    await user.click(screen.getByRole('button', { name }))
}

it('each não is saved at once, and a deck with no sim brings 5 films more', async () => {
  const user = userEvent.setup()
  const { live, calls } = liveOf([[...DECK.round, ...more(6)]])
  render(<VoteCards deck={deck} action="/participar/votos" live={live} />)

  await user.click(screen.getByRole('button', { name: VOTES.no }))
  await waitFor(() => expect(calls.no).toEqual([DECK.round[0]!.id]))
  await tap(user, VOTES.no, DECK.round.slice(1).length)

  // The batch: 5 films she did not have, at the end of her deck.
  expect(await screen.findByRole('heading', { name: 'Mais um 1' })).toBeTruthy()
  expect(screen.getByText(VOTES.of(4, 8))).toBeTruthy()
  expect(calls.no).toEqual(DECK.round.map((f) => f.id))
  // The server has her nãos: the form does not send them again.
  expect(posted()).toEqual([['versao', String(DECK.version)]])
})

it('a batch with no sim either asks Nada agradou? instead of a third', async () => {
  const user = userEvent.setup()
  const { live, calls } = liveOf([more(5), more(5, 5)])
  render(<VoteCards deck={deck} action="/participar/votos" live={live} />)

  await tap(user, VOTES.no, DECK.round.length)
  await screen.findByRole('heading', { name: 'Mais um 1' })
  await tap(user, VOTES.no, 5)

  expect(
    await screen.findByRole('heading', { name: VOTE_ASK.title }),
  ).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'leve' })).toBeTruthy()
  expect(screen.getByRole('textbox', { name: /Pedido/u })).toBeTruthy()
  expect(calls.rounds).toBe(1)
})

it('a sim in the deck sends, with no batch', async () => {
  const user = userEvent.setup()
  const { live, calls } = liveOf([more(5)])
  render(<VoteCards deck={deck} action="/participar/votos" live={live} />)

  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await tap(user, VOTES.no, DECK.round.slice(1).length)

  expect(screen.getByRole('button', { name: VOTES.send })).toBeTruthy()
  expect(calls.rounds).toBe(0)
})

it('Desfazer takes the saved não back, and a batch not reached is worked out again', async () => {
  const user = userEvent.setup()
  const { live, calls } = liveOf([more(5), more(5, 5)])
  render(<VoteCards deck={deck} action="/participar/votos" live={live} />)

  await user.click(screen.getByRole('button', { name: VOTES.no }))
  await user.click(screen.getByRole('button', { name: VOTES.back }))
  await waitFor(() => expect(calls.undo).toEqual([DECK.round[0]!.id]))

  await tap(user, VOTES.no, DECK.round.length)
  await screen.findByRole('heading', { name: 'Mais um 1' })
  // Back to her last card: the batch is not shown any more.
  await user.click(screen.getByRole('button', { name: VOTES.back }))
  const last = DECK.round.at(-1)!
  await waitFor(() => expect(calls.undo).toEqual([DECK.round[0]!.id, last.id]))
  expect(screen.getByRole('heading', { name: last.title })).toBeTruthy()
  expect(
    screen.getByText(VOTES.of(DECK.round.length, DECK.round.length)),
  ).toBeTruthy()

  // A não again: the batch is dealt again, from the list as it is now.
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  expect(await screen.findByRole('heading', { name: 'Mais um 6' })).toBeTruthy()
  expect(calls.rounds).toBe(2)
})

it('Desfazer drops the card that came in its place, when she has not reached it', async () => {
  const user = userEvent.setup()
  const batch = more(5)
  const { live } = liveOf([batch], [batch[2]!.id])
  render(<VoteCards deck={deck} action="/participar/votos" live={live} />)

  await tap(user, VOTES.no, DECK.round.length)
  await screen.findByRole('heading', { name: 'Mais um 1' })
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  await user.click(screen.getByRole('button', { name: VOTES.back }))

  await waitFor(() => expect(screen.getByText(VOTES.of(4, 7))).toBeTruthy())
})
