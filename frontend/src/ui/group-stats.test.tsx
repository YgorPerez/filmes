// @vitest-environment jsdom
// A group's Estatísticas page (#623): the tiles, the Filmes escolhidos,
// Puxou a escolha, the Climas, the Satisfação per Presente, the Apostas and
// the Compatibilidade of each pair.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { GroupStatsScreen } from './group-stats'
import { FOUR, NEVER, NO_FEEDBACK, TWO } from './group-stats.fixture'

afterEach(cleanup)

const region = (name: string) => within(screen.getByRole('region', { name }))

// the group Estatísticas page:
it('names the group and counts its Sessions', () => {
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={TWO} />)
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Estatísticas de Bruno e Iara',
    }),
  ).toBeTruthy()
  expect(
    screen.getByRole('link', { name: 'Sessões' }).getAttribute('href'),
  ).toBe('/sessoes')
  for (const [value, label] of [
    ['4', 'Sessões'],
    ['3', 'contadas'],
    ['3', 'filmes escolhidos'],
    ['1,75', 'versões por Sessão'],
  ])
    expect(
      screen.getByText(label, { selector: 'span' }).previousSibling
        ?.textContent,
    ).toBe(value)
})

it('links the group’s Retrospectivas on offer (#625)', () => {
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={TWO} />)
  expect(
    screen
      .getByRole('link', { name: 'Retrospectiva de 2025' })
      .getAttribute('href'),
  ).toBe('/estatisticas/retrospectiva/2025?p=bruno,iara')
})

it('lists each Filme escolhido with the reactions and who pulled it', () => {
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={TWO} />)
  const chosen = region('Filmes escolhidos')
  const first = within(chosen.getAllByRole('listitem')[0]!)
  expect(
    first.getByRole('link', { name: 'Quermesse' }).getAttribute('href'),
  ).toBe('/sessoes/2026-11-18-iara')
  expect(first.getByText(/Bruno 8 de 10 · Iara gostou/)).toBeTruthy()
  expect(first.getByText('puxou: Iara')).toBeTruthy()
  expect(chosen.getByText('puxou: Bruno e Iara')).toBeTruthy()
  const pulled = region('Puxou a escolha').getAllByRole('listitem')
  expect(pulled.map((row) => row.textContent)).toEqual(['Bruno2', 'Iara2'])
  expect(
    region('Mais trocados').getByText(/As Horas Lentas \(por Iara\)/),
  ).toBeTruthy()
  expect(region('Climas pedidos').getByText('leve')).toBeTruthy()
  expect(region('Restrições pedidas').getByText('até 2h')).toBeTruthy()
})

it('gives each one’s Satisfação, Apostas and the Compatibilidade grid', () => {
  render(
    <GroupStatsScreen slugs={['bruno', 'iara', 'teo', 'rosa']} page={FOUR} />,
  )
  const satisfaction = region('Satisfação')
  const table = within(satisfaction.getByRole('table'))
  expect(
    table.getAllByRole('columnheader').map((cell) => cell.textContent),
  ).toEqual(['Sessão', 'Bruno', 'Iara', 'Teo', 'Rosa'])
  expect(table.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    '90%',
    '70%',
    '50%',
    '0%',
  ])
  const bets = region('Apostas')
  expect(bets.getByText(/100% · 1 acerto, 0 fracassos/)).toBeTruthy()
  expect(bets.getAllByText('sem Aposta com resultado')).toHaveLength(2)
  const grid = within(region('Compatibilidade').getByRole('table'))
  const rosa = within(
    grid.getByRole('rowheader', { name: 'Rosa' }).closest('tr')!,
  )
  expect(rosa.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    'poucos filmes',
    '40% · 1 filme',
    'poucos filmes',
    '—',
  ])
})

it('tells a day with two Sessions apart on the Satisfação', () => {
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={TWO} />)
  const rows = within(region('Satisfação').getByRole('table'))
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)
  expect(new Set(rows).size).toBe(3)
})

it('says nothing was told yet, and keeps what was asked', () => {
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={NO_FEEDBACK} />)
  expect(
    region('Filmes escolhidos').getByText(/Nenhuma Sessão contada ainda/),
  ).toBeTruthy()
  expect(
    region('Satisfação').getByText(/Ainda sem Sessão contada/),
  ).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Puxou a escolha' })).toBeNull()
  expect(region('Climas pedidos').getByText('leve')).toBeTruthy()
})

it('names a film with no title and a reaction left blank', () => {
  const [first, ...rest] = TWO.stats.chosen
  const blank = {
    ...TWO,
    stats: {
      ...TWO.stats,
      chosen: [
        {
          ...first!,
          title: null,
          reactions: [{ person: 'bruno', rating: null, reaction: null }],
        },
        ...rest,
      ],
    },
  }
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={blank} />)
  const row = within(region('Filmes escolhidos').getAllByRole('listitem')[0]!)
  expect(row.getByRole('link', { name: 'Filme sem título' })).toBeTruthy()
  expect(row.getByText(/Bruno sem reação/)).toBeTruthy()
})

it('says one Pessoa was never in a Session', () => {
  const alone = {
    ...NEVER,
    people: [NEVER.people[0]!],
    stats: { ...NEVER.stats, people: ['bruno'] },
  }
  render(<GroupStatsScreen slugs={['bruno']} page={alone} />)
  expect(
    screen.getByText('Bruno ainda não esteve em nenhuma Sessão.'),
  ).toBeTruthy()
})

it('says the group never had a Session, or that the engine is out', () => {
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={NEVER} />)
  expect(
    screen.getByText('Bruno e Iara ainda não dividiram uma Sessão.'),
  ).toBeTruthy()
  cleanup()
  render(<GroupStatsScreen slugs={['bruno', 'iara']} page={null} />)
  expect(screen.getByRole('alert').textContent).toMatch(/Não deu para ler/)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Estatísticas de bruno e iara',
  )
})

it('leaves the pairs out for one Pessoa alone', () => {
  const alone = {
    ...TWO,
    people: [TWO.people[0]!],
    stats: { ...TWO.stats, people: ['bruno'], compatibility: [] },
  }
  render(<GroupStatsScreen slugs={['bruno']} page={alone} />)
  expect(screen.queryByRole('region', { name: 'Compatibilidade' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Satisfação' })).toBeNull()
  expect(screen.getByText(/As Sessões em que Bruno esteve/)).toBeTruthy()
})

it('names the Dono who looks as “você” (#1096)', () => {
  render(
    <GroupStatsScreen slugs={['bruno', 'iara']} page={TWO} viewer="iara" />,
  )
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Suas estatísticas com Bruno',
  )
  expect(screen.getByText(/As Sessões que você e Bruno dividiram/)).toBeTruthy()
  cleanup()
  render(
    <GroupStatsScreen slugs={['bruno', 'iara']} page={NEVER} viewer="bruno" />,
  )
  expect(
    screen.getByText('Você e Iara ainda não dividiram uma Sessão.'),
  ).toBeTruthy()
  cleanup()
  const alone = {
    ...NEVER,
    people: [NEVER.people[0]!],
    stats: { ...NEVER.stats, people: ['bruno'] },
  }
  render(<GroupStatsScreen slugs={['bruno']} page={alone} viewer="bruno" />)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Suas estatísticas',
  )
  expect(
    screen.getByText('Você ainda não esteve em nenhuma Sessão.'),
  ).toBeTruthy()
})
