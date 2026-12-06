// @vitest-environment happy-dom
// The Ficha técnica (#561): each row only when the Catalog knows it, the
// people linked to their page, the cast with a photo or initials, and the
// compact form of the Cartaz's card. The ClassInd badge says its age in
// words, never by colour alone.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { AgeRating } from './age-rating'
import { FilmDetails } from './film-details'
import { FILM_DETAILS } from './film-details.copy'
import { EMPTY_DETAILS, FULL_DETAILS } from './film-details.fixture'

afterEach(cleanup)

const row = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement

describe('FilmDetails, full', () => {
  it('lists every field it knows, the crew by role', () => {
    render(<FilmDetails details={FULL_DETAILS} density="full" />)
    expect(row(FILM_DETAILS.runtime).textContent).toBe('1h44')
    expect(row(FILM_DETAILS.countries[1]).textContent).toBe('Brasil, França')
    expect(row(FILM_DETAILS.languages[0]).textContent).toBe(
      'português brasileiro',
    )
    expect(row(FILM_DETAILS.crew.writer).textContent).toBe(
      'Helena Prado, Tomás Lira',
    )
    expect(row(FILM_DETAILS.crew.music).textContent).toBe('Joana Vento')
    expect(row(FILM_DETAILS.studios[0]).textContent).toBe('Estúdio Farol')
    expect(row(FILM_DETAILS.distributors[0]).textContent).toBe(
      'Distribuidora Areia',
    )
    expect(screen.getByText('melancólico')).toBeTruthy()
    expect(
      screen.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeTruthy()
  })

  it('links each person to her page, and nothing else', () => {
    render(<FilmDetails details={FULL_DETAILS} density="full" />)
    expect(
      within(row(FILM_DETAILS.crew.director))
        .getByRole('link', { name: 'Helena Prado' })
        .getAttribute('href'),
    ).toBe('/nome/Q900010')
    expect(
      within(row(FILM_DETAILS.countries[1])).queryByRole('link'),
    ).toBeNull()
    const cast = screen.getByRole('list', { name: FILM_DETAILS.cast })
    expect(
      within(cast)
        .getByRole('link', { name: /Ana Ribeira/ })
        .getAttribute('href'),
    ).toBe('/nome/Q900020')
  })

  it('shows the photo, or the initials, and the character', () => {
    render(<FilmDetails details={FULL_DETAILS} density="full" />)
    const items = within(
      screen.getByRole('list', { name: FILM_DETAILS.cast }),
    ).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(items[0]!.querySelector('img')).toBeTruthy()
    expect(items[0]!.textContent).toContain('Clara')
    expect(items[1]!.querySelector('img')).toBeNull()
    expect(items[1]!.textContent).toContain('BS')
    expect(items[1]!.textContent).toContain('Pedro')
  })

  it('hides what is not known, and never says "desconhecido"', () => {
    const { container } = render(
      <FilmDetails
        details={{ ...EMPTY_DETAILS, countries: FULL_DETAILS.countries }}
        density="full"
      />,
    )
    expect(container.querySelectorAll('dt')).toHaveLength(1)
    expect(container.textContent).not.toMatch(/desconhecid/i)
    expect(screen.queryByRole('list', { name: FILM_DETAILS.cast })).toBeNull()
  })

  it('renders nothing when the Catalog knows nothing', () => {
    const { container } = render(
      <FilmDetails details={EMPTY_DETAILS} density="full" />,
    )
    expect(container.textContent).toBe('')
  })

  it('names one country or many', () => {
    render(
      <FilmDetails
        details={{ ...EMPTY_DETAILS, countries: [FULL_DETAILS.countries[0]!] }}
        density="full"
      />,
    )
    expect(row(FILM_DETAILS.countries[0]).textContent).toBe('Brasil')
  })
})

describe('FilmDetails, compact', () => {
  it('says country · language · the top 3 of the cast on one line', () => {
    render(<FilmDetails details={FULL_DETAILS} density="compact" />)
    expect(
      screen.getByText(
        'Brasil, França · português brasileiro · Ana Ribeira, Bruno Seixas, Celso Duna',
      ),
    ).toBeTruthy()
  })

  it('keeps the rest behind the "Ficha técnica" fold', () => {
    const { container } = render(
      <FilmDetails details={FULL_DETAILS} density="compact" />,
    )
    const fold = container.querySelector('details')!
    expect(fold.querySelector('summary')!.textContent).toBe(
      FILM_DETAILS.heading,
    )
    expect(within(fold).getByText(FILM_DETAILS.crew.director)).toBeTruthy()
    expect(within(fold).queryByText(FILM_DETAILS.runtime)).toBeNull()
    expect(within(fold).queryByText(FILM_DETAILS.countries[1])).toBeNull()
  })

  it('has no fold when the line says all', () => {
    const { container } = render(
      <FilmDetails
        details={{ ...EMPTY_DETAILS, countries: FULL_DETAILS.countries }}
        density="compact"
      />,
    )
    expect(container.querySelector('details')).toBeNull()
    expect(container.textContent).toBe('Brasil, França')
  })
})

describe('AgeRating', () => {
  it('says the age in words', () => {
    render(<AgeRating rating="18" />)
    const badge = screen.getByRole('img', {
      name: 'Classificação indicativa: 18 anos',
    })
    expect(badge.textContent).toBe('18')
  })

  it('says "Livre" for L', () => {
    render(<AgeRating rating="L" />)
    expect(screen.getByRole('img', { name: 'Livre' }).textContent).toBe('L')
  })
})
