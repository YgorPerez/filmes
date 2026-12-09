// @vitest-environment happy-dom
// The Galeria's row of service logos (#1177): each a link that turns its
// service's filter on, or takes it out; with the script, a tap stays on
// the page.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import { GalleryScreen } from './gallery'
import { GalleryServiceRow } from './gallery-service-row'
import { GALLERY_OPTIONS, GALLERY_PAGE } from './gallery.fixture'

vi.mock('#/content/gallery', () => ({
  readGalleryCount: vi.fn<() => Promise<number>>(async () => 3),
}))

afterEach(cleanup)

const SERVICES = GALLERY_OPTIONS.serviceRow

const row = () =>
  within(screen.getByRole('navigation', { name: 'Onde assistir' }))

it('links each logo to the Galeria with its service on, keeping the other filters', () => {
  render(<GalleryServiceRow services={SERVICES} search={{ genero: 'Drama' }} />)

  const links = row().getAllByRole('link')
  expect(links.map((a) => a.getAttribute('aria-label'))).toEqual([
    'Netflix',
    'Prime Video',
    'Disney+',
    'Max',
    'Globoplay',
  ])
  expect(links[0]?.getAttribute('href')).toBe('/galeria?genero=Drama&servico=8')
  expect(row().getByText('dados: JustWatch')).toBeTruthy()
})

it('marks the service on, and its link takes the filter out', () => {
  render(
    <GalleryServiceRow
      services={SERVICES}
      search={{ servico: '8,337', oferta: 'aluguel' }}
    />,
  )

  const netflix = row().getByRole('link', { name: 'Netflix, filtro ligado' })
  expect(netflix.getAttribute('aria-current')).toBe('true')
  expect(netflix.getAttribute('href')).toBe(
    '/galeria?servico=337&oferta=aluguel',
  )
  const max = row().getByRole('link', { name: 'Max' })
  expect(max.getAttribute('aria-current')).toBeNull()
  expect(max.getAttribute('href')).toBe(
    '/galeria?servico=8%2C337%2C1899&oferta=aluguel',
  )
})

it('turns an excluded service into an included one', () => {
  render(
    <GalleryServiceRow services={SERVICES} search={{ 'sem-servico': 8 }} />,
  )

  expect(
    row().getByRole('link', { name: 'Netflix' }).getAttribute('href'),
  ).toBe('/galeria?servico=8')
})

it('with the script, a tap goes there without loading the page', async () => {
  const go = vi.fn<(next: GallerySearch) => void>()
  render(<GalleryServiceRow services={SERVICES} search={{}} go={go} />)

  await userEvent.click(row().getByRole('link', { name: 'Max' }))

  expect(go).toHaveBeenCalledWith({ servico: 1899 })
})

it('draws nothing with no service', () => {
  const { container } = render(<GalleryServiceRow services={[]} search={{}} />)

  expect(container.innerHTML).toBe('')
})

it('sits on the Galeria above the grid, the service on with its chip', () => {
  render(
    <GalleryScreen
      gallery={GALLERY_PAGE}
      search={{ servico: 8 }}
      onSearch={vi.fn<(next: GallerySearch) => void>()}
    />,
  )

  expect(
    row().getByRole('link', { name: 'Netflix, filtro ligado' }),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tirar Netflix' })).toBeTruthy()
})
