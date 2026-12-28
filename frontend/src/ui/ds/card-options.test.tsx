// @vitest-environment happy-dom
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, test, vi } from 'vite-plus/test'
import { CardOptions } from './card-options'

// No connection, or a deploy took the file away.
vi.mock('./card-new-list', () => {
  throw new Error('the form did not come')
})

test('a new Lista whose form fails to come says so to the page', async () => {
  const root = document.createElement('div')
  const errors: unknown[] = []
  const react = createRoot(root, {
    onUncaughtError: (error) => errors.push(error),
  })
  react.render(
    createElement(CardOptions, {
      film: { id: '1', title: 'Cais', year: 2024 },
      row: 'para-voce',
      href: '/filme/1',
      close: () => {},
      marks: {
        onSeen: async () => {},
        onRate: async () => {},
        onList: async () => {},
        onNewList: async () => {},
      },
    }),
  )
  await sleep(100)
  expect(errors).toEqual([])
  const button = [...root.querySelectorAll('button')].find(
    ({ textContent }) => textContent === 'Pôr numa nova Lista',
  )!
  document.body.append(root)
  button.click()
  await expect.poll(() => errors.length).toBe(1)
})
