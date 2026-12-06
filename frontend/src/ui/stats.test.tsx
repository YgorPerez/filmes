// @vitest-environment jsdom
// A Pessoa's Estatísticas page (#620): the tiles, her Notas, the decades
// and each ranking with "Mais vistos / Maior nota".
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { StatsScreen } from './stats'
import { EMPTY, EMPTY_YEAR, FEW, FULL, YEAR } from './stats.fixture'

afterEach(cleanup)

const region = (name: string) => screen.getByRole('region', { name })

describe('the Estatísticas page', () => {
  it('opens with the tiles, her Notas and the decades', () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Estatísticas de Bruno' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: '← Bruno' }).getAttribute('href'),
    ).toBe('/pessoas/bruno')
    for (const [value, label] of [
      ['412', 'filmes'],
      ['831', 'horas'],
      ['251', 'diretores'],
      ['38', 'países'],
    ])
      expect(screen.getByText(value).nextSibling?.textContent).toBe(label)
    expect(
      screen.getByText(
        '3 filmes sem duração conhecida ficaram fora das horas.',
      ),
    ).toBeTruthy()
    expect(
      within(region('Notas')).getByText('318 Notas, média 7,2 de 10.'),
    ).toBeTruthy()
    expect(within(region('Décadas')).getByRole('table').textContent).toContain(
      '1990',
    )
  })

  it('turns a ranking from the most watched to the highest rated', async () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    const genres = region('Gêneros')
    const list = () =>
      within(genres)
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    expect(list()).toEqual(['Drama260', 'Comédia98', 'Suspense64'])
    await userEvent
      .setup()
      .click(within(genres).getByRole('button', { name: 'Maior nota' }))
    expect(list()).toEqual(['Documentário8,6', 'Drama7,4'])
    expect(
      within(genres)
        .getByRole('button', { name: 'Maior nota' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('shows each part of the crew with films, and skips what it does not know', () => {
    // A section the page does not know yet.
    const later = { mystery: { anything: 1 } }
    const page = { ...FULL, stats: { ...FULL.stats, ...later } }
    render(<StatsScreen slug="bruno" own={false} page={page} />)
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      'Calendário',
      'Notas',
      'Contra o IMDb',
      'Décadas',
      'Gêneros',
      'Países',
      'Idiomas',
      'Diretores',
      'Elenco',
      'Temas',
      'Climas',
      'Filmes mais vistos',
      'Progresso',
    ])
    expect(
      within(region('Filmes mais vistos'))
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['O Farol de Areia (2012)4', 'Maré Baixa (2015)2'])
  })

  it('says when nothing has enough Notas for the highest rated', async () => {
    render(<StatsScreen slug="quim" own={false} page={FEW} />)
    const genres = region('Gêneros')
    await userEvent
      .setup()
      .click(within(genres).getByRole('button', { name: 'Maior nota' }))
    expect(
      within(genres).getByText(
        'Nenhum tem filmes com Nota suficientes para entrar aqui ainda.',
      ),
    ).toBeTruthy()
    expect(
      screen.getByText(
        '4 filmes sem duração conhecida ficaram fora das horas.',
      ),
    ).toBeTruthy()
  })

  it('speaks to her on her own page, and leads to the import with nothing seen', () => {
    render(<StatsScreen slug="iara" own page={EMPTY} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Suas estatísticas' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: '← Meu gosto' }).getAttribute('href'),
    ).toBe('/meu-gosto')
    expect(
      screen.getByText(/Você ainda não tem nenhum filme visto/),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: 'Importar' }).getAttribute('href'),
    ).toBe('/meu-gosto/importar')
    expect(screen.queryByRole('region', { name: 'Notas' })).toBeNull()
  })

  it('says so when the engine cannot run', () => {
    render(<StatsScreen slug="iara" own={false} page={null} />)
    expect(
      screen.getByText(/Não deu para ler as estatísticas agora/),
    ).toBeTruthy()
  })
})

