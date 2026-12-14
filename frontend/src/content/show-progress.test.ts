import { showActionInput } from '#/content/catalog-inputs'
// Continuar assistindo (#520): the marking forms' fields, and the query a
// marking comes back with, read back as what happened.
import { describe, expect, it } from 'vite-plus/test'
import {
  parseShowMarking,
  readShowDone,
  showDoneQuery,
  showSearch,
  type ShowDone,
} from './show-progress'

const form = (fields: Record<string, string | string[]>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) body.append(name, one)
  return showActionInput.read(body)
}

describe('parseShowMarking', () => {
  it('needs the show and, for a marking, the episode it goes up to', () => {
    expect(parseShowMarking(form({ ate: 'tt12' }))).toBeNull()
    expect(parseShowMarking(form({ serie: 'Vila', ate: 'tt12' }))).toBeNull()
    expect(parseShowMarking(form({ serie: 'tt1' }))).toBeNull()
    expect(parseShowMarking(form({ serie: 'tt1', ate: 'tt12' }))).toEqual({
      kind: 'mark',
      show: 'tt1',
      upTo: 'tt12',
      now: false,
    })
  })

  it('undoes only episodes it can name', () => {
    expect(parseShowMarking(form({ serie: 'tt1', acao: 'desfazer' }))).toBe(
      null,
    )
    expect(
      parseShowMarking(
        form({ serie: 'tt1', acao: 'desfazer', episodio: ['tt11', 'T1E2'] }),
      ),
    ).toBeNull()
    expect(
      parseShowMarking(
        form({ serie: 'tt1', acao: 'desfazer', episodio: ['tt11', 'tt12'] }),
      ),
    ).toEqual({ kind: 'undo', show: 'tt1', episodes: ['tt11', 'tt12'] })
  })
})

describe('the query a marking comes back with', () => {
  it('keeps what it can read and drops the rest', () => {
    expect(
      showSearch({ serie: 'tt1', resultado: 'marcado', marcados: 'tt11,tt12' }),
    ).toEqual({ serie: 'tt1', resultado: 'marcado', marcados: 'tt11,tt12' })
    expect(
      showSearch({ serie: 'Vila', resultado: 'talvez', marcados: 'T1E1' }),
    ).toEqual({ serie: undefined, resultado: undefined, marcados: undefined })
    expect(showSearch({ serie: 1, resultado: 2, marcados: 3 })).toEqual({
      serie: undefined,
      resultado: undefined,
      marcados: undefined,
    })
  })

  it('reads back each result, and nothing without the show or the result', () => {
    const back = (done: ShowDone) =>
      readShowDone(showSearch(showDoneQuery(done)))
    const done: ShowDone[] = [
      { kind: 'marked', show: 'tt1', episodes: ['tt11', 'tt12'] },
      { kind: 'undone', show: 'tt1' },
      { kind: 'refused', show: 'tt1' },
    ]
    for (const one of done) expect(back(one)).toEqual(one)
    expect(readShowDone({ serie: 'tt1', resultado: 'marcado' })).toEqual({
      kind: 'marked',
      show: 'tt1',
      episodes: [],
    })
    expect(readShowDone({ serie: 'tt1' })).toBeUndefined()
    expect(readShowDone({ resultado: 'desfeito' })).toBeUndefined()
  })
})
