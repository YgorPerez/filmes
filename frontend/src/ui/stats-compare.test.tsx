// @vitest-environment jsdom
// The taste comparison of two Pessoas (#622): the tiles, each one's
// columns, the films both loved and the disagreements, and the paired
// rankings.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { CompareScreen } from './stats-compare'
import { CLOSE, FEW } from './stats-compare.fixture'

afterEach(cleanup)

const region = (name: string) => screen.getByRole('region', { name })
const items = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((row) => row.textContent)

// the comparison page:
it('names the two, back to the first, with the tiles', () => {
  render(<CompareScreen slug="bruno" own={false} page={CLOSE} />)
  expect(
    screen.getByRole('heading', { level: 1, name: 'Bruno e Quim' }),
  ).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Bruno' }).getAttribute('href')).toBe(
    '/pessoas/bruno',
  )
  for (const [value, label] of [
    ['72%', 'de acordo'],
    ['31', 'filmes vistos em comum'],
    ['18', 'filmes com nota em comum'],
  ])
    expect(screen.getByText(value).nextSibling?.textContent).toBe(label)
  const each = region('Cada Pessoa')
  expect(within(each).getByText('7,5').nextSibling?.textContent).toBe(
    'média das Notas',
  )
})

it('lists the films both loved and the disagreements with both Notas', () => {
  render(<CompareScreen slug="bruno" own={false} page={CLOSE} />)
  expect(items(region('Adorados em comum'))).toEqual([
    'Ponte Aérea (2016)Bruno 9 · Quim 10',
    'Maré Baixa (2015)Bruno 9 · Quim 9',
  ])
  expect(items(region('Onde mais discordam'))).toEqual([
    'Barulho (2013)Bruno 2 · Quim 9',
    'FronteiraBruno 10 · Quim 4',
  ])
})

it('puts each ranking in two columns, one per Pessoa', () => {
  render(<CompareScreen slug="bruno" own={false} page={CLOSE} />)
  const genres = region('Gêneros')
  expect(
    items(within(genres).getByRole('list', { name: 'Gêneros de Bruno' })),
  ).toEqual(['Drama120', 'Comédia48', 'Suspense30'])
  expect(
    items(within(genres).getByRole('list', { name: 'Gêneros de Quim' })),
  ).toEqual(['Comédia9', 'Drama6'])
  const directors = region('Diretores')
  expect(within(directors).getByText('Nada de Quim aqui ainda.')).toBeTruthy()
  expect(within(region('Notas')).getByRole('table').textContent).toContain(
    'Quim',
  )
})

it('says when the two share too few Notas', () => {
  render(<CompareScreen slug="bruno" own page={FEW} />)
  expect(screen.getByRole('link', { name: 'Bruno' }).getAttribute('href')).toBe(
    '/meu-gosto',
  )
  expect(screen.getAllByText('–')[0]?.nextSibling?.textContent).toBe(
    'de acordo a partir de 10 filmes com nota em comum',
  )
  expect(
    within(region('Onde mais discordam')).getByText(
      'Aparece a partir de 10 filmes com nota em comum.',
    ),
  ).toBeTruthy()
  expect(
    within(region('Adorados em comum')).getByText(
      'Ainda nenhum filme com nota alta em comum.',
    ),
  ).toBeTruthy()
})

it('says when the engine cannot run', () => {
  render(<CompareScreen slug="bruno" own={false} page={null} />)
  expect(
    screen.getByText(
      'Não deu para ler a comparação agora. Tente de novo daqui a pouco.',
    ),
  ).toBeTruthy()
})

it('names the Dono who looks as “Você”, first, on either side (#1096)', () => {
  render(<CompareScreen slug="bruno" own page={CLOSE} viewer="bruno" />)
  expect(
    screen.getByRole('heading', { level: 1, name: 'Você e Quim' }),
  ).toBeTruthy()
  expect(screen.getByText(/^O seu gosto ao lado do de Quim/)).toBeTruthy()
  cleanup()
  render(<CompareScreen slug="bruno" own={false} page={CLOSE} viewer="quim" />)
  expect(
    screen.getByRole('heading', { level: 1, name: 'Você e Bruno' }),
  ).toBeTruthy()
})
