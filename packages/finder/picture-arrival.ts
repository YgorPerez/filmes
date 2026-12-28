import { createContext, use, useState } from 'react'

/** How long a picture that lands on a page takes to appear, asked as it is
 * first drawn: the TV's pages dissolve words first and pictures after
 * (#3958). Everywhere else pictures are there at once (#3416). */
export const PictureArrival = createContext<() => number>(() => 0)

/** A picture not in memory yet ends after the words. */
const PICTURE_MS = 400

/** Of one page, until it has arrived: `over`, it comes over another one. */
export function pictureArrival(over: boolean) {
  let arriving = over
  return {
    duration: () => (arriving ? PICTURE_MS : 0),
    done: () => {
      arriving = false
    },
  }
}

export function usePictureArrival() {
  const arrival = use(PictureArrival)
  const [duration] = useState(arrival)
  return duration
}
