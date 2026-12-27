import type {
  Billboard,
  BillboardReasons,
  FilmDetails,
  PanelSlider,
} from '@filmes/engine'

// The Painel's sliders as `config/panel.toml` gives them (#481), for the tests and the stories: the popularity one,
// and a second to show more than one.

const POPULARITY: PanelSlider = {
  name: 'popularity',
  label: 'Conhecido ↔ Desconhecido',
  defaultStep: 3,
  steps: [
    { step: 1, label: 'bem conhecido', value: 2 },
    { step: 2, label: 'conhecido', value: 1 },
    { step: 3, label: 'tanto faz', value: 0 },
    { step: 4, label: 'desconhecido', value: -1 },
    { step: 5, label: 'bem desconhecido', value: -2 },
  ],
}

/** A slider the engine may add later (#486): the UI shows it unchanged. */
const ERA = {
  name: 'era',
  label: 'Novo ↔ Clássico',
  defaultStep: 3,
  steps: [
    { step: 1, label: 'bem novo', value: 0.2 },
    { step: 2, label: 'novo', value: 0.1 },
    { step: 3, label: 'tanto faz', value: 0 },
    { step: 4, label: 'clássico', value: 0.1 },
    { step: 5, label: 'bem clássico', value: 0.2 },
  ],
} as unknown as PanelSlider

/** A third slider (#488, the Descoberta), whose default step's label is
 * not "tanto faz". */
const DISCOVERY = {
  name: 'discovery',
  label: 'Conhecido do gosto ↔ Descoberta',
  defaultStep: 3,
  steps: [
    { step: 1, label: 'só o conhecido', value: 0 },
    { step: 2, label: '10% de apostas', value: 0.1 },
    { step: 3, label: '20% de apostas', value: 0.2 },
    { step: 4, label: '40% de apostas', value: 0.4 },
    { step: 5, label: '60% de apostas', value: 0.6 },
  ],
} as unknown as PanelSlider

const EMPTY_DETAILS: FilmDetails = {
  id: 'tt0000002',
  runtime: null,
  countries: [],
  originalLanguages: [],
  studios: [],
  distributors: [],
  crew: {
    director: [],
    writer: [],
    originalAuthor: [],
    cinematography: [],
    editor: [],
    music: [],
    producer: [],
    casting: [],
    productionDesigner: [],
    costumeDesigner: [],
  },
  cast: [],
  ageRating: null,
  ageRatingSource: null,
  tags: [],
  backdrop: null,
  attributions: [],
}

// A Cartaz as `billboardModel` gives it, for the component tests: Bruno (the Dono) and Iara, a redone version with
// one film that came in and one that left. The fixture's films and texts (`tests/fixture`).

const entity = (id: string, name: string) => ({ id, name })

/** As Horas Lentas' Ficha técnica (#572): ClassInd 12, Portuguese, and a
 * cast from TMDB, the second actor with no Catálogo match. */
const HOURS_DETAILS: FilmDetails = {
  ...EMPTY_DETAILS,
  id: 'tt9000104',
  runtime: '1h44',
  countries: [entity('Q155', 'Brasil')],
  originalLanguages: [entity('Q5146', 'português')],
  crew: {
    ...EMPTY_DETAILS.crew,
    director: [entity('Q9000001', 'Helena Prado')],
  },
  cast: [
    { id: 'Q9000011', name: 'Marta Lume', photo: null, character: 'Ilda' },
    { id: null, name: 'Caio Pena', photo: null, character: 'o relojoeiro' },
    { id: 'Q9000013', name: 'Lia Torres', photo: null, character: null },
    { id: 'Q9000014', name: 'Nuno Brás', photo: null, character: null },
  ],
  ageRating: '12',
  ageRatingSource: 'Wikidata',
  tags: [{ tag: 'clocks', label: 'relógios' }],
}

type Reason = BillboardReasons['reasons'][number]

const reason = (
  weight: number,
  text: string,
  rest: Partial<Reason> = {},
): Reason => ({
  text,
  against: false,
  weight,
  source: 'Wikidata',
  details: [],
  ...rest,
})

