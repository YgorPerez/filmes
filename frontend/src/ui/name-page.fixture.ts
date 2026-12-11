import type { NameFilm, NamePage } from '@filmes/engine'

// A name page (#474) as the engine gives it, for the stories and tests.

const film = (
  id: string,
  title: string,
  year: number,
  votes: number,
  extra: Partial<NameFilm> = {},
): NameFilm => ({
  id,
  title,
  originalTitle: null,
  year,
  imdbRating: 7.5,
  imdbRatingText: '7,5',
  votes,
  votesText: `${votes / 1000} mil`,
  billing: null,
  viewer: { rating: null, seen: false },
  ...extra,
})

export const NAME_PAGE_SAMPLE: NamePage = {
  id: 'Q9000001',
  name: 'Helena Prado',
  person: {
    photo: null,
    birthday: '1971-11-03',
    placeOfBirth: 'Ouro Preto, Minas Gerais, Brasil',
    biography: {
      text: 'Helena Prado é uma diretora e roteirista brasileira, conhecida pelos dramas de família filmados no interior.',
      language: 'pt',
    },
  },
  attributions: [],
  roles: [
    {
      role: 'director',
      films: [
        film('tt9000105', 'Sal e Ferrugem', 2023, 15000),
        film('tt9000104', 'As Horas Lentas', 2021, 28000, {
          originalTitle: 'The Slow Hours',
          imdbRating: 7.4,
          imdbRatingText: '7,4',
        }),
        film('tt9000103', 'Cidade de Vidro', 2018, 61000, {
          viewer: { rating: null, seen: true },
        }),
        film('tt9000101', 'O Farol de Areia', 2012, 45000, {
          viewer: { rating: 10, seen: true },
        }),
      ],
    },
    {
      role: 'writer',
      films: [
        film('tt9000105', 'Sal e Ferrugem', 2023, 15000),
        film('tt9000104', 'As Horas Lentas', 2021, 28000, {
          originalTitle: 'The Slow Hours',
          imdbRating: 7.4,
          imdbRatingText: '7,4',
        }),
      ],
    },
    {
      role: 'cast',
      films: [
        film('tt9001902', 'Voo Noturno', 2021, 8000, {
          billing: 2,
          imdbRating: null,
          imdbRatingText: null,
        }),
        film('tt9000101', 'O Farol de Areia', 2012, 45000, {
          billing: 3,
          viewer: { rating: 10, seen: true },
        }),
      ],
    },
  ],
  viewer: {
    person: 'bruno',
    // Direção and elenco change her films here (she rated O Farol de
    // Areia); roteiro does not, she rated none Helena wrote (#1598).
    links: [
      { role: 'director', factor: 1.5 },
      { role: 'writer', factor: 0.5 },
      { role: 'cast', factor: 0 },
    ],
    statements: [
      { text: 'adoro os filmes dela', date: '2026-11-02', source: 'conversa' },
    ],
  },
}

/** The same name for a guest of the Link da Sessão (#1633): nobody logged
 * in, so no mark on a film and no part of hers. */
export const NAME_PAGE_VISITOR: NamePage = {
  ...NAME_PAGE_SAMPLE,
  roles: NAME_PAGE_SAMPLE.roles.map((role) => ({
    ...role,
    films: role.films.map((f) => ({ ...f, viewer: null })),
  })),
  viewer: null,
}
