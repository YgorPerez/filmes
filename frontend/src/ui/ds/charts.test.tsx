// @vitest-environment jsdom
import tokens from './tokens.css?raw'
import { describe, afterEach, expect, it } from 'vite-plus/test'
import { cleanup, render, screen, within } from '@testing-library/react'
import { ChartTable, StatTile } from './stat-tile'
import { cx, TOKENS } from './cx'

describe('charts', () => {
  // The chart pieces (#611): what the drawing shows, a screen reader reads as
  // text or as a visually hidden table, every value of it.

  afterEach(cleanup)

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
})

describe('cx', () => {
  const declared = (scale: string) =>
    new Set(
      [...tokens.matchAll(new RegExp(`^\\s+--${scale}-([a-z0-9-]+):`, 'gm'))]
        .map((m) => m[1])
        .filter((name) => !name.includes('--')),
    )

  describe('class merge', () => {
    it.each(Object.keys(TOKENS) as (keyof typeof TOKENS)[])(
      'knows every %s token of the theme',
      (scale) => {
        expect(new Set(TOKENS[scale])).toEqual(declared(scale))
      },
    )

    it('lets a later class replace a height and a padding', () => {
      const classes = cx(
        'inline-flex min-h-control rounded-full px-3.5 text-control-s',
        'min-h-[64px] px-0',
      ).split(' ')
      expect(classes).toContain('min-h-[64px]')
      expect(classes).not.toContain('min-h-control')
      expect(classes).toContain('px-0')
      expect(classes).not.toContain('px-3.5')
    })

    it('tells a type size from a colour', () => {
      expect(cx('text-control-s text-fg', 'text-caption')).toBe(
        'text-fg text-caption',
      )
      expect(cx('text-fg', 'text-fg-2')).toBe('text-fg-2')
      expect(cx('text-control-m text-on-brand', 'text-fg')).toBe(
        'text-control-m text-fg',
      )
    })
    it('drops the parts that are off', () => {
      expect(cx('px-4', false, undefined, null, 'py-2')).toBe('px-4 py-2')
    })
  })
})
