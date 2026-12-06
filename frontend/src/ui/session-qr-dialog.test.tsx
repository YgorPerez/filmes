// @vitest-environment happy-dom
// The "Mostrar QR" dialog (#396, #646): it opens as a modal with the link's
// QR, the join code when the Session has one, and Fechar closes it.
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { QrDialog } from './session-qr-dialog'
import { SESSION_QR } from './session-link.copy'

afterEach(cleanup)

const URL_ = 'https://cinema.example/participar/2026-11-20-bruno?chave=abc'

test('opens with the QR and the join code, and Fechar closes it', async () => {
  const onClose = vi.fn<() => void>()
  render(<QrDialog url={URL_} code="K7Q2MX" onClose={onClose} />)
  const dialog = screen.getByRole('dialog', { name: SESSION_QR.title })
  expect((dialog as HTMLDialogElement).open).toBe(true)
  const qr = screen.getByRole('img', { name: SESSION_QR.image })
  expect(qr.querySelector('path')?.getAttribute('d')).toMatch(
    /^M\d+ \d+h1v1h-1z/u,
  )
  expect(
    screen.getByText(SESSION_QR.codeLead('cinema.example/participar')),
  ).toBeTruthy()
  expect(
    screen.getByLabelText(`${SESSION_QR.code}: K 7 Q 2 M X`).textContent,
  ).toBe('K7Q2MX')
  await userEvent.click(screen.getByRole('button', { name: SESSION_QR.close }))
  expect((dialog as HTMLDialogElement).open).toBe(false)
})

test('without a join code, shows only the QR', () => {
  render(<QrDialog url={URL_} code={null} onClose={() => undefined} />)
  expect(screen.getByRole('img', { name: SESSION_QR.image })).toBeTruthy()
  expect(
    screen.queryByText(SESSION_QR.codeLead('cinema.example/participar')),
  ).toBeNull()
})
