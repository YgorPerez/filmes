// @vitest-environment happy-dom
// The same-phone swipe's "Abrir página" (#1585): the film's page, and
// Back to the Cartaz reopens the turns on the same card, with the answers
// so far and the card's sheet.
import { QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it } from 'vite-plus/test'
import type { PhoneFilm } from '#/platform/phone-swipe'
import { FILM_PAGE } from './film-page.copy'
import { keptVote } from './film-sheet-back'
import { savedVoting } from './phone-ask'
import { keptPhone, savedTurnsOf, type SavedTurns } from './phone-saved'
import { PhoneSwipe } from './phone-swipe'
import { PEOPLE } from './session-link.fixture'
import { VOTES } from './session-votes.copy'
import { OWNER_DECK, filmPagesClient } from './session-votes.fixture'

const SESSION = '2026-11-20-iara'

const film = (i: number): PhoneFilm => ({ ...OWNER_DECK.films[i]!, yes: [] })

/** Bruno on his second card, his first answer a sim. */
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

// The page stays: the router would go to the film's page.
const stay = (event: Event) => event.preventDefault()

beforeEach(() => {
  document.addEventListener('click', stay)
  // Past the first-time tutorial.
  localStorage.setItem('filmes-swipe-tutorial', 'visto')
})

afterEach(() => {
  document.removeEventListener('click', stay)
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

const swipe = (resume: SavedTurns | null) =>
  render(
    <QueryClientProvider client={filmPagesClient()}>
      <PhoneSwipe
        session={SESSION}
        resume={resume}
        deal={async () => null}
        send={async () => true}
        confirm={async () => undefined}
        close={() => {}}
      />
    </QueryClientProvider>,
  )

/** The film sheet open over the deck. */
const sheet = () => {
  const dialog = screen
    .getAllByRole('dialog')
    .find((d) => d.getAttribute('aria-label') !== VOTES.title)
  if (!dialog) throw new Error('Expected a film sheet')
  return within(dialog)
}

it('“Abrir página” and Back reopen the turns on the same card (#1585)', async () => {
  const user = userEvent.setup()
  const title = film(1).title
  const first = swipe(KEPT)
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.more }))
  await user.click(sheet().getByRole('link', { name: FILM_PAGE.openPage }))
  // Back to the Cartaz opens the turns again; the film's page names the
  // way back.
  expect(keptPhone(SESSION)).toEqual({ phone: SESSION })
  expect(keptVote()).toBe(`${location.pathname}${location.search}`)
  first.unmount()

  swipe(savedTurnsOf(savedVoting(SESSION)))
  expect(
    await screen.findByRole('heading', { name: title, hidden: true }),
  ).toBeTruthy()
  // The sheet opens on the next frame.
  const open = await waitFor(sheet)
  expect(open.getByRole('heading', { name: title, hidden: true })).toBeTruthy()
  // Her first answer is still there: this is her second card of three.
  expect(screen.getAllByText(VOTES.of(2, 3)).length).toBeGreaterThan(0)
})
