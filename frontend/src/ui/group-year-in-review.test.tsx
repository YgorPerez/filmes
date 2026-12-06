// @vitest-environment jsdom
// The Retrospectiva of a Casa or a group (#625): the numbers, the film
// they liked most and the one that divided them, the Filmes escolhidos,
// the Satisfação at the end of the year, the Apostas and the most
// Trocados.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import type { GroupYearInReviewPage } from '#/platform/group-year-in-review'
import { ReviewYears } from './group-stats'
import {
  GroupYearInReviewScreen,
  type GroupReviewTarget,
} from './group-year-in-review'
import {
  CASA_YEAR,
  EMPTY_YEAR,
  GROUP_YEAR,
} from './group-year-in-review.fixture'

afterEach(cleanup)

const region = (name: string) => screen.getByRole('region', { name })

const show = (
  page: GroupYearInReviewPage | null = CASA_YEAR,
  target: GroupReviewTarget = { household: 'casa-do-volei' },
) => render(<GroupYearInReviewScreen target={target} year={2025} page={page} />)

it('a Casa’s year opens with its name, back to the Casa, and the numbers', () => {
  show()
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Casa do Vôlei: Retrospectiva de 2025',
    }),
  ).toBeTruthy()
  expect(
    screen.getByRole('link', { name: '← Casa' }).getAttribute('href'),
  ).toBe('/casas/casa-do-volei')
  for (const [label, value] of [
    ['Sessões', '4'],
    ['contadas', '3'],
    ['filmes escolhidos', '3'],
  ])
    expect(screen.getByText(label).previousSibling?.textContent).toBe(value)
})

it('tells the film they liked most and the one that divided them', () => {
  show()
  const liked = within(region('O filme de que mais gostaram'))
  expect(liked.getByRole('link', { name: 'O Farol de Areia' })).toBeTruthy()
  expect(
    liked.getByText(
      'média 9,5 de 10 · Bruno 9 de 10 · Iara gostou · 16 ago 2025',
    ),
  ).toBeTruthy()
  const divided = within(region('O filme que mais dividiu'))
  expect(
    divided
      .getByRole('link', { name: 'Pequenos Milagres' })
      .getAttribute('href'),
  ).toBe('/sessoes/2025-03-08-bruno-iara')
})

it('the Satisfação at the end of the year, the Apostas and the most Trocados', () => {
  show()
  const satisfaction = within(region('Satisfação no fim do ano'))
  expect(satisfaction.getByText('Bruno: 55%')).toBeTruthy()
  expect(satisfaction.getByText('Iara: 100%')).toBeTruthy()
  expect(
    satisfaction.getByText(
      'Discordância: 45% entre o mais e o menos satisfeito.',
    ),
  ).toBeTruthy()
  expect(
    within(region('Apostas')).getByText('50% · 1 acerto, 1 fracasso'),
  ).toBeTruthy()
  expect(
    within(region('Mais trocados')).getByText('Maré Baixa (por Iara)', {
      exact: false,
    }),
  ).toBeTruthy()
})

it('a group’s year names them and goes back to their Estatísticas', () => {
  show(GROUP_YEAR, { people: ['bruno', 'iara'] })
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Retrospectiva de 2025 de Bruno e Iara',
    }),
  ).toBeTruthy()
  expect(
    screen
      .getByRole('link', { name: '← Estatísticas do grupo' })
      .getAttribute('href'),
  ).toBe('/estatisticas/grupo?p=bruno,iara')
  expect(
    screen.queryByRole('region', { name: 'O filme de que mais gostaram' }),
  ).toBeNull()
  expect(
    screen.queryByRole('region', { name: 'Satisfação no fim do ano' }),
  ).toBeNull()
})

it('a year with no Session says so, and the engine out says so', () => {
  show(EMPTY_YEAR)
  expect(
    screen.getByText('Nenhuma Sessão saiu desta Casa em 2025.'),
  ).toBeTruthy()
  cleanup()
  show(null, { people: ['bruno', 'iara'] })
  expect(
    screen.getByText(
      'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
    ),
  ).toBeTruthy()
})

it('links each year on offer, and nothing without one', () => {
  const { container } = render(
    <ReviewYears years={[]} pathOf={(year) => `/x/${year}`} />,
  )
  expect(container.textContent).toBe('')
  render(<ReviewYears years={[2026, 2025]} pathOf={(year) => `/x/${year}`} />)
  const nav = within(screen.getByRole('navigation', { name: 'Retrospectivas' }))
  expect(
    nav
      .getAllByRole('link')
      .map((a) => [a.textContent, a.getAttribute('href')]),
  ).toEqual([
    ['Retrospectiva de 2026', '/x/2026'],
    ['Retrospectiva de 2025', '/x/2025'],
  ])
})