const BY_HELENA = reason(
  0.9,
  'Você deu nota a 6 filmes de Helena Prado: média 8,9, 1,4 acima da sua média.',
  {
    source: null,
    details: [
      {
        text: 'Você deu 10 a Cais (2010), também de Helena Prado.',
        source: 'Letterboxd de Bruno',
      },
      {
        text: 'Dirigido por Helena Prado, como 2 filmes a que você deu nota alta.',
        source: 'Wikidata',
      },
    ],
  },
)
const NEIGHBOURS = reason(
  0.8,
  'Você deu 9 a Pequenos Milagres (2014); das 500 pessoas que deram 8 ou mais a ele, 62% fizeram o mesmo com este.',
  { source: 'MovieLens' },
)
const WITH_MARTA = reason(
  0.6,
  'Você deu nota a 4 filmes com Marta Lume: média 8,3, 0,8 acima da sua média.',
)
const OF_MYSTERY = reason(
  0.3,
  'Você deu nota a 31 filmes do gênero Mistério: média 7,9, 0,4 acima da sua média.',
)
const OF_DRAMA = reason(
  0.2,
  'Você deu nota a 58 filmes do gênero Drama: média 6,6, 0,9 abaixo da sua média.',
  { against: true },
)
/** More than three for it and one against, and another's under her name. */
const MANY: readonly BillboardReasons[] = [
  {
    person: 'bruno',
    reasons: [BY_HELENA, NEIGHBOURS, WITH_MARTA, OF_MYSTERY, OF_DRAMA],
  },
  {
    person: 'iara',
    reasons: [
      reason(
        0.5,
        'Deu nota a 3 filmes de Helena Prado: média 9,0, 1,5 acima da própria média.',
      ),
    ],
  },
]

export const MODEL: Billboard = {
  session: '2026-11-20-iara',
  version: 2,
  title: 'Recomendação de 2026-11-20',
  open: true,
  attendees: [
    {
      slug: 'bruno',
      name: 'Bruno',
      label: 'Você',
      initial: 'B',
      color: 1,
      owner: true,
    },
    {
      slug: 'iara',
      name: 'Iara',
      label: 'Iara',
      initial: 'I',
      color: 2,
      owner: false,
    },
  ],
  request: {
    speech: 'algo leve pra hoje',
    additions: [],
    who: 'Vocês dois',
    parts: ['até 2h05', 'nota 7+ no IMDb', 'leve'],
    floor: 'nota 7+ no IMDb',
    unseen: false,
  },
  moods: ['leve'],
  moodChoices: ['leve', 'pra rir', 'tenso'],
  panel: {},
  panelSliders: [POPULARITY, ERA, DISCOVERY],
  dropped: [
    {
      position: 2,
      id: 'tt9001106',
      title: 'Sessão Maldita',
      cause: 'seen',
      people: ['iara'],
      reason: 'Iara já viu',
    },
  ],
  films: [
    {
      position: 1,
      id: 'tt9000104',
      title: 'As Horas Lentas',
      originalTitle: null,
      new: false,
      bet: false,
      poster: 'https://image.tmdb.org/t/p/w500/hOrAsLeNtAs9104.jpg',
      imdbUrl: 'https://www.imdb.com/title/tt9000104/',
      trailer: 'https://www.youtube.com/watch?v=hOrAsPtBr01',
      imdbRating: 7.4,
      imdbRatingText: '7,4',
      votesText: '28 mil',
      chips: ['2021', '1h44', 'Drama', 'Mistério'],
      synopsis:
        'Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite.',
      reasons: MANY,
      lines: [
        {
          people: ['bruno', 'iara'],
          strength: 'moderate',
          text: 'dirigido por Helena Prado, como 2 filmes a que deram nota alta',
          source: 'Wikidata',
          against: false,
        },
      ],
      withoutFact: [],
      seen: [],
      coverage: 'motivo para os 2',
      predictedRatings: [
        { person: 'bruno', value: 8.31, text: '8,3', raters: 12 },
      ],
      details: HOURS_DETAILS,
    },
    {
      position: 2,
      id: 'tt9000105',
      title: 'Sal & Ferrugem',
      originalTitle: 'Sal e Ferrugem',
      new: true,
      bet: true,
      poster: null,
      imdbUrl: 'https://www.imdb.com/title/tt9000105/',
      imdbRating: null,
      imdbRatingText: null,
      votesText: '870',
      chips: [],
      synopsis: null,
      reasons: [
        {
          person: 'bruno',
          reasons: [reason(0.7, 'Você deu 10 a Maré Baixa.', { source: null })],
        },
      ],
      lines: [
        {
          people: ['bruno'],
          strength: 'strong',
          text: 'deu 10 de 10 a Maré Baixa',
          source: null,
          against: false,
        },
      ],
      withoutFact: ['iara'],
      seen: [],
      coverage: 'motivo para 1 dos 2',
      predictedRatings: [],
      details: { ...EMPTY_DETAILS, id: 'tt9000105' },
    },
  ],
  sections: [
    {
      kind: 'entity',
      title: 'Porque você e Iara gostam de Helena Prado',
      again: false,
      films: ['tt9000104'],
    },
    { kind: 'bet', title: 'Aposta', again: false, films: ['tt9000105'] },
  ],
}

