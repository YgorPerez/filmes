import type { PublicFilmCard } from '@filmes/engine'
import type { LinkFilm, SessionLinkView } from '#/platform/session-link'
import { MODEL } from '../billboard.fixture'

// The Link da Sessão the guests' screen stories (#2723) open: Bruno's
// Sessão of tonight, with Iara chosen as the Presente, three films on its
// screen and no poster, so the stories ask no network.

export const LINK_SESSION = '2026-11-20-iara'
export const LINK_KEY = 'story'

const card = (
  id: string,
  title: string,
  year: number,
  duration: string,
  genres: string[],
): PublicFilmCard => ({
  id,
  title,
  originalTitle: null,
  year,
  duration,
  genres,
  poster: null,
  imdbRating: '8,6',
  votesText: '780 mil',
  synopsis: null,
  ageRating: null,
  details: { ...MODEL.films[1]!.details, id },
  kind: 'film',
  endYear: null,
  seasons: null,
})

const film = (
  position: number,
  filmCard: PublicFilmCard,
  extra: Partial<LinkFilm> = {},
): LinkFilm => ({
  position,
  id: filmCard.id,
  title: filmCard.title,
  new: false,
  card: filmCard,
  mine: null,
  ...extra,
})

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  initial: 'B',
  color: 1,
  owner: true,
  dono: true,
}
const IARA = {
  person: 'iara',
  name: 'Iara',
  initial: 'I',
  color: 2,
  owner: false,
}

export const LINK: SessionLinkView = {
  session: LINK_SESSION,
  version: 1,
  date: '2026-11-20',
  owner: 'Bruno',
  attendees: [BRUNO, IARA],
  selected: IARA,
  shelf: ['até 2h05', 'leve'],
  films: [
    film(
      1,
      card('tt0317248', 'Cidade de Deus', 2002, '2h10', ['Crime', 'Drama']),
    ),
    film(2, card('tt0140888', 'Central do Brasil', 1998, '1h53', ['Drama'])),
    film(3, card('tt14961016', 'Ainda Estou Aqui', 2024, '2h17', ['Drama']), {
      new: true,
      nomination: { by: ['Bruno'], yours: false },
    }),
  ],
  left: { no: [], seen: [] },
  questions: 2,
}