const tabs = () =>
  within(screen.getByRole('navigation', { name: 'Período' }))
    .getAllByRole('link')
    .map((a) => [
      a.textContent,
      a.getAttribute('href'),
      a.getAttribute('aria-current'),
    ])

describe('the year tabs (#621)', () => {
  it('opens on Tudo, then each year with Assistidas, the latest first', () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    expect(tabs()).toEqual([
      ['Tudo', '/pessoas/bruno/estatisticas', 'page'],
      ['2025', '/pessoas/bruno/estatisticas?ano=2025', null],
      ['2024', '/pessoas/bruno/estatisticas?ano=2024', null],
      ['2022', '/pessoas/bruno/estatisticas?ano=2022', null],
    ])
  })

  it('marks the year shown and says it in the lead', () => {
    render(<StatsScreen slug="bruno" own page={YEAR} />)
    expect(tabs()[1]).toEqual([
      '2025',
      '/pessoas/bruno/estatisticas?ano=2025',
      'page',
    ])
    expect(screen.getByText(/Os filmes que você viu, em 2025/)).toBeTruthy()
  })

  it('leads from a year to its Retrospectiva, when it is on offer (#624)', () => {
    const { unmount } = render(
      <StatsScreen slug="bruno" own={false} page={YEAR} />,
    )
    expect(
      screen
        .getByRole('link', { name: 'Retrospectiva de 2025 →' })
        .getAttribute('href'),
    ).toBe('/pessoas/bruno/retrospectiva/2025')
    unmount()
    // All time, and 2022, which has none on offer.
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    const earlier = {
      ...YEAR,
      stats: { ...YEAR.stats, period: { year: 2022 } },
    }
    render(<StatsScreen slug="bruno" own={false} page={earlier} />)
    expect(screen.queryByRole('link', { name: /^Retrospectiva/ })).toBeNull()
  })

  it('has no tabs without an Assistida with a date', () => {
    render(<StatsScreen slug="quim" own={false} page={FEW} />)
    expect(screen.queryByRole('navigation', { name: 'Período' })).toBeNull()
  })

  it('keeps the tabs on a year without films, and says so', () => {
    render(<StatsScreen slug="bruno" own={false} page={EMPTY_YEAR} />)
    expect(tabs().map(([label]) => label)).toEqual([
      'Tudo',
      '2025',
      '2024',
      '2022',
    ])
    expect(
      screen.getByText('Bruno não tem nenhum filme visto com data em 2023.'),
    ).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Importar' })).toBeNull()
  })
})

describe('the calendar (#621)', () => {
  it('of a year: tiles, the streak, the days and the months', () => {
    render(<StatsScreen slug="bruno" own={false} page={YEAR} />)
    const calendar = region('Calendário')
    const tile = (label: string) =>
      within(calendar).getByText(label).previousSibling?.textContent
    expect(tile('semanas seguidas, a maior sequência')).toBe('3')
    expect(tile('dias com 2 ou mais filmes')).toBe('5')
    expect(tile('primeiras vezes')).toBe('16')
    expect(tile('Reprise')).toBe('1')
    expect(tile('lançados em 2025')).toBe('4')
    expect(tile('lançados antes')).toBe('12')
    expect(
      within(calendar).getByText(
        'A maior sequência de semanas com filme foi de 1 de jan. de 2025 a 19 de jan. de 2025.',
      ),
    ).toBeTruthy()
    const table = (caption: string) =>
      within(calendar)
        .getByRole('table', { name: caption })
        .querySelectorAll('tbody tr')
    expect(
      [...table('Filmes por dia em 2025')].map((r) => r.textContent),
    ).toEqual([
      '1 de jan.3',
      '4 de jan.2',
      '9 de jan.4',
      '15 de jan.5',
      '3 de fev.3',
    ])
    expect(table('Filmes por mês')[0]?.textContent).toBe('jan.14')
    expect(table('Filmes por mês')).toHaveLength(12)
    // Every ISO week of 2025, the empty ones too.
    const weeks = [...table('Filmes por semana')].map((r) => r.textContent)
    expect(weeks).toHaveLength(52)
    expect(weeks.slice(0, 7)).toEqual([
      '15',
      '24',
      '35',
      '40',
      '50',
      '63',
      '70',
    ])
    expect(
      [...table('Filmes por dia da semana')].map((r) => r.textContent),
    ).toEqual(['seg.3', 'ter.2', 'qua.4', 'qui.1', 'sex.2', 'sáb.3', 'dom.2'])
  })

  it('of all time: years instead of months and days, no release tiles', () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    const calendar = region('Calendário')
    expect(
      [
        ...within(calendar)
          .getByRole('table', { name: 'Filmes por ano' })
          .querySelectorAll('tbody tr'),
      ].map((r) => r.textContent),
    ).toEqual(['202415', '202517'])
    expect(
      within(calendar).queryByRole('table', { name: 'Filmes por mês' }),
    ).toBeNull()
    expect(
      within(calendar).queryByRole('table', { name: 'Filmes por semana' }),
    ).toBeNull()
    expect(within(calendar).queryByText('lançados antes')).toBeNull()
    expect(
      within(calendar).getByText('Reprises').previousSibling?.textContent,
    ).toBe('4')
  })

  it('is left out without an Assistida with a date', () => {
    render(<StatsScreen slug="quim" own={false} page={FEW} />)
    expect(screen.queryByRole('region', { name: 'Calendário' })).toBeNull()
  })
})