// A long night (#2957): fifteen films in seven sections and 34 taken out by two Restrições, as a real Sessão comes.

const TITLES = [
  'As Horas Lentas',
  'Sal & Ferrugem',
  'O Farol de Areia',
  'Milagres de Domingo',
  'Aquele Querido Mês de Agosto em que Ninguém Voltou para Casa',
  'Cais',
  'Jardim Suspenso',
  'A Última Sessão de Verão',
  'Vento Norte',
  'Noite de Estreia',
  'O Relojoeiro',
  'Maré Baixa',
  'Deserto Branco',
  'Fronteira',
  'Curta da Madrugada',
] as const

const REASONS = [
  'dirigido por Helena Prado, como 2 filmes a que deram nota alta',
  'deu 9 de 10 a Pequenos Milagres (2014); das 500 pessoas que deram 8 ou mais a ele, 62% fizeram o mesmo com este',
  'com Marta Lume, de Maré Baixa',
] as const

/** What a film of the long night has: more than three, one, only against,
 * three and none. */
const NIGHT_REASONS: readonly (readonly BillboardReasons[])[] = [
  MANY,
  [{ person: 'bruno', reasons: [NEIGHBOURS] }],
  [{ person: 'bruno', reasons: [OF_DRAMA] }],
  [{ person: 'bruno', reasons: [BY_HELENA, WITH_MARTA, OF_MYSTERY] }],
  [],
]

const longFilm = (title: string, i: number): Billboard['films'][number] => {
  const both = i % 3 === 0
  const reasons = NIGHT_REASONS[i % NIGHT_REASONS.length]!
  const none = reasons.length === 0
  return {
    ...MODEL.films[0]!,
    position: i + 1,
    id: `tt91${String(i).padStart(5, '0')}`,
    title,
    poster: null,
    new: i === 3,
    bet: i === 14,
    chips: [`${1990 + i * 2}`, '1h44', 'Drama', 'Mistério'],
    reasons,
    lines: none
      ? []
      : [
          {
            people: both ? ['bruno', 'iara'] : ['bruno'],
            strength: (['moderate', 'strong', 'weak'] as const)[i % 3]!,
            text: REASONS[i % 3]!,
            source: i % 3 === 1 ? 'MovieLens' : 'Wikidata',
            against: false,
          },
        ],
    withoutFact: none ? ['bruno', 'iara'] : both ? [] : ['iara'],
    predictedRatings:
      i % 4 === 2
        ? []
        : [
            {
              person: 'bruno',
              value: 8.6 - i / 10,
              text: '8,6',
              raters: 12,
              confidence: 0.84,
            },
          ],
  }
}

const LONG_FILMS = TITLES.map(longFilm)

const removedBy = (from: number, count: number, tag: string) =>
  Array.from({ length: count }, (_, i) => ({
    id: `tt92${String(from + i).padStart(5, '0')}`,
    title: `${TITLES[(from + i) % TITLES.length]} ${from + i + 2}`,
    tag,
  }))

export const LONG_MODEL: Billboard = {
  ...MODEL,
  dropped: [],
  films: LONG_FILMS,
  removed: [
    {
      constraint: 'no_sad',
      text: '22 tirados por nada triste',
      films: removedBy(0, 22, 'deprimente'),
    },
    {
      constraint: 'no_slow',
      text: '12 tirados por nada lento',
      films: removedBy(22, 12, 'contemplativo'),
    },
  ],
  sections: (
    [
      ['entity', 'Porque você e Iara gostam de Helena Prado', 0, 3],
      ['entity', 'Porque você gosta de Marta Lume', 3, 5],
      ['taste', 'Suspense psicológico', 5, 8],
      ['film', 'Parecidos com Pequenos Milagres', 8, 10],
      ['entity', 'Dirigido por Ana Ruiz', 10, 12],
      ['other', 'Outras escolhas', 12, 14],
      ['bet', 'Aposta', 14, 15],
    ] as const
  ).map(([kind, title, from, to]) => ({
    kind,
    title,
    again: false,
    films: LONG_FILMS.slice(from, to).map((film) => film.id),
  })),
}
