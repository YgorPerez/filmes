import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { cx, TOKENS } from './cx'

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
    expect(cx('text-control text-ink', 'text-meta')).toBe('text-ink text-meta')
    expect(cx('text-ink', 'text-ink-2')).toBe('text-ink-2')
    expect(cx('text-control-m text-on-brand', 'text-fg')).toBe(
      'text-control-m text-fg',
    )
  })
  it('drops the parts that are off', () => {
    expect(cx('px-4', false, undefined, null, 'py-2')).toBe('px-4 py-2')
  })
})
