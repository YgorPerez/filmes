// What the launches of `e2e/` take from its `support.ts` and from Playwright,
// for a phone: the tests themselves never run here, and a check that fails is
// a note, not the end of a launch.

import { setTimeout as sleep } from 'node:timers/promises'
import type { Locator, Page } from './browser'

const nothing = () => {}
export const test = Object.assign(nothing, {
  describe: nothing,
  beforeAll: nothing,
  beforeEach: nothing,
  use: nothing,
  skip: nothing,
  setTimeout: nothing,
}) as any
export const troubles: string[] = []

const attribute = async (one: Locator, name: string, wanted?: string) => {
  const value = await one.getAttribute(name)
  return wanted === undefined ? value !== null : value === wanted
}
const checks = (one: any, not: boolean) => ({
  async toHaveAttribute(name: string, wanted?: string) {
    const end = Date.now() + 2000
    while ((await attribute(one, name, wanted)) === not) {
      if (not || Date.now() > end) {
        troubles.push(`${name} is ${not ? '' : 'not '}there`)
        return
      }
      await sleep(50)
    }
  },
  toBeFocused: nothing,
  toBeGreaterThan(least: number) {
    if (!(one > least)) troubles.push(`${one} is not over ${least}`)
  },
  toEqual(wanted: unknown) {
    const same =
      wanted === Number
        ? typeof one === 'number'
        : JSON.stringify(one) === JSON.stringify(wanted)
    if (!same) troubles.push(`got ${JSON.stringify(one)}`)
  },
})
const expecting = (one: any) => ({
  ...checks(one, false),
  not: checks(one, true),
})
export const expect = Object.assign(expecting, {
  soft: expecting,
  any: (kind: unknown) => kind,
  poll: nothing,
}) as any

export async function reactHydrated(target: Locator, limit = 40_000) {
  const end = Date.now() + limit
  const alive = () =>
    target.evaluate(
      (node) =>
        !node.closest('form[inert]') &&
        Object.keys(node).some((key) => key.startsWith('__reactProps$')),
    )
  while (!(await alive().catch(() => false))) {
    if (Date.now() > end) throw new Error('never hydrated')
    await sleep(50)
  }
}
export const tab = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name, exact: true })

const absent = (): never => {
  throw new Error('not on a phone')
}
export const engineRun = absent as any
export const loginAs = absent as any
export const loginAsBruno = absent as any
export const openFaces = absent as any
export const ownCasa = absent as any
export const ownOwner = absent as any
export const ownPerson = absent as any
export const pastTutorial = absent as any
export const roomForOpenSessions = absent as any
export const sessionLinkOn = absent as any
export const writePack = absent as any
export const recommendSession = absent as any
export const setHouseholdLogin = absent as any
export const chromium = {} as any
