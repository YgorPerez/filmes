import type { Preview } from '@storybook/react-vite'
import { createElement } from 'react'
import { ReasonImages } from '@filmes/finder/reason-images'
import { VideoStills } from '@filmes/finder/video-stills'
import { storyImage, storyStill } from '../../packages/finder/story-images'
// The tokens and the base, as in the app, and the self-hosted fonts the app
// serves at `/fonts/fonts.css` (`src/platform/fonts.ts`).
import '../src/styles.css'
import './fonts.css'
import { comboboxParts } from '../src/ui/ds/combobox-loader'
import { segmentedTrack } from '../src/ui/ds/segmented-track'
import { preloadSheet } from '../src/ui/ds/sheet'

const preview: Preview = {
  // The images of the reasons' cards, which the server finds in the app, and
  // the videos' stills, which are YouTube's.
  decorators: [
    (Story) =>
      createElement(
        ReasonImages,
        { value: storyImage },
        createElement(VideoStills, { value: storyStill }, createElement(Story)),
      ),
  ],
  // The modules a page loads on demand (#2747), in before each story
  // draws: the story shows the piece itself, never the wait for it.
  loaders: [preloadSheet, segmentedTrack.preload, comboboxParts.preload],
  // Each story opens as a fresh page: what the app keeps in this browser
  // (every key starts with "filmes", as the Nova Sessão draft
  // `filmes-pedido:`) must not carry from the story before. Storybook's own
  // keys stay, and a story that needs some state sets it in its own
  // `beforeEach`, which runs after this one.
  beforeEach() {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('filmes')) localStorage.removeItem(key)
  },
  parameters: {
    viewport: {
      options: {
        mobile: {
          name: 'Mobile 412×915',
          styles: { width: '412px', height: '915px' },
          type: 'mobile',
        },
        // The finder's screens (#2722): the Android phone, and the TV at
        // the 960×540 dp a 1080p set lays out in.
        phone: {
          name: 'Phone 412×915',
          styles: { width: '412px', height: '915px' },
          type: 'mobile',
        },
        tv: {
          name: 'TV 960×540',
          styles: { width: '960px', height: '540px' },
          type: 'desktop',
        },
      },
    },
  },
  // The app is mobile first (DESIGN.md).
  initialGlobals: { viewport: { value: 'mobile' } },
}

export default preview
