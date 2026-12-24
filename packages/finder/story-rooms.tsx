// The finder stories' decorator and rooms (#2722), apart from `StoryFrame`,
// so each file exports components or the rest, not both.
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { StoryFrame } from './story-frame'
import { FontScale } from './story-react-native'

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

/** The same bars over a page that reaches under them (#3313). */
export const framedOnStage = (Story: () => ReactNode) => (
  <StoryFrame insets={{ top: 40, right: 0, bottom: 24, left: 0 }} stage>
    <Story />
  </StoryFrame>
)

/** The same frame on the narrowest phone, 320 wide, with the system's font at its largest (#3180). */
export const framedNarrowLargeText = (Story: () => ReactNode) => (
  <FontScale value={2}>
    <View style={{ width: 320 }}>{framed(Story)}</View>
  </FontScale>
)

/** The same frame with the system's font at its largest. */
export const framedLargeText = (Story: () => ReactNode) => (
  <FontScale value={2}>{framed(Story)}</FontScale>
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
