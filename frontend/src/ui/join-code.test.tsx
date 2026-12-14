// @vitest-environment jsdom
// "Tenho um código" (#646): the field, why the last code came back, and the
// button while the form posts.
import '#/ui/mutation.fixture'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { JoinCodeForm } from './join-code'
import { JOIN_CODE } from './join-code.copy'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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

test('after too many wrong codes, the field waits out the minute', () => {
  vi.useFakeTimers()
  try {
    render(<JoinCodeForm refusal="espera" wait={3} page />)
    const field = screen.getByRole('textbox', { name: /Código da Sessão/ })
    expect(screen.getByText(JOIN_CODE.refusals.espera)).toBeTruthy()
    expect(field).toHaveProperty('disabled', true)
    expect(
      screen.getByRole('button', { name: JOIN_CODE.enter }),
    ).toHaveProperty('disabled', true)
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(field).toHaveProperty('disabled', false)
    expect(screen.queryByText(JOIN_CODE.refusals.espera)).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})
