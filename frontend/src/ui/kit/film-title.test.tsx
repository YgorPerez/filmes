// @vitest-environment jsdom
// A film's name on every screen (#471): the Brazilian title the engine
// chose, with the original under it in smaller type when the engine gives
// one, and the year when the screen asks for it.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { FilmTitle } from './film-title'

afterEach(cleanup)

it('names the film by its Brazilian title, the original under it', () => {
  render(
    <FilmTitle
      as="h2"
      title="Um Sonho de Liberdade"
      original="The Shawshank Redemption"
    />,
  )
  expect(
    screen.getByRole('heading', { name: 'Um Sonho de Liberdade' }),
  ).toBeTruthy()
  const original = screen.getByText('The Shawshank Redemption')
  expect(original.closest('h2')).toBeNull()
  expect(original.hasAttribute('lang')).toBe(false)
})

it('shows the title alone when the engine gives no original', () => {
  const { container } = render(<FilmTitle title="Cidade de Deus" />)
  expect(container.textContent).toBe('Cidade de Deus')
})

it('adds the year after the title', () => {
  render(<FilmTitle as="h3" title="Solaris" year={1972} />)
  expect(screen.getByRole('heading').textContent).toBe('Solaris (1972)')
})

it('links the title when it has a page', () => {
  render(
    <FilmTitle
      title="Amélie"
      original="Le Fabuleux Destin"
      href="/filme/tt1"
    />,
  )
  expect(
    screen.getByRole('link', { name: 'Amélie' }).getAttribute('href'),
  ).toBe('/filme/tt1')
})

it('marks the original language only when the engine says it', () => {
  render(
    <FilmTitle
      title="Amélie"
      original="Le Fabuleux Destin"
      originalLanguage="fr"
    />,
  )
  expect(screen.getByText('Le Fabuleux Destin').getAttribute('lang')).toBe('fr')
})

it('leaves a Portuguese original without lang', () => {
  render(
    <FilmTitle
      title="Tropa de Elite"
      original="Tropa de Elite 1"
      originalLanguage="pt"
    />,
  )
  expect(screen.getByText('Tropa de Elite 1').hasAttribute('lang')).toBe(false)
})
