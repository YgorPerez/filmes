// @vitest-environment happy-dom
import { createRoot } from 'react-dom/client'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, test, vi } from 'vite-plus/test'
import { Popover } from './popover'

const arrivals = vi.hoisted(() => ({ asked: 0 }))
vi.mock('./overlay-parts', () => {
  arrivals.asked++
  if (arrivals.asked === 1) throw new Error('the module did not come')
  return {
    LoadedPopover: ({ startOpen }: { startOpen: boolean }) =>
      startOpen ? 'the panel' : null,
  }
})

test('a popover whose module did not come opens at the next press', async () => {
  const failures: unknown[] = []
  const heard = (reason: unknown) => failures.push(reason)
  process.on('unhandledRejection', heard)
  const root = document.createElement('div')
  document.body.append(root)
  const react = createRoot(root)
  react.render(
    <Popover label="Ajuda" trigger="?" triggerClassName="">
      the panel
    </Popover>,
  )
  const press = async () => {
    await sleep(50)
    root.querySelector('button')!.click()
    await sleep(50)
  }
  await press()
  await expect.poll(() => failures.length).toBe(1)
  expect(document.body.textContent).not.toContain('the panel')
  await press()
  await expect.poll(() => document.body.textContent).toContain('the panel')
  react.unmount()
  root.remove()
  process.off('unhandledRejection', heard)
})
