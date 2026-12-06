// @vitest-environment jsdom
// A Pessoa's Estatísticas page (#620): the tiles, her Notas, the decades
// and each ranking with "Mais vistos / Maior nota".
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { StatsScreen } from './stats'
import { EMPTY, FEW, FULL } from './stats.fixture'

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
      'Retrospectiva',
      'Notas',
      'Décadas',
      'Gêneros',
      'Países',
      'Idiomas',
      'Diretores',
      'Elenco',
      'Temas',
      'Climas',
      'Filmes mais vistos',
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

describe('the way to her Retrospectivas (#624)', () => {
  it('links each year on offer, the latest first', () => {
    render(<StatsScreen slug="bruno" own={false} page={FULL} />)
    const links = within(region('Retrospectiva')).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['2025', '/pessoas/bruno/retrospectiva/2025'],
      ['2024', '/pessoas/bruno/retrospectiva/2024'],
    ])
  })

  it('has no Retrospectiva without a year on offer', () => {
    render(<StatsScreen slug="quim" own={false} page={FEW} />)
    expect(screen.queryByRole('region', { name: 'Retrospectiva' })).toBeNull()
  })
})
