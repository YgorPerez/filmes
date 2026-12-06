// The Programas' forms (#635): what Meu gosto posts, when a session form
// asks to save itself, and the edit form as the Dono left it.
import { describe, expect, it } from 'vite-plus/test'
import { parseProgramAction, programSaveAsked } from './programs'

const form = (fields: [string, string][]) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return body
}

describe('programSaveAsked', () => {
  it('is its button, or Enter with a name typed', () => {
    expect(programSaveAsked(form([['salvar-programa', 'sim']]))).toBe(true)
    expect(
      programSaveAsked(
        form([
          ['tecla', 'enter'],
          ['programa-nome', 'Sexta'],
        ]),
      ),
    ).toBe(true)
    expect(
      programSaveAsked(
        form([
          ['tecla', 'enter'],
          ['programa-nome', ' '],
        ]),
      ),
    ).toBe(false)
    expect(programSaveAsked(form([['programa-nome', 'Sexta']]))).toBe(false)
  })
})

describe('parseProgramAction', () => {
  it('reads a rename and a removal, and nothing else', () => {
    expect(
      parseProgramAction(
        form([
          ['acao', 'renomear'],
          ['anterior', 'A'],
          ['nome', ' B '],
        ]),
      ),
    ).toEqual({ kind: 'rename', name: 'B', previous: 'A' })
    expect(
      parseProgramAction(
        form([
          ['acao', 'renomear'],
          ['anterior', 'A'],
        ]),
      ),
    ).toEqual({ kind: 'rename', name: '', previous: 'A' })
    expect(parseProgramAction(form([['acao', 'renomear']]))).toBeNull()
    expect(
      parseProgramAction(
        form([
          ['acao', 'tirar'],
          ['nome', 'A'],
        ]),
      ),
    ).toEqual({ kind: 'remove', name: 'A' })
    expect(parseProgramAction(form([['acao', 'tirar']]))).toBeNull()
    expect(parseProgramAction(form([['acao', 'outra']]))).toBeNull()
  })
})
