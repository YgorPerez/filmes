// The Galeria the stories show (#556): fixture films, four with a poster.
import type { GalleryView } from '#/platform/gallery'
import farol from './fixture-posters/tt9000101.svg?url'
import milagres from './fixture-posters/tt9000601.svg?url'
import estreia from './fixture-posters/tt9000701.svg?url'
import ponte from './fixture-posters/tt9000801.svg?url'

const TITLES = [
  'Maré Baixa',
  'Cidade de Vidro',
  'As Horas Lentas',
  'Sal & Ferrugem',
  'Vento Norte',
  'Quermesse',
  'Cais 2',
  'Fronteira',
  'Escrever Cartas',
  'Um título bem comprido que não cabe em duas linhas da capa',
  'Casa Cheia',
  'Rio Abaixo',
]

export const GALLERY_OPTIONS: GalleryView['options'] = {
  tags: [
    { name: 'heist', label: 'assalto', films: 31 },
    { name: 'time loop', label: 'loop no tempo', films: 12 },
  ],
  genres: [
    { id: 'Drama', label: 'Drama', films: 52 },
    { id: 'Comedy', label: 'Comédia', films: 21 },
    { id: 'Horror', label: 'Terror', films: 9 },
  ],
  countries: [
    { id: 'Q155', label: 'Brasil', films: 40 },
    { id: 'Q142', label: 'França', films: 12 },
  ],
  languages: [
    { id: 'Q5146', label: 'português', films: 38 },
    { id: 'Q150', label: 'francês', films: 11 },
  ],
  moods: [
    'leve',
    'pra rir',
    'tenso',
    'romântico',
    'pra chorar',
    'pra pensar',
    'assustador',
    'ação',
    'sombrio',
    'conhecido',
    'desconhecido',
  ],
  services: [
    { id: 8, name: 'Netflix' },
    { id: 119, name: 'Prime Video' },
    { id: 337, name: 'Disney+' },
    { id: 1899, name: 'Max' },
    { id: 307, name: 'Globoplay' },
    { id: 11, name: 'Mubi' },
  ],
  serviceRow: [
    { id: 8, name: 'Netflix', logo: null },
    { id: 119, name: 'Prime Video', logo: null },
    { id: 337, name: 'Disney+', logo: null },
    { id: 1899, name: 'Max', logo: null },
    { id: 307, name: 'Globoplay', logo: null },
  ],
  curatedLists: [
    { id: 'Q1204187', label: 'Criterion Collection', films: 1400 },
    { id: 'Q42369', label: 'Competição de Cannes', films: 900 },
  ],
  awards: [
    { id: 'Q102427', label: 'Oscar de melhor filme', won: 96, nominated: 590 },
    { id: 'Q179808', label: 'Palma de Ouro', won: 75, nominated: 1200 },
  ],
  topRated: { size: 250, minVotes: 25000 },
}

export const GALLERY_PAGE: GalleryView = {
  films: [
    {
      id: 'tt9000601',
      title: 'Pequenos Milagres',
      year: 2019,
      rating: '7,9',
      poster: milagres,
      seen: null,
      watchlist: null,
    },
    {
      id: 'tt9000701',
      title: 'Noite de Estreia',
      year: 2022,
      rating: '7,1',
      poster: estreia,
      seen: 8,
      watchlist: null,
    },
    {
      id: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      rating: null,
      poster: farol,
      seen: 'seen',
      watchlist: null,
    },
    {
      id: 'tt9000801',
      title: 'A Ponte',
      year: 2016,
      rating: '8,2',
      poster: ponte,
      seen: null,
      watchlist: null,
    },
    ...TITLES.map((title, i) => ({
      id: `tt90009${String(i).padStart(2, '0')}`,
      title,
      year: 1990 + i * 3,
      rating: i % 3 === 0 ? null : `${7 + (i % 3) / 10}`.replace('.', ','),
      poster: null,
      seen: null,
      watchlist: null,
    })),
  ],
  total: 1234,
  more: true,
  options: GALLERY_OPTIONS,
}
