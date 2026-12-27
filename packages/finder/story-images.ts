// The images of the reasons' cards in the stories (#4527), the site's and the
// app's: the fixture's two posters by id, and none for any other.
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'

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
