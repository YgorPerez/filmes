// @vitest-environment jsdom
// "Em N Listas" and "Nos Favoritos de" (#1174): each Lista a row to its
// page with whose it is, the way to all of them when there are more, and
// the Pessoas with the film among the Favoritos under Amigos and Todos.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { FilmSocial } from './film-social'
import {
  FILM_SOCIAL_NONE,
  FILM_SOCIAL_SAMPLE,
  FILM_SOCIAL_STRANGERS,
} from './film-social.fixture'

afterEach(cleanup)

it('rows each Lista to its page and links all of them', () => {
  render(<FilmSocial social={FILM_SOCIAL_SAMPLE} kind="show" />)
  const lists = screen.getByRole('list', { name: 'Em 7 Listas' })
  const rows = within(lists).getAllByRole('link')
  expect(rows.map((row) => row.textContent)).toEqual([
    'Filmes de marde Beto · 12 filmes · numerada',
    'Para ver de novode Caio · 1 filme',
  ])
  expect(rows[0]!.getAttribute('href')).toBe('/u/beto/lista/0a1b2c3d4e')
  expect(
    screen.getByRole('link', { name: 'Ver as 7 Listas' }).getAttribute('href'),
  ).toBe('/serie/tt9000101/listas')
})

it('names the friends and everyone, Amigos first when she follows one', () => {
  render(<FilmSocial social={FILM_SOCIAL_SAMPLE} />)
  const block = screen.getByRole('region', { name: 'Nos Favoritos de' })
  const names = (label: string) =>
    within(within(block).getByRole('list', { name: label, hidden: true }))
      .getAllByRole('link', { hidden: true })
      .map((link) => `${link.textContent} ${link.getAttribute('href')}`)
  expect(names('Amigos')).toEqual(['Beto /u/beto'])
  expect(names('Todos')).toEqual([
    'Beto /u/beto',
    'Caio /u/caio',
    'Dani /u/dani',
  ])
  expect(
    within(block).getByRole<HTMLInputElement>('radio', { name: 'Amigos' })
      .checked,
  ).toBe(true)
  expect(within(block).getByText('e mais 1 pessoa')).toBeTruthy()
})

it('opens on Todos when nobody she follows has it', () => {
  render(<FilmSocial social={FILM_SOCIAL_STRANGERS} kind="show" />)
  expect(
    screen.getByRole<HTMLInputElement>('radio', { name: 'Todos' }).checked,
  ).toBe(true)
  expect(
    screen.getByText('Ninguém que você segue tem esta série nos Favoritos.'),
  ).toBeTruthy()
  expect(screen.queryByRole('link', { name: /Ver as/ })).toBeNull()
})

it('shows nothing of a film in no Lista and nobody’s Favoritos', () => {
  const { container } = render(<FilmSocial social={FILM_SOCIAL_NONE} />)
  expect(container.textContent).toBe('')
})
