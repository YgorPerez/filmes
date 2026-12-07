// @vitest-environment happy-dom
// Excluir Sessão's dialog (#370): it asks what happens to the Fatos only
// when the Session has some, posts the mode, and Cancelar only closes.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { SessionDelete } from './session-delete'

afterEach(cleanup)

it('asks what to do with the Fatos, and posts the choice to the Session', () => {
  render(<SessionDelete action="/sessoes/s1/excluir" hasFacts />)
  fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
  const dialog = screen.getByRole('dialog', { name: 'Excluir Sessão?' })
  expect((dialog as HTMLDialogElement).open).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: /^Apagar tudo/ }))
  const form = dialog.querySelector('form')!
  expect(form.getAttribute('action')).toBe('/sessoes/s1/excluir')
  expect(Object.fromEntries(new FormData(form))).toEqual({ modo: 'erase' })
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect((dialog as HTMLDialogElement).open).toBe(false)
})

it('asks nothing of a Session without Fatos', () => {
  render(<SessionDelete action="/sessoes/s1/excluir" hasFacts={false} />)
  fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
  expect(screen.queryByRole('radio')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Excluir Sessão' }).getAttribute('type'),
  ).toBe('submit')
})
