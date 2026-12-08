// Where a Pessoa page's post comes back to (#273) and what its query keeps:
// the ficha that posted, the refused field, the notice and the refusal.
import { describe, expect, it } from 'vite-plus/test'
import {
  formProblem,
  nameSearch,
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

describe('formProblem, field by field', () => {
  it.each<[Record<string, string>, unknown]>([
    [{ acao: 'renomear' }, { field: 'nome', problem: 'required' }],
    [{ acao: 'renomear', nome: 'Iara' }, null],
    [{ acao: 'nascimento' }, { field: 'ano', problem: 'required' }],
    [{ acao: 'nascimento', ano: '2016' }, null],
    [{ acao: 'nascimento', tirar: 'sim' }, null],
    [{ acao: 'favoritos' }, null],
    [
      { acao: 'favoritos', adicionar: 'sim', filme: 'Q1' },
      { field: 'filme', problem: 'film' },
    ],
    [{ acao: 'favoritos', adicionar: 'sim', filme: 'tt1' }, null],
    [{ acao: 'responder' }, { field: 'texto', problem: 'required' }],
    [{ acao: 'dar-acesso' }, { field: 'email', problem: 'required' }],
    [
      { acao: 'editar', tipo: 'seen', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [{ acao: 'editar', tipo: 'seen', nota: '8/10' }, null],
    [{ acao: 'editar', tipo: 'seen' }, null],
    [
      { acao: 'declarar', filme_busca: 'cais' },
      { field: 'filme', problem: 'unpicked' },
    ],
    [
      { acao: 'vetar', alvo_busca: 'terror' },
      { field: 'alvo', problem: 'unpicked' },
    ],
    [{ acao: 'outra' }, null],
  ])('%o: %o', (fields, problem) => {
    expect(formProblem(form(fields))).toEqual(problem)
  })
})

describe('nameSearch', () => {
  it('keeps what the Guia’s name form did, and nothing else', () => {
    expect(nameSearch({ em: 'vetos', feito: 'gravado' })).toEqual({})
    expect(nameSearch({ em: 'nome', feito: 'gravado', erro: 'x' })).toEqual({
      em: 'nome',
      feito: 'gravado',
      erro: undefined,
      campo: undefined,
    })
  })

  it('keeps an item’s fato_id and drops anything else', () => {
    const search = personSearch({ editar: 'vetos:3f2a', item: 'a b' })
    expect(search.editar).toBe('vetos:3f2a')
    expect(search.item).toBeUndefined()
  })
})