describe('her Notas against IMDb (#621)', () => {
  it('gives the mean difference and the films most above and below', () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    const crowd = region('Contra o IMDb')
    expect(
      within(crowd).getByText(
        'Em 280 filmes com Nota e nota do IMDb, a Nota fica em média +0,4 da do IMDb, e 58% delas acima.',
      ),
    ).toBeTruthy()
    const rows = (name: string) =>
      within(within(crowd).getByRole('list', { name }))
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    expect(rows('Mais acima do IMDb')).toEqual([
      'O Farol de Areia (2012)10 · IMDb 6,4 · +3,6',
      'Maré Baixa (2015)9 · IMDb 6,9 · +2,1',
    ])
    expect(rows('Mais abaixo do IMDb')).toEqual([
      'Cidade de Vidro (2018)4 · IMDb 8,1 · −4,1',
      'Linha Cruzada (2021)5 · IMDb 7,6 · −2,6',
    ])
  })

  it('is left out without a rated film that IMDb rates', () => {
    render(<StatsScreen slug="quim" own={false} page={FEW} />)
    expect(screen.queryByRole('region', { name: 'Contra o IMDb' })).toBeNull()
  })
})

describe('the progress (#621)', () => {
  it('says "n de N" for each list, prize and the top rated', () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    const progress = region('Progresso')
    const rows = (name: string) =>
      within(within(progress).getByRole('list', { name }))
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    expect(rows('Listas')).toEqual([
      'Criterion Collection41 de 1.480',
      'Competição de Cannes63 de 1.902',
      'As 250 maiores notas do IMDb57 de 250',
    ])
    expect(rows('Ganhadores')).toEqual([
      'Oscar de melhor filme38 de 96',
      'Palma de Ouro12 de 71',
    ])
    expect(rows('Séries de filmes')).toEqual([
      'Trilogia do Farol3 de 3 · completa',
      'Saga da Maré2 de 3 · falta Maré Cheia (2019)',
    ])
    expect(
      within(progress).getByText(
        '34 filmes na lista agora. Dos 50 filmes que já estiveram nela, 16 foram vistos.',
      ),
    ).toBeTruthy()
  })

  it('in a year, counts the films seen in it', () => {
    render(<StatsScreen slug="bruno" own={false} page={YEAR} />)
    expect(
      within(region('Progresso')).getByText(/16 foram vistos em 2025\./),
    ).toBeTruthy()
  })

  it('is left out with nothing to count', () => {
    render(<StatsScreen slug="quim" own={false} page={FEW} />)
    expect(screen.queryByRole('region', { name: 'Progresso' })).toBeNull()
  })
})
