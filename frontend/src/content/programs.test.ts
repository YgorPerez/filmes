import { requestInput } from '#/content/session-input'
import { programsInput } from '#/content/taste-inputs'
// The Programas' forms (#635): what Meu gosto posts, when a session form
// asks to save itself.
import { describe, expect, it } from 'vite-plus/test'
import { parseProgramAction, programSaveAsked } from './programs'

const form = (fields: [string, string][]) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return body
}

describe('programSaveAsked', () => {
  it('is its button, or Enter with a name typed', () => {
    expect(
      programSaveAsked(requestInput.read(form([['salvar-programa', 'sim']]))),
    ).toBe(true)
    expect(
      programSaveAsked(
        requestInput.read(
          form([
            ['tecla', 'enter'],
            ['programa-nome', 'Sexta'],
          ]),
        ),
      ),
    ).toBe(true)
    expect(
      programSaveAsked(
        requestInput.read(
          form([
            ['tecla', 'enter'],
            ['programa-nome', ' '],
          ]),
        ),
      ),
    ).toBe(false)
    expect(
      programSaveAsked(requestInput.read(form([['programa-nome', 'Sexta']]))),
    ).toBe(false)
  })
})

const actionForm = (fields: [string, string][]) =>
  programsInput.read(form(fields))
describe('parseProgramAction', () => {
  it('reads an edit, a removal and a restore, and nothing else', () => {
    expect(
      parseProgramAction(
        actionForm([
          ['acao', 'editar'],
          ['anterior', 'A'],
          ['nome', ' B '],
        ]),
      ),
    ).toEqual({ kind: 'edit', name: 'B', previous: 'A' })
    expect(
      parseProgramAction(
        actionForm([
          ['acao', 'editar'],
          ['anterior', 'A'],
        ]),
      ),
    ).toEqual({ kind: 'edit', name: '', previous: 'A' })
    expect(parseProgramAction(actionForm([['acao', 'editar']]))).toBeNull()
    expect(
      parseProgramAction(
        actionForm([
          ['acao', 'tirar'],
          ['nome', 'A'],
        ]),
      ),
    ).toEqual({ kind: 'remove', name: 'A' })
    expect(parseProgramAction(actionForm([['acao', 'tirar']]))).toBeNull()
    expect(parseProgramAction(actionForm([['acao', 'restaurar']]))).toEqual({
      kind: 'restore',
    })
    expect(parseProgramAction(actionForm([['acao', 'outra']]))).toBeNull()
  })
})
