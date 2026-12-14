// The rating mode's query and Pronto's form (#569), and the poster's Já vi
// form (#562): what the page sends goes through, the rest is dropped.
import { rateModeInput } from '#/content/taste-inputs'
import { describe, expect, it } from 'vite-plus/test'
import {
  parseRatingMode,
  ratingModeHref,
  ratingModeSearch,
} from './gallery-rating'
import { markSeenInput } from './catalog-inputs'
import { parseSeen } from './gallery-seen'

const formOf = (fields: readonly (readonly [string, string | Blob])[]) => {
  const form = new FormData()
  for (const [name, value] of fields) form.append(name, value)
  return form
}

describe('ratingModeSearch', () => {
  it('keeps a slug and a known refusal, and drops the rest', () => {
    expect(ratingModeSearch({ pessoa: 'teo', erro: 'dono' })).toEqual({
      pessoa: 'teo',
      erro: 'dono',
    })
    expect(ratingModeSearch({ pessoa: 'Não É Slug', erro: 'xpto' })).toEqual({})
  })

  it('keeps the Sagas shelf (#1508), which the browse never reads', () => {
    const search = ratingModeSearch({ sagas: 'sim', pessoa: 'teo', q: 'cais' })
    expect(search).toEqual({ sagas: 'sim', pessoa: 'teo', q: 'cais' })
    expect(ratingModeSearch({ sagas: 'nao' })).toEqual({})
    expect(ratingModeHref({ pessoa: 'teo', sagas: 'sim' })).toBe(
      '/galeria/avaliar?pessoa=teo&sagas=sim',
    )
  })
})

describe('parseRatingMode', () => {
  it('reads the Notas and the films seen without one', () => {
    expect(
      parseRatingMode(
        rateModeInput.read(
          formOf([
            ['nota.tt9000101', ' 8 '],
            ['visto.tt9000102', ''],
          ]),
        ),
      ),
    ).toEqual({
      ratings: [{ film: 'tt9000101', rating: 8 }],
      seen: ['tt9000102'],
    })
  })

  it('refuses a field the page never sends, a file, or nothing', () => {
    expect(
      parseRatingMode(rateModeInput.read(formOf([['outro', '8']]))),
    ).toBeNull()
    expect(() =>
      rateModeInput.read(formOf([['nota.tt9000101', new Blob(['8'])]])),
    ).toThrow('Expected text')
    expect(
      parseRatingMode(rateModeInput.read(formOf([['nota.tt9000101', '11']]))),
    ).toBeNull()
    expect(parseRatingMode(rateModeInput.read(formOf([])))).toBeNull()
  })
})

const markOf = (fields: [string, string][]) =>
  markSeenInput.read(formOf(fields))

describe('parseSeen', () => {
  it('reads "Vi, sem nota", "reveria" and a Nota', () => {
    const mark = (nota: string) =>
      parseSeen(
        markOf([
          ['filme', 'tt9000101'],
          ['nota', nota],
        ]),
      )
    expect(mark('sem')).toEqual({
      kind: 'mark',
      film: 'tt9000101',
      said: 'seen',
    })
    expect(mark('reveria')).toEqual({
      kind: 'mark',
      film: 'tt9000101',
      said: 'rewatch',
    })
    expect(mark('7')).toEqual({ kind: 'mark', film: 'tt9000101', said: 7 })
  })

  it('refuses a bad film, a file, and more than two undo tokens', () => {
    expect(
      parseSeen(
        markOf([
          ['filme', 'x'],
          ['nota', 'sem'],
        ]),
      ),
    ).toBeNull()
    expect(() =>
      markSeenInput.read(
        formOf([
          ['filme', new Blob(['tt9000101'])],
          ['nota', 'sem'],
        ]),
      ),
    ).toThrow('Expected text')
    expect(
      parseSeen(
        markOf([
          ['desfazer', 'seen:a'],
          ['desfazer', 'seen:b'],
          ['desfazer', 'seen:c'],
        ]),
      ),
    ).toBeNull()
    expect(parseSeen(markOf([['desfazer', 'seen:a']]))).toEqual({
      kind: 'undo',
      tokens: ['seen:a'],
    })
  })
})
