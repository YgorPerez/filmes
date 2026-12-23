// @vitest-environment jsdom
import { describe, afterEach, expect, it } from 'vite-plus/test'
import { cleanup, render, screen, within } from '@testing-library/react'
import { BarList, CalendarHeat, Histogram, LineChart } from './bar-list'
import { ChartTable, Columns, StatTile } from './stat-tile'
import { readFileSync } from 'node:fs'
import { cx, TOKENS } from './cx'

describe('charts', () => {
  // The chart pieces (#611): what the drawing shows, a screen reader reads as
  // text or as a visually hidden table, every value of it.

  afterEach(cleanup)

  /** The text a screen reader reads in `element`: without what is hidden. */
  const readText = (element: Element) => {
    const copy = element.cloneNode(true) as Element
    for (const hidden of copy.querySelectorAll('[aria-hidden="true"]'))
      hidden.remove()
    return copy.textContent
  }

  /** The text of each row of the table named `caption`, cells joined by `|`. */
  const rowsOf = (caption: string) =>
    within(screen.getByRole('table', { name: caption }))
      .getAllByRole('row')
      .map((row) =>
        [...row.querySelectorAll('th, td')]
          .map((cell) => cell.textContent)
          .join('|'),
      )

  it('a table says its head and every row, numbers in pt-BR', () => {
    render(
      <ChartTable
        caption="Filmes por década"
        head={['Década', 'Filmes']}
        rows={[
          ['1990', 1234],
          ['2000', 0.5],
        ]}
      />,
    )
    expect(rowsOf('Filmes por década')).toEqual([
      'Década|Filmes',
      '1990|1.234',
      '2000|0,5',
    ])
  })

  it('a stat tile says its number and what it counts', () => {
    render(<StatTile value={1234} label="filmes" />)
    expect(screen.getByText('1.234')).toBeTruthy()
    expect(screen.getByText('filmes')).toBeTruthy()
  })

  it('a bar list says each label and number, in order, with its link', () => {
    render(
      <BarList
        caption="Diretores mais vistos"
        items={[
          { label: 'Helena Prado', value: 12, href: '/pessoa/helena' },
          { label: 'Rui Lobo', value: 3, poster: null },
        ]}
      />,
    )
    const list = screen.getByRole('list', { name: 'Diretores mais vistos' })
    expect(within(list).getAllByRole('listitem').map(readText)).toEqual([
      'Helena Prado12',
      'Rui Lobo3',
    ])
    expect(
      within(list)
        .getByRole('link', { name: 'Helena Prado' })
        .getAttribute('href'),
    ).toBe('/pessoa/helena')
  })

  it('columns put every label and value in the table', () => {
    render(
      <Columns
        caption="Filmes por mês"
        head={['Mês', 'Filmes']}
        items={[
          { label: 'jan', value: 4 },
          { label: 'fev', value: 0 },
          { label: 'mar', value: 11 },
        ]}
      />,
    )
    expect(rowsOf('Filmes por mês')).toEqual([
      'Mês|Filmes',
      'jan|4',
      'fev|0',
      'mar|11',
    ])
  })

  it('a histogram has a row for each half star, and keeps every Nota', () => {
    render(
      <Histogram caption="Notas" counts={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]} />,
    )
    expect(rowsOf('Notas')).toEqual([
      'Estrelas|Filmes',
      '0,5|0',
      '1|1',
      '1,5|2',
      '2|3',
      '2,5|4',
      '3|5',
      '3,5|6',
      '4|7',
      '4,5|8',
      '5|9',
    ])
  })

  it('a calendar lists every day with films, by date', () => {
    render(
      <CalendarHeat
        caption="Assistidas em 2026"
        year={2026}
        days={[
          { date: '2026-12-05', count: 2 },
          { date: '2026-01-01', count: 1 },
          { date: '2026-03-10', count: 0 },
        ]}
      />,
    )
    expect(rowsOf('Assistidas em 2026')).toEqual([
      'Dia|Filmes',
      '1 de jan.|1',
      '5 de dez.|2',
    ])
  })

  it('a line gives each Presente a column and each point a cell', () => {
    render(
      <LineChart
        caption="Satisfação"
        head="Sessão"
        labels={['out', 'nov', 'dez']}
        series={[
          {
            person: { color: 1, initial: 'B', name: 'Bruno' },
            values: [0.5, null, 0.75],
          },
          {
            person: { color: 2, initial: 'V', name: 'Vera' },
            values: [1, 0.25, 0],
          },
        ]}
        format={(value) => `${value * 100}%`}
      />,
    )
    expect(rowsOf('Satisfação')).toEqual([
      'Sessão|Bruno|Vera',
      'out|50%|100%',
      'nov|—|25%',
      'dez|75%|0%',
    ])
    // The legend names each Presente beside her colour.
    expect(screen.getAllByText('Bruno').length).toBeGreaterThan(1)
  })
})

describe('cx', () => {
  const tokens = ['../tokens.css', './tokens.css']
    .map((file) => readFileSync(new URL(file, import.meta.url), 'utf8'))
    .join('\n')
  const declared = (scale: string) =>
    new Set(
      [...tokens.matchAll(new RegExp(`^\\s+--${scale}-([a-z0-9-]+):`, 'gm'))]
        .map((m) => m[1])
        .filter((name) => !name.includes('--')),
    )

  describe('class merge', () => {
    it.each(Object.keys(TOKENS) as (keyof typeof TOKENS)[])(
      'knows every %s token of the two themes',
      (scale) => {
        expect(new Set(TOKENS[scale])).toEqual(declared(scale))
      },
    )

    it('lets a later class replace a height and a padding', () => {
      const classes = cx(
        'inline-flex min-h-touch rounded-pill px-xl font-display text-control',
        'min-h-[64px] px-0',
      ).split(' ')
      expect(classes).toContain('min-h-[64px]')
      expect(classes).not.toContain('min-h-touch')
      expect(classes).toContain('px-0')
      expect(classes).not.toContain('px-xl')
    })

    it('tells a type size from a colour', () => {
      expect(cx('text-control text-ink', 'text-meta')).toBe(
        'text-ink text-meta',
      )
      expect(cx('text-ink', 'text-ink-2')).toBe('text-ink-2')
      expect(cx('text-control-m text-on-brand', 'text-fg')).toBe(
        'text-control-m text-fg',
      )
    })
    it('drops the parts that are off', () => {
      expect(cx('px-4', false, undefined, null, 'py-2')).toBe('px-4 py-2')
    })
  })
})
