import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { cx, DS_TOKENS } from './cx'

const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const declared = (scale: string) =>
  new Set(
    [...tokens.matchAll(new RegExp(`^\\s+--${scale}-([a-z0-9-]+):`, 'gm'))]
      .map((m) => m[1])
      .filter((name) => !name.includes('--')),
  )

describe('cx', () => {
  it.each(Object.keys(DS_TOKENS) as (keyof typeof DS_TOKENS)[])(
    'knows every %s token of ds/tokens.css',
    (scale) => {
      expect(new Set(DS_TOKENS[scale])).toEqual(declared(scale))
    },
  )

  it('tells a type size from a colour, the later winning', () => {
    expect(cx('text-title-s text-fg', 'text-caption')).toBe(
      'text-fg text-caption',
    )
    expect(cx('text-fg', 'text-fg-2')).toBe('text-fg-2')
  })

  it('drops the parts that are off', () => {
    expect(cx('px-4', false, undefined, null, 'py-2')).toBe('px-4 py-2')
  })
})
