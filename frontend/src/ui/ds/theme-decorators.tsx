import type { ReactNode } from 'react'
import { ThemeFrame } from './theme-frame'

// The Storybook decorators of the design system's frame (#986), apart from
// `ThemeFrame`, so each file exports components or the rest, not both.

/** The Storybook decorator that puts a story in the dark frame. */
export const dark = (Story: () => ReactNode) => (
  <ThemeFrame theme="dark">
    <Story />
  </ThemeFrame>
)

/** The same, in the light frame. */
export const light = (Story: () => ReactNode) => (
  <ThemeFrame theme="light">
    <Story />
  </ThemeFrame>
)
