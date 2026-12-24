// Playwright's `test` on the app server of the test's file (`servers.ts`).
// Every e2e file takes `test` and `expect` from here, directly or through
// `support.ts`.

import { test as base, expect } from '@playwright/test'
import { serverFor } from './run'

/** Playwright's `test`, with `baseURL` on the app server of the test's file,
 * unless the config sets one. A test that fails says what the browser saw
 * go wrong (an uncaught error, a console error, a request that failed or
 * answered 5xx): a page on "Esta página não abriu" names no cause by itself, and
 * the CI keeps no trace. */
export const test = base.extend<{
  /** Whether a title's page asks for its sources before the tap (#3241).
   * It asks a second after it opens, whatever the test is doing: only the
   * tests about it let the request out, and the others see the resolver
   * requests of their own taps. */
  earlySources: boolean
  heldEarlySources: void
  browserTroubles: void
}>({
  earlySources: [false, { option: true }],
  heldEarlySources: [
    async ({ context, earlySources }, provide) => {
      if (!earlySources)
        await context.addInitScript(() => {
          const request = window.fetch.bind(window)
          window.fetch = (input, init) => {
            if (
              typeof input === 'string' &&
              input.endsWith('/resolver') &&
              typeof init?.body === 'string'
            ) {
              const { list, step } = JSON.parse(init.body) as {
                list?: true
                step?: true
              }
              if (list && !step) return new Promise(() => {})
            }
            return request(input, init)
          }
        })
      await provide()
    },
    { auto: true },
  ],
  // On a clock of its own: a file's first test waits for its server to start.
  baseURL: [
    async ({ baseURL }, provide, info) => {
      await provide(baseURL ?? (await serverFor(info.file, info.parallelIndex)))
    },
    { scope: 'test', timeout: 120_000 },
  ],
  browserTroubles: [
    async ({ page }, provide, info) => {
      const troubles: string[] = []
      page.on('pageerror', (error) => troubles.push(`pageerror: ${error}`))
      page.on('console', (message) => {
        if (message.type() === 'error')
          troubles.push(`console: ${message.text()}`)
      })
      page.on('requestfailed', (request) =>
        troubles.push(
          `failed: ${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`,
        ),
      )
      page.on('response', (response) => {
        if (response.status() >= 500)
          troubles.push(`${response.status()}: ${response.url()}`)
      })
      await provide()
      if (info.status !== info.expectedStatus && troubles.length > 0)
        console.log(
          `browser troubles of "${info.title}" at ${page.url()}:\n${troubles.join('\n')}`,
        )
    },
    { auto: true },
  ],
})

export { expect }
