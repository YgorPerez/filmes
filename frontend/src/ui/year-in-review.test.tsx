// @vitest-environment jsdom
// A Pessoa's Retrospectiva (#624): her year told top to bottom, the first
// film, the milestones, her top 5, who appeared most, the numbers, her
// Sessions and the last film.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import type { YearInReviewPage } from '#/platform/year-in-review'
import { YearInReviewScreen } from './year-in-review'
import { EMPTY_REVIEW, FULL_YEAR, THIN_YEAR } from './year-in-review.fixture'

afterEach(cleanup)

const region = (name: string) => screen.getByRole('region', { name })

const show = (page: YearInReviewPage | null = FULL_YEAR, own = false) =>
  render(<YearInReviewScreen slug="bruno" own={own} year={2025} page={page} />)

// the Retrospectiva:
it('opens with her name, the year and the numbers', () => {
  show()
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Retrospectiva de 2025 de Bruno',
    }),
  ).toBeTruthy()
  expect(
    screen.getByRole('link', { name: 'Estatísticas' }).getAttribute('href'),
  ).toBe('/pessoas/bruno/estatisticas')
  for (const [value, label] of [
    ['112', 'filmes'],
    ['221', 'horas'],
    ['120', 'vezes, com as Reprises'],
  ])
    expect(screen.getByText(value).nextSibling?.textContent).toBe(label)
  expect(
    screen.getByText('2 filmes sem duração conhecida ficaram fora das horas.'),
  ).toBeTruthy()
})

it('tells the first and the last film, and each milestone, with the day', () => {
  show()
  expect(region('O primeiro do ano').textContent).toContain(
    'Pequenos Milagres (2019)1 jan',
  )
  expect(region('O último do ano').textContent).toContain(
    'Café Amargo (2022)30 dez',
  )
  const marks = within(region('Marcos'))
    .getAllByRole('listitem')
    .map((li) => li.textContent)
  expect(marks).toEqual([
    expect.stringContaining('50º filme do anoO Farol de Areia'),
    expect.stringContaining('100º filme do anoDeserto Branco'),
  ])
})

it('ranks her top 5 with the Nota', () => {
  show()
  const top = within(region('As maiores Notas'))
    .getAllByRole('listitem')
    .map((li) => li.textContent)
  expect(top).toHaveLength(5)
  expect(top[0]).toContain('1Pequenos Milagres (2019)10 de 10')
})

it('names who appeared most, the year in numbers and her Sessions', () => {
  show()
  expect(region('Quem mais apareceu').textContent).toBe(
    'Quem mais apareceuDiretorHelena Prado6 filmesElencoFernanda Montenegro4 filmes',
  )
  const numbers = region('O ano em números').textContent
  expect(numbers).toContain('112 filmes pela primeira vez e 8 Reprises.')
  expect(numbers).toContain(
    '14 filmes lançados em 2025 e 98 filmes mais antigos.',
  )
  expect(numbers).toContain(
    'A maior sequência: 23 semanas seguidas com filme, de 3 mar a 9 ago.',
  )
  const sessions = region('Sessões').textContent
  expect(sessions).toContain('7 Sessões no ano.')
  expect(sessions).toContain('O Filme escolhido de que mais gostou')
  expect(sessions).toContain('10 de 10 · 20 jun 2025')
})

it('says she liked a Filme escolhido she gave a Relato', () => {
  const choice = FULL_YEAR.review.favouriteChoice!
  show({
    ...FULL_YEAR,
    review: {
      ...FULL_YEAR.review,
      favouriteChoice: { ...choice, rating: null, reaction: 'liked' },
    },
  })
  expect(region('Sessões').textContent).toContain('gostou · 20 jun 2025')
})

it('tells a thin year without the chapters it has nothing for', () => {
  show(THIN_YEAR)
  expect(screen.queryByRole('region', { name: 'Marcos' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'As maiores Notas' })).toBeNull()
  expect(
    screen.queryByRole('region', { name: 'Quem mais apareceu' }),
  ).toBeNull()
  expect(region('Sessões').textContent).toContain('Nenhuma Sessão no ano.')
  expect(region('O ano em números').textContent).toContain(
    'A maior sequência: 1 semana com filme (8 fev).',
  )
})

it('says a year without dated films is empty, and her own is hers', () => {
  show(EMPTY_REVIEW, true)
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Sua Retrospectiva de 2025',
    }),
  ).toBeTruthy()
  expect(
    screen.getByText(/Nenhum filme com data de quando você viu em 2025/),
  ).toBeTruthy()
})

it('says when the engine cannot run', () => {
  show(null)
  expect(
    screen.getByText(
      'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
    ),
  ).toBeTruthy()
})

it('says when the Retrospectiva could not be read', () => {
  show(null)
  expect(
    screen.getByText(
      'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
    ),
  ).toBeTruthy()
})

it('says when a year opens, with its Estatísticas meanwhile', () => {
  show({ name: 'Bruno', soon: true } as never, true)
  expect(
    screen.getByRole('heading', { name: 'Ainda pouco em 2025' }),
  ).toBeTruthy()
  expect(
    screen
      .getByRole('link', { name: 'Ver as Estatísticas de 2025 →' })
      .getAttribute('href'),
  ).toContain('/pessoas/bruno/estatisticas')
})
