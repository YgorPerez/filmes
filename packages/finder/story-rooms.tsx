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
