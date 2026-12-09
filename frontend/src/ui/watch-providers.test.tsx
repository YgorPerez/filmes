// @vitest-environment happy-dom
// "Onde assistir" (#482): the services that offer the film in Brazil, by
// kind, the link out to TMDB's watch page and JustWatch's line.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { BillboardCard } from './billboard-card'
import { MODEL } from './billboard.fixture'
import { FilmSheet } from './film-sheet'
import { SessionTonight } from './session-tonight'
import { GUEST_DECK } from './session-votes.fixture'
import { WatchProvidersBlock } from './watch-providers'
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

  it('on the film’s sheet', () => {
    const [film] = GUEST_DECK.films
    render(
      <FilmSheet
        film={{
          id: film!.id,
          title: film!.title,
          originalTitle: null,
          poster: null,
          details: null,
        }}
        sheet={{ ...film!.sheet!, watchProviders: NO_OFFER }}
        people={GUEST_DECK.people}
        onClose={() => {}}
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
