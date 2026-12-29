// @vitest-environment happy-dom
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, test } from 'vite-plus/test'
import { onDemand, useArrived, useOnceOpen } from './on-demand'

/** A sheet whose module arrives when the test says so. */
function lateSheet() {
  const module = Promise.withResolvers<() => string>()
  let loads = 0
  const piece = onDemand<object>(() => {
    loads++
    return module.promise
  })
  const Sheet = ({ open }: { open: boolean }) => {
    const drawn = useOnceOpen(piece, open)
    return drawn && piece.draw(drawn === 'now', {}, null)
  }
  return { module, Sheet, piece, loads: () => loads }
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

test('a row shares one sheet load from the first button press through opening', async () => {
  const { module, Sheet, piece, loads } = lateSheet()
  const { root, react } = mount()
  const row = (open: boolean) => (
    <div>
      <button type="button" aria-label="Options" />
      <Sheet open={false} />
      <Sheet open={open} />
    </div>
  )
  document.body.append(root)
  try {
    flushSync(() => react.render(row(false)))
    root
      .querySelector('button')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(loads()).toBe(1)
    const reached = piece.preload()
    flushSync(() => react.render(row(true)))
    module.resolve(() => 'the sheet')
    await reached
    await expect.poll(() => root.textContent).toBe('the sheet')
    expect(loads()).toBe(1)
  } finally {
    react.unmount()
    root.remove()
  }
})

test('a failed shared load leaves the next reach free to retry', async () => {
  const failure = new Error('offline')
  let attempts = 0
  const piece = onDemand<object>(async () => {
    if (++attempts === 1) throw failure
    return () => 'ready'
  })
  const first = piece.preload()
  const second = piece.preload()
  await expect(Promise.allSettled([first, second])).resolves.toEqual([
    { status: 'rejected', reason: failure },
    { status: 'rejected', reason: failure },
  ])
  await piece.preload()
  expect(piece.isLoaded()).toBe(true)
})

test('the last closed sheet leaving cancels its keyboard preload', () => {
  const { Sheet, loads } = lateSheet()
  const first = mount()
  const second = mount()
  const button = document.createElement('button')
  document.body.append(button)
  try {
    flushSync(() => {
      first.react.render(<Sheet open={false} />)
      second.react.render(<Sheet open={false} />)
    })
    first.react.unmount()
    second.react.unmount()
    button.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }),
    )
    expect(loads()).toBe(0)
  } finally {
    button.remove()
  }
})

test.each(['keyboard', 'touch'])(
  'a new row retries on %s after a failed press with a surviving sheet',
  async (input) => {
    let attempts = 0
    const piece = onDemand<object>(async () => {
      if (++attempts === 1) throw new Error('offline')
      return () => 'ready'
    })
    function Sheet() {
      useOnceOpen(piece, false)
      return null
    }
    const { root, react } = mount()
    const row = (page: number) => (
      <div>
        <button type="button" aria-label="Options" />
        <Sheet />
        <Sheet key={page} />
      </div>
    )
    const press = () =>
      root
        .querySelector('button')!
        .dispatchEvent(
          input === 'keyboard'
            ? new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })
            : new PointerEvent('pointerdown', {
                bubbles: true,
                pointerType: 'touch',
              }),
        )
    document.body.append(root)
    try {
      flushSync(() => react.render(row(1)))
      press()
      expect(attempts).toBe(1)
      await expect(piece.preload()).rejects.toThrow('offline')
      flushSync(() => react.render(row(2)))
      press()
      expect(attempts).toBe(2)
      await expect.poll(piece.isLoaded).toBe(true)
      press()
      expect(attempts).toBe(2)
    } finally {
      react.unmount()
      root.remove()
    }
  },
)
