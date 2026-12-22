import { GridRating } from './grid-rating'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'
import { ANA, FILM_PAGE, titleClient } from './story-titles'

// Her scale of Notas over a card, which Já vi and Dar notas open: the ten
// Notas and, for a title with none, Vi sem nota (#2841).

export default { title: 'Screens/GridRating', decorators: [framed] }

const [film] = FILMS
const you = FILM_PAGE.you && { ...FILM_PAGE.you, rating: undefined }

const scale = (watched: boolean) => (
  <GridRating
    profile={ANA}
    film={film}
    client={titleClient({ ...FILM_PAGE, you: you && { ...you, watched } })}
    close={() => undefined}
  />
)

export const Phone = { ...phone, render: () => scale(false) }

export const TV = { ...tv, render: () => scale(false) }

/** Seen already, with no Nota: the option is the chosen one. */
export const PhoneSeen = { ...phone, render: () => scale(true) }
