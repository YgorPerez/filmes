import { expect, it } from 'vite-plus/test'
import { runPilot } from './wasm-pilot.ts'

it.each([
  { isolated: false, wasm: true },
  { isolated: true, wasm: false },
])('keeps native playback without loading a worker for %o', async (support) => {
  const attempts: string[] = []
  await runPilot(support, async (mode) => {
    attempts.push(mode)
    return false
  })
  expect(attempts).toEqual(['html'])
})

it('never starts HTML after cancellation', async () => {
  const attempts: string[] = []
  const result = await runPilot(
    { isolated: true, wasm: true },
    async (mode) => {
      attempts.push(mode)
      return 'cancelled'
    },
  )
  expect(attempts).toEqual(['wasm'])
  expect(result).toBe('cancelled')
})
