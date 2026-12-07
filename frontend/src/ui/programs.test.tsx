// @vitest-environment jsdom
// Meu gosto's "Programas" (#635): each of hers with what it marks, its
// rename and remove forms, what the last post did, and the empty list.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ProgramList } from './programs'
import { PROGRAM_ANSWERS, PROGRAMS } from './programs.copy'

afterEach(cleanup)

const FRIDAY = {
  name: 'Sexta com a Iara',
  fields: { moods: ['leve'], maxDuration: 120, noSad: true },
  own: true,
}

const fieldsOf = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form))

describe('ProgramList', () => {
  it('lists hers with what each marks, and posts a rename and a removal', () => {
    render(<ProgramList programs={[FRIDAY]} />)
    const region = within(
      screen.getByRole('region', { name: PROGRAMS.list.title }),
    )
    expect(region.getByText('leve · até 2h · nada triste')).toBeTruthy()

    const rename = region.getByRole('form', {
      name: 'Renomear Sexta com a Iara',
      hidden: true,
    }) as HTMLFormElement
    expect(rename.getAttribute('action')).toBe('/meu-gosto/programas/enviar')
    expect(fieldsOf(rename)).toEqual({
      acao: 'renomear',
      anterior: 'Sexta com a Iara',
      nome: 'Sexta com a Iara',
    })

    const remove = region.getByRole('form', {
      name: 'Excluir o Programa Sexta com a Iara',
    }) as HTMLFormElement
    expect(fieldsOf(remove)).toEqual({
      acao: 'tirar',
      nome: 'Sexta com a Iara',
    })
  })

  it('says what the last post did: done as a notice, a refusal as an alert', () => {
    render(<ProgramList programs={[FRIDAY]} answer="tirado" />)
    expect(screen.getByRole('status').textContent).toBe(PROGRAM_ANSWERS.tirado)
    cleanup()
    render(<ProgramList programs={[FRIDAY]} answer="programa-usado" />)
    expect(screen.getByRole('alert').textContent).toBe(
      PROGRAM_ANSWERS['programa-usado'],
    )
  })

  it('says how to make one when she has none, and nothing without the engine', () => {
    render(<ProgramList programs={[]} />)
    expect(screen.getByText(PROGRAMS.list.empty)).toBeTruthy()
    cleanup()
    const { container } = render(<ProgramList programs={null} />)
    expect(container.textContent).toBe('')
  })
})
