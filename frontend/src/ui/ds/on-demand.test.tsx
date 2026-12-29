// @vitest-environment happy-dom
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, test } from 'vite-plus/test'
import { onDemand, useArrived, useOnceOpen } from './on-demand'

/** A sheet whose module arrives when the test says so. */
function lateSheet() {
  const module = Promise.withResolvers<() => string>()
  const piece = onDemand<object>(() => module.promise)
  const Sheet = ({ open }: { open: boolean }) => {
    const drawn = useOnceOpen(piece, open)
    return drawn && piece.draw(drawn === 'now', {}, null)
  }
  return { module, Sheet }
}

/** Without `act`, which would show what React still holds back. */
function mount() {
  const root = document.createElement('div')
  return { root, react: createRoot(root) }
}

test('a sheet pressed before its module came is drawn as soon as it comes', async () => {
  const { module, Sheet } = lateSheet()
  const { root, react } = mount()
  react.render(createElement(Sheet, { open: false }))
  await sleep(20)
  react.render(createElement(Sheet, { open: true }))
  await sleep(20)
  expect(root.textContent).toBe('')
  module.resolve(() => 'the sheet')
  // React holds what replaces a fallback for 300 ms.
  await sleep(100)
  expect(root.textContent).toBe('the sheet')
  react.unmount()
})

test('a sheet let go before its module came stays closed', async () => {
  const { module, Sheet } = lateSheet()
  const { root, react } = mount()
  react.render(createElement(Sheet, { open: false }))
  await sleep(20)
  react.render(createElement(Sheet, { open: true }))
  await sleep(20)
  react.render(createElement(Sheet, { open: false }))
  await sleep(20)
  module.resolve(() => 'the sheet')
  await sleep(100)
  expect(root.textContent).toBe('')
  react.unmount()
})

test('a sheet whose module fails to come says so to the page', async () => {
  const { module, Sheet } = lateSheet()
  const errors: unknown[] = []
  const react = createRoot(document.createElement('div'), {
    onUncaughtError: (error) => errors.push(error),
  })
  react.render(createElement(Sheet, { open: false }))
  await sleep(20)
  react.render(createElement(Sheet, { open: true }))
  await sleep(20)
  const failure = new Error('the module did not come')
  module.reject(failure)
  await expect.poll(() => errors).toEqual([failure])
})

/** A place that shows something else until its piece arrives. */
function latePlace() {
  const module = Promise.withResolvers<() => string>()
  const piece = onDemand<object>(() => module.promise)
  const Place = () => {
    const arrived = useArrived(piece)
    return arrived ? piece.draw(arrived === 'now', {}, null) : 'waiting'
  }
  return { module, Place }
}

test('what stands in for a piece gives way as soon as it comes', async () => {
  const { module, Place } = latePlace()
  const { root, react } = mount()
  react.render(createElement(Place))
  await expect.poll(() => root.textContent).toBe('waiting')
  module.resolve(() => 'the player')
  await expect.poll(() => root.textContent, { timeout: 250 }).toBe('the player')
  react.unmount()
})

test('a place whose piece fails to come says so to the page', async () => {
  const { module, Place } = latePlace()
  const errors: unknown[] = []
  const root = document.createElement('div')
  const react = createRoot(root, {
    onUncaughtError: (error) => errors.push(error),
  })
  react.render(createElement(Place))
  await expect.poll(() => root.textContent).toBe('waiting')
  const failure = new Error('the module did not come')
  module.reject(failure)
  await expect.poll(() => errors).toEqual([failure])
})
