// Each story opens in a real Chrome (`vitest.stories.config.ts`): a site
// story (`src/ui/`) on mobile and on desktop, a finder story
// (`packages/finder/`, #2722) on the phone or the TV its tag names. It breaks if it throws, if its `play` fails or if it
// writes an error or warning to the console, or if it says a Nota out of 10 (`ten-scale.ts`); a story with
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
  inject,
  it,
  vi,
  type MockInstance,
} from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { axeBothThemes } from './axe'
import { smallTapTargets } from './tap-targets'
import { notasOutOfTen } from './ten-scale'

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

type Module = Parameters<typeof composeStories>[0]

/** Which stories this browser runs: the instance's `room`. */
const room = (inject as (key: string) => unknown)('room') as
  | 'site'
  | 'phone'
  | 'tv'

const SITE = import.meta.glob<Module>('../../ui/**/*.stories.tsx')
const FINDER = import.meta.glob<Module>(
  '../../../../packages/finder/**/*.stories.tsx',
)

const MODULES = Object.fromEntries(
  await Promise.all(
    Object.entries(room === 'site' ? SITE : FINDER).map(
      async ([file, load]) => [file, await load()] as const,
    ),
  ),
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

/** A file's stories for this browser's room. */
const roomStories = (mod: Module) =>
  (
    Object.entries(composeStories(mod)) as Array<
      [
        string,
        {
          run: () => Promise<void>
          tags: string[]
          parameters: { axe?: boolean; tapTargets?: boolean }
        },
      ]
    >
  ).filter(([, story]) => room === 'site' || story.tags.includes(room))

// A page on one client only (#2723) has no story in the other room.
const FILES = Object.entries(MODULES)
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([file, mod]) => [file.replace(/^(\.\.\/)+/, ''), mod] as const)
  .filter(([, mod]) => roomStories(mod).length > 0)

describe.each(FILES)('%s', (_file, mod) => {
  const stories = roomStories(mod)
  it.each(stories)('%s', async (_name, story) => {
    await story.run()
    expect(notasOutOfTen()).toEqual([])
    expect(story.parameters.tapTargets ? smallTapTargets() : []).toEqual([])
    const violations = story.parameters.axe ? await axeBothThemes() : []
    expect(violations).toEqual([])
    expect([...errors.mock.calls, ...warnings.mock.calls].map(asText)).toEqual(
      [],
    )
  })
})
