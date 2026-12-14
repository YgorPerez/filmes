// What a Pessoa's form would be refused for, which the page marks before
// the post (#268), and the line under her Notas count (#1098). No DOM: the
// server's own reader (`parseAction`) and the copy.
import { personActionInput } from '#/content/people-inputs'
import { describe, expect, it } from 'vite-plus/test'
import { formProblem, parseAction } from '#/content/person-action'
import { PERSON } from './person.copy'

const formOf = (fields: Record<string, string | undefined>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields))
    if (value !== undefined) data.set(name, value)
  return personActionInput.read(data)
}

describe('formProblem', () => {
  it.each([
    [{ acao: 'declarar' }, { field: 'texto', problem: 'required' }],
    [
      { acao: 'relatar', texto: 'x', alvo: 'abc' },
      { field: 'alvo', problem: 'id' },
    ],
    [
      { acao: 'declarar', texto: 'x', reacao: 'love' },
      { field: 'alvo', problem: 'reaction' },
    ],
    [{ acao: 'visto' }, { field: 'filme', problem: 'required' }],
    [
      { acao: 'visto', filme: 'Q1' },
      { field: 'filme', problem: 'film' },
    ],
    [
      { acao: 'visto', filme: 'tt1', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [{ acao: 'vetar' }, { field: 'alvo', problem: 'target' }],
    [
      { acao: 'vetar', texto: 'x' },
      { field: 'alvo', problem: 'target' },
    ],
    [
      { acao: 'vetar', texto: 'x', alvo: 'x1' },
      { field: 'alvo', problem: 'id' },
    ],
    [
      { acao: 'vetar', texto: 'x', alvo: 'Q1', grupo: 'slow' },
      { field: 'alvo', problem: 'both' },
    ],
    [
      { acao: 'editar', tipo: 'veto', id: 'vetos:1', texto: '' },
      { field: 'alvo', problem: 'target' },
    ],
    [
      { acao: 'editar', tipo: 'seen', id: 'vistos:1', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [
      { acao: 'editar', tipo: 'stated', id: 'declarados:1' },
      { field: 'texto', problem: 'required' },
    ],
    [{ acao: 'responder' }, { field: 'texto', problem: 'required' }],
    [{ acao: 'dar-acesso' }, { field: 'email', problem: 'required' }],
  ])('marks %j', (fields, problem) => {
    expect(formProblem(formOf(fields))).toEqual(problem)
    expect(parseAction(formOf(fields))).toBeNull()
  })

  it.each([
    { acao: 'visto', filme: 'tt1', nota: '10/10' },
    { acao: 'visto', filme: 'tt1', nota: '4,5' },
    { acao: 'vetar', texto: 'x', grupo: 'slow' },
    { acao: 'vetar', texto: 'x', alvo: 'Q1' },
    // The phrase is optional once the target is there (#1275).
    { acao: 'vetar', alvo: 'Q1' },
    { acao: 'declarar', texto: 'x', alvo: 'tt1', reacao: 'love' },
    { acao: 'responder', texto: 'sim', pergunta: 'p' },
    { acao: 'dar-acesso', email: 'a@b.c' },
    { acao: 'nada' },
  ])('passes %j', (fields) => {
    expect(formProblem(formOf(fields))).toBeNull()
  })
})

describe('the Notas count', () => {
  it('says in one line which of her Notas the big number counts (#1098)', () => {
    expect(PERSON.notes.apart(39, 30, null)).toBe(
      '30 notas suas. Outras 9 vieram de conversas e perguntas e não entram na sua escala.',
    )
    expect(PERSON.notes.apart(2, 1, 'Iara')).toBe(
      '1 nota de Iara. Outra veio de conversas e perguntas e não entra na escala.',
    )
  })
})
