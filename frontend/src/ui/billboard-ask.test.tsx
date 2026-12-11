// @vitest-environment happy-dom
// Nada agradou? (#549): with `askRequest`, the Cartaz opens with the new
// request above the list instead of the acrescentar after it, and what the
// Dono says there goes as the acrescentar of the reply.
import { cleanup, render, screen } from '@testing-library/react'
import type { FormEvent } from 'react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Billboard } from './billboard'
import { ASK } from './billboard-ask.copy'
import { withPreset } from './billboard-ask-preset'
import { BILLBOARD } from './billboard.copy'
import { CLOSED, MODEL } from './billboard.fixture'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const ASKING = {
  ...MODEL,
  askRequest: { presets: ['Noite com as crianças', 'Encontro'] },
}

describe('Nada agradou?', () => {
  it('asks above the list, with the Programa in the request that goes', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<(event: FormEvent<HTMLFormElement>) => void>(
      (event) => event.preventDefault(),
    )
    render(
      <Billboard
        billboard={ASKING}
        post={{ onSubmit, busy: false, sending: false }}
      />,
    )

    const heading = screen.getByRole('heading', { name: ASK.title })
    const [firstCard] = screen.getAllByRole('article')
    expect(
      heading.compareDocumentPosition(firstCard!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.queryByLabelText(/Acrescentar/)).toBeNull()

    await user.click(screen.getByRole('checkbox', { name: 'Encontro' }))
    await user.type(screen.getByLabelText(/Pedido/), ', algo leve')
    await user.click(screen.getByRole('button', { name: BILLBOARD.reply.send }))

    expect(onSubmit).toHaveBeenCalledOnce()
    const text = document.querySelector<HTMLInputElement>('input[name="texto"]')
    expect(text?.value).toContain('acrescentar: Encontro, algo leve')
  })

  it('offers the Climas, not the Painel steps conhecido and desconhecido (#1647)', () => {
    render(
      <Billboard
        billboard={{
          ...ASKING,
          moodChoices: ['leve', 'conhecido', 'desconhecido', 'tenso'],
        }}
      />,
    )
    expect(screen.getByRole('checkbox', { name: 'leve' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'tenso' })).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: 'conhecido' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'desconhecido' })).toBeNull()
  })

  it('says nothing without askRequest or once the Session is closed', () => {
    render(<Billboard billboard={MODEL} />)
    expect(screen.queryByRole('heading', { name: ASK.title })).toBeNull()
    cleanup()
    render(
      <Billboard billboard={{ ...CLOSED, askRequest: ASKING.askRequest }} />,
    )
    expect(screen.queryByRole('heading', { name: ASK.title })).toBeNull()
  })
})

describe('withPreset', () => {
  it('writes the Programa in the request once, and takes it out', () => {
    expect(withPreset('', 'Encontro', true)).toBe('Encontro')
    expect(withPreset('algo leve', 'Encontro', true)).toBe(
      'algo leve, Encontro',
    )
    expect(withPreset('Encontro, algo leve', 'Encontro', true)).toBe(
      'algo leve, Encontro',
    )
    expect(withPreset('Encontro, algo leve', 'Encontro', false)).toBe(
      'algo leve',
    )
  })
})
