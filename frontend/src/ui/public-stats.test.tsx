// @vitest-environment jsdom
// Her Estatísticas and Retrospectiva on her Perfil (#627): the Perfil's
// links, a year with its Retrospectiva, nothing she may show, her shows,
// and the engine out.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { PublicStatsScreen } from './public-stats'
import {
  PUBLIC_EMPTY,
  PUBLIC_EMPTY_YEAR,
  PUBLIC_FULL,
  PUBLIC_FULL_YEAR,
  PUBLIC_YEAR,
} from './public-stats.fixture'
import { PublicYearInReviewScreen } from './public-year-in-review'
import { BRUNO_SHOWS } from './stats.fixture'

afterEach(cleanup)

const href = (name: string) =>
  screen.getByRole('link', { name }).getAttribute('href')

it('shows her Estatísticas of all time with the Perfil’s links', () => {
  render(<PublicStatsScreen handle="bruno" page={PUBLIC_FULL} />)
  expect(screen.getAllByText('412').length).toBeGreaterThan(0)
  expect(href('← Bruno')).toBe('/u/bruno')
  expect(href('2024')).toBe('/u/bruno/estatisticas?ano=2024')
  expect(screen.queryByText(/watchlist/i)).toBeNull()
})

it('leads a year to its Retrospectiva on the Perfil', () => {
  render(<PublicStatsScreen handle="bruno" page={PUBLIC_YEAR} />)
  expect(href('Retrospectiva de 2025 →')).toBe('/u/bruno/retrospectiva/2025')
})

it('says she has nothing to show, of all time or of a year', () => {
  render(<PublicStatsScreen handle="iara" page={PUBLIC_EMPTY} />)
  expect(
    screen.getByText('Iara ainda não tem nenhum filme visto.'),
  ).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Importar' })).toBeNull()
  cleanup()

  render(
    <PublicStatsScreen
      handle="iara"
      page={{ ...PUBLIC_EMPTY, period: { year: 2024 } }}
    />,
  )
  expect(
    screen.getByText('Iara não tem nenhum filme visto com data em 2024.'),
  ).toBeTruthy()
})

it('switches to her shows on the Perfil', () => {
  render(
    <PublicStatsScreen
      handle="bruno"
      page={{ ...PUBLIC_FULL, shows: BRUNO_SHOWS }}
      kind="shows"
    />,
  )
  expect(href('Séries')).toBe('/u/bruno/estatisticas?tipo=series')
  expect(screen.getByText('Vila Serena')).toBeTruthy()
})

it('says the engine is out', () => {
  render(<PublicStatsScreen handle="bruno" page={null} />)
  expect(screen.getByRole('alert').textContent).toBe(
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  )
  cleanup()
  render(<PublicYearInReviewScreen handle="bruno" year={2025} page={null} />)
  expect(screen.getByRole('alert').textContent).toBe(
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  )
})

it('tells her year on the Perfil, without her Sessions, with the image', () => {
  render(
    <PublicYearInReviewScreen
      handle="bruno"
      year={2025}
      page={PUBLIC_FULL_YEAR}
    />,
  )
  expect(
    screen.getByRole('heading', { name: 'Retrospectiva de 2025 de Bruno' }),
  ).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Sessões' })).toBeNull()
  expect(href('← Estatísticas')).toBe('/u/bruno/estatisticas?ano=2025')
  expect(href('Baixar imagem')).toBe(
    '/u/bruno/retrospectiva/2025/imagem.png?formato=story',
  )
})

it('says her year has nothing, of films or of shows', () => {
  render(
    <PublicYearInReviewScreen
      handle="iara"
      year={2025}
      page={PUBLIC_EMPTY_YEAR}
    />,
  )
  expect(
    screen.getByText(/^Nenhum filme com data de quando Iara viu em 2025\./),
  ).toBeTruthy()
  cleanup()
  render(
    <PublicYearInReviewScreen
      handle="iara"
      year={2025}
      page={PUBLIC_EMPTY_YEAR}
      kind="shows"
    />,
  )
  expect(
    screen.getByText('Nenhum episódio com data de quando Iara viu em 2025.'),
  ).toBeTruthy()
})
