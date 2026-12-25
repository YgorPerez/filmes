import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { valueOrCode } from './engine-log'

test('a read that failed leaves only its code in the log', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => error.mockRestore())
  expect(valueOrCode('platform key', { exitCode: 0, output: true })).toBe(true)
  expect(error).not.toHaveBeenCalled()
  expect(
    valueOrCode('platform key', {
      exitCode: 1,
      output: { error: { code: 'unknown_household', message: 'Casa SECRET' } },
    }),
  ).toBeNull()
  expect(error.mock.calls).toEqual([
    ['engine: platform key: unknown_household'],
  ])
})
