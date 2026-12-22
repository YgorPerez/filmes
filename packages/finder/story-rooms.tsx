// The finder stories' decorator and rooms (#2722), apart from `StoryFrame`,
// so each file exports components or the rest, not both.
import type { ReactNode } from 'react'
import { StoryFrame } from './story-frame'

/** The Storybook decorator that puts a story in the frame. */
export const framed = (Story: () => ReactNode) => (
  <StoryFrame>
    <Story />
  </StoryFrame>
)

/** The same frame with the phone's light theme on. */
export const framedLight = (Story: () => ReactNode) => (
  <StoryFrame light>
    <Story />
  </StoryFrame>
)

/** The same frame under the phone's system bars (#2885): 40 at the top, 24
 * of gesture bar at the bottom. */
export const framedInBars = (Story: () => ReactNode) => (
  <StoryFrame insets={{ top: 40, right: 0, bottom: 24, left: 0 }}>
    <Story />
  </StoryFrame>
)

/** A phone story: the 412×915 viewport in Storybook, and the phone run of
 * `pnpm test:stories`. */
export const phone = {
  tags: ['phone'],
  globals: { viewport: { value: 'phone', isRotated: false } },
}

/** A TV story: the 960×540 viewport, as the TV lays out at 1080p. */
export const tv = {
  tags: ['tv'],
  globals: { viewport: { value: 'tv', isRotated: false } },
}
