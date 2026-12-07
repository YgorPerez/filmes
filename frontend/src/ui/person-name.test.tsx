// @vitest-environment happy-dom
// "Seu nome" (#926): Meu gosto's slip and the Guia de início's question,
// each posting `renomear`, the guide's coming back home.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { PERSON } from './person.copy'
import { GuideName, NameSlip } from './person-name'
import { PERSON_NAME } from './person-name.copy'

afterEach(cleanup)

const fields = () =>
  Object.fromEntries(
    new FormData(
      screen.getByRole('button', { name: PERSON_NAME.save }).closest('form')!,
    ),
  )

it('the guide asks her name, prefilled, and comes back home', () => {
  render(<GuideName slug="ana-2" name="Ana" />)
  expect(screen.getByText(PERSON_NAME.guide)).toBeTruthy()
  expect(fields()).toMatchObject({
    acao: 'renomear',
    voltar: 'inicio',
    nome: 'Ana',
  })
})

it('the guide says the name was saved, or why not', () => {
  render(<GuideName slug="ana" name="Ana" notice="gravado" />)
  expect(screen.getByText(PERSON_NAME.saved)).toBeTruthy()
  cleanup()

  render(<GuideName slug="ana" name="Ana" notice="igual" />)
  expect(screen.getByText(PERSON.notices('Ana').igual)).toBeTruthy()
  cleanup()

  render(
    <GuideName slug="ana" name="Ana" notice="gravado" refusal="nome-usado" />,
  )
  expect(screen.getByText(PERSON.refusals('Ana')['nome-usado'])).toBeTruthy()
  expect(screen.queryByText(PERSON_NAME.saved)).toBeNull()
  cleanup()

  // `pedido` marks the field instead.
  render(<GuideName slug="ana" name="Ana" refusal="pedido" />)
  expect(screen.queryByText(PERSON.refusals('Ana').pedido)).toBeNull()
})

it('Meu gosto’s slip posts the name without going home', () => {
  render(<NameSlip slug="ana" name="Ana" status={<p>Nome salvo.</p>} />)
  expect(fields().voltar).toBeUndefined()
  expect(screen.getByText('Nome salvo.')).toBeTruthy()
})
