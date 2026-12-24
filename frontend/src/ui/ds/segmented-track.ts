import { onDemand } from './on-demand'

/** The segmented control's track, loaded with the first control a page
 * draws (`segmented.tsx`, #2747); `preload` brings it in sooner. */
export const segmentedTrack = onDemand(
  async () => (await import('./segmented-group')).SegmentedGroup,
)
