// Each story opens in a real Chrome (`vitest.stories.config.ts`), on mobile
// and on desktop, and breaks if it throws, if its `play` fails or if it
// writes an error or warning to the console; a story with
// `parameters: { axe: true }` also breaks on an axe violation in either
// theme (`axe.ts`), and one with `parameters: { tapTargets: true }` on a
// control under 44×44 (`tap-targets.ts`). Runs with `pnpm test:stories`,
// outside `pnpm test`: the browser is heavy.
import { composeStories } from '@storybook/react-vite'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { axeBothThemes } from './axe'
import { smallTapTargets } from './tap-targets'

// A key pressed on a field as a person presses it, for a story's play (#1450). In this test it is Chrome's own
// keyboard, whose trusted events let the browser run its microtask
// checkpoint between two listeners, where a re-render out of turn put the Painel's range back on its old step;
// Testing Library's keyboard does not move a range at all. In Storybook's own page, the range's step and the event
// the key gives.

type Press = (keys: string) => Promise<void>

const SLOT = '__filmesPressKey'

const slot = globalThis as typeof globalThis & { [SLOT]?: Press }

/** The real keyboard, set by the stories test. */
function setRealKeyboard(press: Press) {
  slot[SLOT] = press
}

const MODULES = import.meta.glob<Parameters<typeof composeStories>[0]>(
  '../../ui/ds/**/*.stories.tsx',
  { eager: true },
)

/** A console call as text, with each error's message. */
const asText = (call: unknown[]) =>
  call
    .map((value) =>
      value instanceof Error
        ? `${value.name}: ${value.message}`
        : String(value),
    )
    .join(' ')

// A play's key is Chrome's own keyboard (#1450): its events are the
// trusted ones a person's are.
setRealKeyboard((keys) => userEvent.keyboard(keys))

let errors: MockInstance<typeof console.error>
let warnings: MockInstance<typeof console.warn>
beforeEach(() => {
  errors = vi.spyOn(console, 'error')
  warnings = vi.spyOn(console, 'warn')
})
afterEach(() => vi.restoreAllMocks())

it('finds the stories', () => {
  expect(Object.keys(MODULES).length).toBeGreaterThan(0)
})

const FILES = Object.entries(MODULES)
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([file, mod]) => [file.replace(/^(\.\.\/)+/, ''), mod] as const)

describe.each(FILES)('%s', (_file, mod) => {
  const stories = Object.entries(composeStories(mod)) as Array<
    [
      string,
      {
        run: () => Promise<void>
        parameters: { axe?: boolean; tapTargets?: boolean }
      },
    ]
  >
  it.each(stories)('%s', async (_name, story) => {
    await story.run()
    expect(story.parameters.tapTargets ? smallTapTargets() : []).toEqual([])
    const violations = story.parameters.axe ? await axeBothThemes() : []
    expect(violations).toEqual([])
    expect([...errors.mock.calls, ...warnings.mock.calls].map(asText)).toEqual(
      [],
    )
  })
})
