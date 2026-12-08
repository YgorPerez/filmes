// @vitest-environment jsdom
// Her Séries de TV in the Estatísticas (#629): "Séries" counts them apart
// from the films, "Tudo" puts both under the hours together, and a kind
// without anything says so.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { StatsScreen } from './stats'
import { ShowsSections } from './stats-shows'
import {
  BRUNO_SHOWS_2025,
  EMPTY,
  FULL,
  NO_SHOWS,
  ONLY_SHOWS,
  WITH_SHOWS,
  YEAR,
  withTabs,
} from './stats.fixture'

afterEach(cleanup)

const region = (name: string) => screen.getAllByRole('region', { name })[0]!

/** The label under each tile's number. */
const tile = (value: string) =>
  screen.getAllByText(value).map((node) => node.nextSibling?.textContent)

it('counts her shows apart, all time, by year', () => {
  render(
    <StatsScreen slug="bruno" own={false} page={WITH_SHOWS} kind="shows" />,
  )
  for (const [value, label] of [
    ['3', 'séries'],
    ['64', 'episódios'],
    ['49', 'horas de episódios'],
    ['1', 'terminada'],
  ])
    expect(tile(value)).toContain(label)
  expect(
    screen.getByText(
      '3 séries começadas com data. 2 episódios sem duração conhecida ficaram fora das horas.',
    ),
  ).toBeTruthy()
  expect(
    within(region('Episódios por ano')).getByRole('table').textContent,
  ).toContain('2024')
  expect(
    within(region('Séries mais vistas'))
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toContain('Vila Serena (2019–2022)40')
  expect(within(region('Terminadas')).getByText('Vila Serena')).toBeTruthy()
  expect(
    within(region('Terminadas')).getByText('terminou em 2 mar 2025'),
  ).toBeTruthy()
  expect(region('Criadores')).toBeTruthy()
  expect(region('Gêneros das séries')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Gêneros' })).toBeNull()
})

it('counts a year’s episodes by month', () => {
  render(<ShowsSections shows={BRUNO_SHOWS_2025} year={2025} />)
  expect(screen.getByText('1 série começada em 2025.')).toBeTruthy()
  expect(
    within(region('Episódios por mês')).getByRole('table').textContent,
  ).toContain('jul.')
  expect(
    within(region('Séries mais vistas'))
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['Vila Serena (2019–2022)12', 'O Vale Calado (2023)10'])
})

it('leaves out every part without a show', () => {
  render(<ShowsSections shows={NO_SHOWS} year={2023} />)
  expect(screen.queryAllByRole('region')).toEqual([])
  expect(screen.getByText('0 séries começadas em 2023.')).toBeTruthy()
})

it('puts films and shows together under "Tudo"', () => {
  render(<StatsScreen slug="bruno" own={false} page={WITH_SHOWS} kind="all" />)
  expect(screen.getByText('horas no total')).toBeTruthy()
  expect(region('Gêneros')).toBeTruthy()
  expect(region('Séries mais vistas')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Séries' })).toBeTruthy()
})

it('says what is missing under "Tudo" and "Séries"', () => {
  const { unmount } = render(
    <StatsScreen slug="lia" own={false} page={ONLY_SHOWS} kind="all" />,
  )
  expect(screen.getByText('horas no total')).toBeTruthy()
  expect(region('Séries mais vistas')).toBeTruthy()
  unmount()

  render(<StatsScreen slug="bruno" own page={FULL} kind="shows" />)
  expect(
    screen.getByText(/^Você não tem nenhum episódio visto\. /),
  ).toBeTruthy()
  cleanup()

  render(<StatsScreen slug="bruno" own={false} page={EMPTY} kind="all" />)
  expect(screen.queryByText('horas no total')).toBeNull()
  expect(screen.queryByRole('heading', { level: 2, name: 'Séries' })).toBeNull()
})

it('offers the switch once she has a show, and keeps the year', () => {
  render(
    <StatsScreen
      slug="bruno"
      own={false}
      page={{
        ...YEAR,
        stats: withTabs({ ...YEAR.stats, shows: BRUNO_SHOWS_2025 }),
      }}
      kind="shows"
    />,
  )
  const series = screen.getByRole('link', { name: 'Séries' })
  expect(series.getAttribute('href')).toContain('ano=')
  expect(screen.getByText('1 série começada em 2025.')).toBeTruthy()
})
