import { createContext } from 'react'

/** The address of the image of a reason's card (#4527), by the id of the
 * person or of the title. The server finds it on TMDB when the card asks, so
 * the page does not wait for it. The app gives the site's origin, and the
 * stories their own images. */
export const imageAddress =
  (origin = '') =>
  (id: string) =>
    `${origin}/imagem/${id}`

export const ReasonImages = createContext(imageAddress())
