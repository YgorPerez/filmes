// The images of the reasons' cards (#4527) and of the videos (#4520) in the
// stories, the site's and the app's.
import backdrop from '../../frontend/src/ui/fixture-posters/tt9000101-backdrop.svg?url'
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'

/** The fixture's two posters by id, and none for any other. */
const IMAGES: Readonly<Record<string, string>> = {
  // The two actors of her reasons.
  Q9000011: farol,
  Q9000012: milagres,
  tt9000301: milagres,
  tt9000602: farol,
  tt9000603: milagres,
  tt9000604: milagres,
  tt9000605: farol,
  tt9000606: farol,
}

export const storyImage = (id: string) => IMAGES[id] ?? 'data:,'

/** The video whose still does not load. */
const NO_STILL = 'https://www.youtube.com/watch?v=storyVideo2'

export const storyStill = (link: string) =>
  link === NO_STILL ? 'data:,' : backdrop
