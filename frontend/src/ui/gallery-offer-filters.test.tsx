// @vitest-environment happy-dom
// The filter sheet's year shortcuts and offer types (#1177): over the
// draft, chips that write the query; before the script, a form's fields.
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import { GalleryFilterBar } from './gallery-filter-bar'
import { GalleryOfferFilters } from './gallery-offer-filters'
import { GALLERY_OPTIONS } from './gallery.fixture'

vi.mock('#/content/gallery', () => ({
  readGalleryCount: vi.fn<() => Promise<number>>(async () => 312),
}))

afterEach(cleanup)

const draft = (search: GallerySearch) => {
  const set = vi.fn<(next: GallerySearch) => void>()
  render(<GalleryOfferFilters search={search} set={set} />)
  return set
}

const chip = (name: RegExp) => screen.getByRole('button', { name })

it('offers “Este ano” and “Ano passado”, one at a time', async () => {
  const set = draft({ genero: 'Drama', ano: 'este' })

  // "Lançamento" shows above the years (#1235), and names the group.
  expect(screen.getByText('Lançamento')).toBeTruthy()
  expect(screen.getByRole('radiogroup', { name: 'Lançamento' })).toBeTruthy()
  expect(
    screen.getByRole<HTMLInputElement>('radio', { name: 'Este ano' }).checked,
  ).toBe(true)
  await userEvent.click(screen.getByRole('radio', { name: 'Ano passado' }))
  await userEvent.click(screen.getByRole('radio', { name: 'Qualquer ano' }))

  expect(set.mock.calls).toEqual([
    [{ genero: 'Drama', ano: 'passado' }],
    [{ genero: 'Drama' }],
  ])
})

it('with no service on, has no offer to choose', () => {
  draft({ genero: 'Drama' })

  expect(
    screen.queryByRole('group', { name: 'O que conta no serviço' }),
  ).toBeNull()
})

it('with a service on, assinatura and grátis count until she says otherwise', async () => {
  const set = draft({ servico: 8 })

  expect(chip(/^Assinatura/).getAttribute('data-state')).toBe('include')
  expect(chip(/^Grátis ou com anúncios/).getAttribute('data-state')).toBe(
    'include',
  )
  expect(chip(/^Aluguel/).getAttribute('data-state')).toBe('none')
  await userEvent.click(chip(/^Aluguel/))

  expect(set).toHaveBeenCalledWith({
    servico: 8,
    oferta: 'assinatura,gratis,aluguel',
  })
})

it('taking the last offer out goes back to the default', async () => {
  const set = draft({ servico: 8, oferta: 'compra' })

  expect(chip(/^Assinatura/).getAttribute('data-state')).toBe('none')
  await userEvent.click(chip(/^Compra/))

  expect(set).toHaveBeenCalledWith({ servico: 8 })
})

it('the rating mode, with no service, has only the years', () => {
  render(<GalleryOfferFilters search={{}} services={false} />)

  expect(screen.getByRole('radiogroup', { name: 'Lançamento' })).toBeTruthy()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('before the script, the form has the year and the offers as fields', () => {
  render(
    <GalleryFilterBar
      options={GALLERY_OPTIONS}
      search={{ servico: 8, oferta: 'aluguel', ano: 'passado' }}
    />,
  )

  const form = screen.getByRole('search', { name: 'Filtros', hidden: true })
  const on = [...new FormData(form as HTMLFormElement)].filter(([name]) =>
    ['oferta', 'ano'].includes(name),
  )
  expect(on).toEqual([
    ['ano', 'passado'],
    ['oferta', 'aluguel'],
  ])
})

it('each has a chip on the band, which a tap takes out', async () => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  render(
    <GalleryFilterBar
      options={GALLERY_OPTIONS}
      search={{ servico: 8, oferta: 'aluguel,compra', ano: 'este' }}
      onSearch={onSearch}
    />,
  )

  expect(screen.getByRole('button', { name: /^Filtros · 3/ })).toBeTruthy()
  expect(
    screen.getByRole('button', { name: 'Tirar Conta: aluguel e compra' }),
  ).toBeTruthy()
  await userEvent.click(
    screen.getByRole('button', { name: 'Tirar Lançados este ano' }),
  )

  expect(onSearch).toHaveBeenCalledWith({
    servico: 8,
    oferta: 'aluguel,compra',
  })
})
