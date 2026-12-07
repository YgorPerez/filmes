// @vitest-environment jsdom
// The Galeria's editorial shelves (#658): a row of links that open the
// filtered Galeria, and the same filters in the bar.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import { GalleryScreen } from './gallery'
import { GALLERY_PAGE } from './gallery.fixture'

afterEach(cleanup)

const shelves = () => screen.getByRole('navigation', { name: 'Prateleiras' })

const filters = () =>
  screen.getByRole('search', { name: 'Filtros', hidden: true })

// the shelves:
it('links each shelf to the filtered Galeria', () => {
  render(<GalleryScreen gallery={GALLERY_PAGE} search={{}} />)

  const links = within(shelves()).getAllByRole('link')
  expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Palma de Ouro', '/galeria?premio=Q179808'],
    ['Criterion', '/galeria?curadoria=Q1204187'],
    ['Oscar de melhor filme', '/galeria?premio=Q102427'],
    ['Os 250 de maior nota', '/galeria?maior_nota=sim&ordem=nota'],
  ])
})

it('marks the shelf the address is on', () => {
  render(
    <GalleryScreen gallery={GALLERY_PAGE} search={{ premio: 'Q179808' }} />,
  )

  const current = within(shelves()).getByRole('link', {
    name: 'Palma de Ouro',
  })
  expect(current.getAttribute('aria-current')).toBe('page')
  expect(
    within(shelves())
      .getByRole('link', { name: 'Criterion' })
      .getAttribute('aria-current'),
  ).toBeNull()
})

it('with the JavaScript, a shelf goes to its Galeria without loading the page', async () => {
  const onSearch = vi.fn<(next: GallerySearch, hash?: string) => void>()
  render(
    <GalleryScreen
      gallery={GALLERY_PAGE}
      search={{ genero: 'Drama' }}
      onSearch={onSearch}
    />,
  )

  await userEvent.click(
    within(shelves()).getByRole('link', { name: 'Criterion' }),
  )

  expect(onSearch).toHaveBeenCalledWith({ curadoria: 'Q1204187' })
})

it('has the curated list and the award in the filters, and keeps the top rated, as the address says', () => {
  render(
    <GalleryScreen
      gallery={GALLERY_PAGE}
      search={{
        curadoria: 'Q42369',
        premio: 'Q179808-indicado',
        maior_nota: 'sim',
      }}
    />,
  )
  const form = filters()

  // Each list and prize is two boxes, include and exclude (#989); the
  // nominees' old link is a value of its own.
  const box = (name: string) =>
    within(form).getByRole('checkbox', { name, hidden: true })
  expect(box('Incluir Competição de Cannes')).toHaveProperty('checked', true)
  expect(box('Incluir Criterion Collection')).toHaveProperty('checked', false)
  expect(box('Incluir Palma de Ouro (indicados)')).toHaveProperty(
    'checked',
    true,
  )
  expect(box('Excluir Palma de Ouro')).toHaveProperty('checked', false)
  // The top rated is a shelf, not a chip of the form, which carries it
  // along (#931).
  expect(
    within(form).queryByRole('checkbox', {
      name: 'Os 250 de maior nota',
      hidden: true,
    }),
  ).toBeNull()
  expect(new FormData(form as HTMLFormElement).get('maior_nota')).toBe('sim')
})
