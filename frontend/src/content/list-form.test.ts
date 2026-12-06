import { describe, expect, it } from 'vite-plus/test'
import { dropped, formItems, listDone, listRefusal, moved } from './list-form'

const form = (fields: ReadonlyArray<readonly [string, string]>) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return body
}

const rows = [
  ['filme', 'tt1'],
  ['nota', 'a'],
  ['filme', 'tt2'],
  ['nota', 'b'],
  ['filme', 'tt3'],
  ['nota', 'c'],
] as const

describe('the Listas forms', () => {
  it('keep only the notices and refusals they know', () => {
    expect(listDone('salva')).toBe('salva')
    expect(listDone('<b>')).toBeUndefined()
    expect(listRefusal('muitos')).toBe('muitos')
    expect(listRefusal(3)).toBeUndefined()
  })

  it('move a film one place, and keep the order past either end', () => {
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moved(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b'])
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
    expect(moved(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c'])
    expect(moved(['a', 'b', 'c'], -1, 1)).toEqual(['a', 'b', 'c'])
    expect(moved(['a', 'b', 'c'], 3, -1)).toEqual(['a', 'b', 'c'])
  })

  it('drop a dragged film where it lands, inside the list', () => {
    expect(dropped(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(dropped(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b'])
    expect(dropped(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a'])
    expect(dropped(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c'])
    expect(dropped(['a', 'b', 'c'], -1, 0)).toEqual(['a', 'b', 'c'])
    expect(dropped(['a', 'b', 'c'], 3, 0)).toEqual(['a', 'b', 'c'])
  })

  it('read the films with their notes, without the empty rows', () => {
    const body = form([...rows, ['filme', '  '], ['filme', ' tt4 ']])
    body.append('filme', new Blob(['x']))
    expect(formItems(body)).toEqual({
      items: [
        { film: 'tt1', note: 'a' },
        { film: 'tt2', note: 'b' },
        { film: 'tt3', note: 'c' },
        { film: 'tt4', note: '' },
      ],
      moved: false,
    })
  })

  it('do the row button the form came with', () => {
    const films = (fields: ReadonlyArray<readonly [string, string]>) =>
      formItems(form([...rows, ...fields])).items.map((item) => item.film)
    expect(films([['mover', '1:cima']])).toEqual(['tt2', 'tt1', 'tt3'])
    expect(films([['mover', '1:baixo']])).toEqual(['tt1', 'tt3', 'tt2'])
    expect(films([['tirar', '0']])).toEqual(['tt2', 'tt3'])
    expect(formItems(form([...rows, ['tirar', '0']])).moved).toBe(true)
  })

  it('ignore a row button it cannot read', () => {
    for (const fields of [
      [['mover', '1:lado']],
      [['mover', 'x:cima']],
      [['tirar', 'x']],
    ] as const)
      expect(formItems(form([...rows, ...fields])).moved).toBe(false)
  })
})
