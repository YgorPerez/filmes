// @vitest-environment jsdom
// Meu gosto's "Programas" (#635, #1154): each she sees with what it marks
// and whose it is, its edit and remove forms, "Restaurar padrões", what the
// last post did, and the empty list.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { MyPrograms } from '#/platform/programs'
import { ProgramList } from './programs'
import { PROGRAM_ANSWERS, PROGRAMS } from './programs.copy'

afterEach(cleanup)

const FRIDAY = {
  name: 'Sexta com a Iara',
  fields: { moods: ['leve'], maxDuration: 120, noSad: true },
  own: true,
}

const CHOICES = {
  moods: ['leve', 'tenso'],
  noMoods: ['leve', 'tenso'],
  sliders: [],
}

const mine = (
  programs: MyPrograms['programs'] = [FRIDAY],
  changed = false,
): MyPrograms => ({ programs, changed, choices: CHOICES })

const fieldsOf = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form))

describe('ProgramList', () => {
  it('lists each with what it marks, and posts an edit and a removal', () => {
    render(<ProgramList programs={mine()} />)
    const region = within(
      screen.getByRole('region', { name: PROGRAMS.list.title }),
    )
    expect(region.getByText('leve · até 2h · nada triste')).toBeTruthy()

    const edit = region.getByRole('form', {
      name: 'Editar o Programa Sexta com a Iara',
      hidden: true,
    }) as HTMLFormElement
    expect(edit.getAttribute('action')).toBe('/meu-gosto/programas/enviar')
    expect(fieldsOf(edit)).toEqual({
      acao: 'editar',
      anterior: 'Sexta com a Iara',
      nome: 'Sexta com a Iara',
      climas: 'leve',
      crianca: '',
      duracao: '120',
      desde: '',
      ate: '',
      idioma: '',
      'sem-tristeza': 'sim',
    })

    const remove = region.getByRole('form', {
      name: 'Excluir o Programa Sexta com a Iara',
    }) as HTMLFormElement
    expect(fieldsOf(remove)).toEqual({
      acao: 'tirar',
      nome: 'Sexta com a Iara',
    })
  })

  it("says whose each is: the app's, the app's she changed, or hers", () => {
    render(
      <ProgramList
        programs={mine([
          { name: 'Encontro', fields: { noSlow: true }, own: false },
          {
            name: 'Noite com as crianças',
            fields: { noSad: true },
            own: true,
            overrides: true,
          },
          FRIDAY,
        ])}
      />,
    )
    expect(screen.getByText('do app · nada lento')).toBeTruthy()
    expect(
      screen.getByText('do app, mudado por você · nada triste'),
    ).toBeTruthy()
    expect(
      screen.getByRole('form', {
        name: 'Editar o Programa Encontro',
        hidden: true,
      }),
    ).toBeTruthy()
    expect(
      screen.getByRole('form', { name: 'Excluir o Programa Encontro' }),
    ).toBeTruthy()
  })

  it('offers Restaurar padrões only once she changed one of the app’s', () => {
    render(<ProgramList programs={mine()} />)
    expect(
      screen.queryByRole('form', { name: PROGRAMS.list.restore }),
    ).toBeNull()
    cleanup()
    render(<ProgramList programs={mine([FRIDAY], true)} />)
    const restore = screen.getByRole('form', {
      name: PROGRAMS.list.restore,
    }) as HTMLFormElement
    expect(fieldsOf(restore)).toEqual({ acao: 'restaurar' })
  })

  it('says what the last post did: done as a notice, a refusal as an alert', () => {
    render(<ProgramList programs={mine()} answer="tirado" />)
    expect(screen.getByRole('status').textContent).toBe(PROGRAM_ANSWERS.tirado)
    cleanup()
    render(<ProgramList programs={mine()} answer="programa-usado" />)
    expect(screen.getByRole('alert').textContent).toBe(
      PROGRAM_ANSWERS['programa-usado'],
    )
  })

  it('says how to make one when she sees none, and nothing without the engine', () => {
    render(<ProgramList programs={mine([])} />)
    expect(screen.getByText(PROGRAMS.list.empty)).toBeTruthy()
    cleanup()
    const { container } = render(<ProgramList programs={null} />)
    expect(container.textContent).toBe('')
  })
})
