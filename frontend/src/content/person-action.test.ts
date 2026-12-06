// Where a Pessoa page's post comes back to (#273) and what its query keeps:
// the ficha that posted, the refused field, the notice and the refusal.
import { describe, expect, it } from 'vite-plus/test'
import {
  formProblem,
  parseAction,
  personSearch,
  problemParam,
  readProblemParam,
  sectionOfSpot,
  spotOf,
} from './person-action'

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

describe('spotOf', () => {
  it.each([
    [{ acao: 'declarar' }, 'declarados'],
    [{ acao: 'ajustar', elo: 'director' }, 'ajuste-director'],
    [{ acao: 'ajustar', elo: 'cor' }, 'ajustes'],
    [{ acao: 'remover', tipo: 'seen' }, 'vistos'],
    [{ acao: 'remover', tipo: 'report' }, 'relatos'],
    [{ acao: 'remover' }, 'vetos'],
    [{ acao: 'remover-pessoa' }, 'remover-pessoa'],
    [{ acao: 'favoritos' }, 'favoritos'],
    [{ acao: 'outra' }, undefined],
    [{}, undefined],
  ])('sends %o back to %s', (fields, spot) => {
    expect(spotOf(form(fields))).toBe(spot)
  })

  it('puts an Ajuste’s row in Ajustes', () => {
    expect(sectionOfSpot('ajuste-cast')).toBe('ajustes')
    expect(sectionOfSpot('vetos')).toBe('vetos')
  })
})

describe('the refused field in the query', () => {
  it('reads back what it wrote', () => {
    const param = problemParam({ field: 'alvo', problem: 'target' })
    expect(param).toBe('alvo:target')
    expect(readProblemParam(param)).toEqual({
      field: 'alvo',
      problem: 'target',
    })
  })

  it.each([undefined, 3, 'alvo', 'alvo:outro', 'Alvo:target', ':target'])(
    'takes %o for no field',
    (value) => {
      expect(readProblemParam(value)).toBeUndefined()
    },
  )
})

describe('personSearch', () => {
  it('keeps what the last form did, where and which field', () => {
    expect(
      personSearch({
        feito: 'gravado',
        erro: 'pedido',
        em: 'ajuste-cast',
        campo: 'texto:required',
      }),
    ).toEqual({
      feito: 'gravado',
      erro: 'pedido',
      em: 'ajuste-cast',
      campo: 'texto:required',
    })
  })

  it('drops what it does not know', () => {
    expect(
      personSearch({ feito: 'x', erro: 'y', em: 'Vetos!', campo: 'texto:z' }),
    ).toEqual({
      feito: undefined,
      erro: undefined,
      em: undefined,
      campo: undefined,
    })
    expect(personSearch({ em: 7 }).em).toBeUndefined()
  })
})

describe('Favoritos (#660)', () => {
  it('reads the new order, with a film added at the end', () => {
    expect(
      parseAction(
        form({
          acao: 'favoritos',
          filmes: 'tt9000103,tt9000101',
          adicionar: 'sim',
          filme: 'tt9000102',
        }),
      ),
    ).toEqual({
      kind: 'favorites',
      films: ['tt9000103', 'tt9000101', 'tt9000102'],
    })
  })

  it('reads an empty list as none', () => {
    expect(parseAction(form({ acao: 'favoritos', filmes: '' }))).toEqual({
      kind: 'favorites',
      films: [],
    })
  })

  it.each<Record<string, string>>([
    { filmes: 'tt1,tt2,tt3,tt4', adicionar: 'sim', filme: 'tt5' },
    { filmes: 'tt1,Q2' },
    { filmes: 'tt1', adicionar: 'sim' },
  ])('refuses %o', (fields) => {
    expect(parseAction(form({ acao: 'favoritos', ...fields }))).toBeNull()
  })

  it('marks the film field when the add form has none', () => {
    expect(formProblem(form({ acao: 'favoritos', adicionar: 'sim' }))).toEqual({
      field: 'filme',
      problem: 'required',
    })
  })
})
