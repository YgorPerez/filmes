// A link that leaves the app (#4515): what she hears and what is told when the phone has nothing to open it.
import { createRequire } from 'node:module'
import { receiveFailures } from '@filmes/finder/failure-report'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

const openURL = vi.fn<(url: string) => Promise<void>>()
const show = vi.fn<(words: string, duration: number) => void>()
/** The app's own, which the site does not have. */
const phone = createRequire(
  new URL('../../../packages/finder/package.json', import.meta.url),
).resolve('react-native')
vi.doMock(phone, () => ({
  Linking: { openURL },
  ToastAndroid: { show, LONG: 1 },
}))

/** By a variable, as in `phone-facet-titles.test.tsx`. */
const MODULE = '../../../packages/finder/open-outside.ts'
const { openOutside } = await vi.importActual<{
  openOutside: (url: string, failed: string) => void
}>(MODULE)

const told: unknown[] = []
let stop: () => void
beforeEach(() => {
  told.length = 0
  show.mockClear()
  stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => told.push(failure),
  })
})
afterEach(() => stop())

test('a link that opens says nothing', async () => {
  openURL.mockResolvedValue()
  openOutside('https://exemplo.com/a', 'Não abriu.')
  await vi.waitFor(() =>
    expect(openURL).toHaveBeenCalledWith('https://exemplo.com/a'),
  )
  expect(show).not.toHaveBeenCalled()
  expect(told).toEqual([])
})

test('one that nothing opens says so and leaves its cause', async () => {
  const error = new Error('No Activity found')
  openURL.mockRejectedValue(error)
  openOutside('https://exemplo.com/a', 'Não abriu.')
  await vi.waitFor(() => expect(show).toHaveBeenCalledWith('Não abriu.', 1))
  expect(told).toEqual([{ operation: 'action', error }])
})
