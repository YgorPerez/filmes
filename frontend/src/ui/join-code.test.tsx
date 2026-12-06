// @vitest-environment jsdom
// "Tenho um código" (#646): the field, why the last code came back, and the
// button while the form posts.
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { JoinCodeForm } from './join-code'
import { JOIN_CODE } from './join-code.copy'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('inside /participar it is a section of the page', () => {
  render(<JoinCodeForm />)
  expect(
    screen.getByRole('heading', { level: 2, name: JOIN_CODE.title }),
  ).toBeTruthy()
  const field = screen.getByRole('textbox', { name: /Código da Sessão/ })
  expect(field.getAttribute('aria-invalid')).toBeNull()
  expect(field.getAttribute('aria-describedby')).toBeNull()
})

test('on its own page it is the title, and says why the code came back', () => {
  render(<JoinCodeForm page refusal="inexistente" />)
  expect(
    screen.getByRole('heading', { level: 1, name: JOIN_CODE.title }),
  ).toBeTruthy()
  const field = screen.getByRole('textbox', { name: /Código da Sessão/ })
  expect(field.getAttribute('aria-invalid')).toBe('true')
  const problem = document.getElementById(
    field.getAttribute('aria-describedby') ?? '',
  )
  expect(problem?.textContent).toContain(JOIN_CODE.refusals.inexistente)
})

test('waits while the code goes to the server', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
  )
  render(<JoinCodeForm />)
  const user = userEvent.setup()
  await user.type(
    screen.getByRole('textbox', { name: /Código da Sessão/ }),
    'ABC234',
  )
  await user.click(screen.getByRole('button', { name: JOIN_CODE.enter }))
  expect(
    await screen.findByRole('button', { name: JOIN_CODE.entering }),
  ).toHaveProperty('disabled', true)
})
