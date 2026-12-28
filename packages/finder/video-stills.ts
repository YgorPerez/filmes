import { createContext } from 'react'
import { videoStill } from './other-videos.ts'

/** The address of a video's still, by its link (#4520): straight from YouTube,
 * and in the stories, which use no network, an image of their own. */
export const VideoStills = createContext(videoStill)
