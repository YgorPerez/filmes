// @vitest-environment happy-dom
// "Onde assistir" (#482): the services that offer the film in Brazil, by
// kind, the link out to TMDB's watch page and JustWatch's line.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { BillboardCard } from './billboard-card'
import { MODEL } from './billboard.fixture'
import { SessionFilmSheetView } from './session-film-sheet'
import { FILM_PAGE_SAMPLE } from './film-page.fixture'
import { SessionTonight } from './session-tonight'
import { GUEST_DECK } from './session-votes.fixture'
import { WATCH } from './watch-providers.copy'
import { NO_OFFER, OFFERS } from './watch-providers.fixture'

afterEach(cleanup)

describe('where it shows', () => {
  const block = () => screen.getByRole('region', { name: WATCH.title })

  it('on the Cartaz’s card', () => {
    const film = { ...MODEL.films[0]!, watchProviders: OFFERS }
    render(<BillboardCard film={film} people={MODEL.attendees} first />)
    expect(
      within(block()).getByRole('list', { name: 'assinatura' }),
    ).toBeTruthy()
  })

  it('on the film’s sheet of a Session (#1534)', () => {
    const [film] = GUEST_DECK.films
    render(
      <SessionFilmSheetView
        id={FILM_PAGE_SAMPLE.id}
        presentes={{ people: GUEST_DECK.people, sheet: film!.sheet }}
        own={false}
        onClose={() => {}}
        state={{
          status: 'ready',
          data: { page: FILM_PAGE_SAMPLE, friends: null, providers: NO_OFFER },
        }}
      />,
    )
    expect(within(block()).getByText(WATCH.none)).toBeTruthy()
  })

  it('on Hoje é este, suggested or confirmed', () => {
    const tonight = {
      film: 'tt9000104',
      title: 'As Horas Lentas',
      reason: null,
      confirmed: true,
      watchProviders: OFFERS,
    }
    render(<SessionTonight tonight={tonight} shown />)
    expect(within(block()).getByRole('link')).toBeTruthy()
  })
})
