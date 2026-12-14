import { describe, expect, it } from 'vite-plus/test'
import { dropped, listDone, listRefusal, moved } from './list-form'

import { listEdit, editOf } from './list-mutations'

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

  it('keeps notes with their film and validates each item on the server', () => {
    const form = new FormData()
    form.set('titulo', ' Mar ')
    form.set('buscar', 'farol')
    form.set('tecla', 'enter')
    const items = [
      { film: 'tt1', note: '' },
      { film: 'tt2', note: 'Rever' },
    ]
    const data = editOf('id', items, form)
    expect(listEdit(data)).toEqual({
      id: 'id',
      title: 'Mar',
      description: '',
      ranked: false,
      visibility: 'private',
      items,
      query: 'farol',
    })
    expect(() =>
      listEdit(
        Object.assign({}, data, { items: [{ film: 'tt1', note: false }] }),
      ),
    ).toThrow('Expected list text')
    expect(() =>
      listEdit(Object.assign({}, data, { visibility: 'other' })),
    ).toThrow('Invalid visibility')
  })
})
