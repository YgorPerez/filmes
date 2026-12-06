// @vitest-environment jsdom
// "Onde assistir" (#482): the services that offer the film in Brazil, by
// kind, the link out to TMDB's watch page and JustWatch's line.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EMPTY_DETAILS } from './film-details.fixture'
import { BillboardCard } from './billboard-card'
import { MODEL } from './billboard.fixture'
import { FilmSheet } from './film-sheet'
import { SessionTonight } from './session-tonight'
import { GUEST_DECK } from './session-votes.fixture'
import { WatchProvidersBlock } from './watch-providers'
import { WATCH } from './watch-providers.copy'
import { NO_OFFER, OFFERS } from './watch-providers.fixture'

afterEach(cleanup)

it('groups the services by kind, free and with ads together, each named', () => {
  render(<WatchProvidersBlock providers={OFFERS} />)
  const block = screen.getByRole('region', { name: WATCH.title })
  const group = (kind: string) =>
    within(within(block).getByRole('list', { name: kind }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  expect(group('assinatura')).toEqual(['Netflix', 'Claro video'])
  expect(group('grátis ou com anúncios')).toEqual(['Pluto TV', 'YouTube Free'])
  expect(group('aluguel')).toEqual(['Apple TV'])
  expect(within(block).queryByRole('list', { name: 'compra' })).toBeNull()
  expect(within(block).getByText('dados: JustWatch')).toBeTruthy()
})

it('links out to TMDB’s watch page in a new tab', () => {
  render(<WatchProvidersBlock providers={OFFERS} />)
  const link = screen.getByRole('link', { name: /ver onde assistir/ })
  expect(link.getAttribute('href')).toBe(OFFERS.link)
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toContain('noopener')
})

it('names a service by its logo’s alt text when TMDB has the logo', () => {
  const logo = 'https://image.tmdb.org/t/p/w92/nEtFlIx.jpg'
  render(
    <WatchProvidersBlock
      providers={{
        ...NO_OFFER,
        flatrate: [{ id: 8, name: 'Netflix', logo }],
      }}
    />,
  )
  const img = screen.getByRole('img', { name: 'Netflix' })
  expect(img.getAttribute('src')).toBe(logo)
})

it('with no offer in Brazil, says so, with no link', () => {
  render(<WatchProvidersBlock providers={NO_OFFER} />)
  const block = screen.getByRole('region', { name: WATCH.title })
  expect(within(block).getByText(WATCH.none)).toBeTruthy()
  expect(within(block).queryByRole('link')).toBeNull()
  expect(within(block).queryByRole('list')).toBeNull()
})

it('with the source off, shows nothing', () => {
  const { container } = render(<WatchProvidersBlock providers={undefined} />)
  expect(container.innerHTML).toBe('')
})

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
          details: { ...EMPTY_DETAILS, id: film!.id },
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
    render(<SessionTonight tonight={tonight} waiting={[]} shown />)
    expect(within(block()).getByRole('link')).toBeTruthy()
  })
})
