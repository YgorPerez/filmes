// The title pages and Início the screen stories read (#2723): a film and a
// series with their page as the server builds it (title-page.ts), the
// seasons of the series, Início's shelves, and clients that answer from
// memory, with no server.
import type { ShowState } from './show-state'
import backdrop from '../../frontend/src/ui/fixture-posters/tt9000101-backdrop.svg?url'
import face from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import type { Episode, Profile, Season, ShelfData } from './client'
import type { OutsideReviewView } from './outside-reviews'
import { personalClient } from './personal'
import { brazilLine } from './release-dates'
import type { Film } from './screens'
import { MANY_CREW } from './story-crew'
import { FILMS } from './story-films'
import { MANY_TITLES } from './story-other-titles'
import { MANY_VIDEOS } from './story-other-videos'
import { MANY_RELEASES } from './story-releases'
import { SAGAS_OF_FAROL } from './story-sagas'
import { STUDIO_LOGOS } from './story-studios'
import type { TitleActionDone, TitlePage, TitleWriteupView } from './title-page'
import { REASONS, type ReasonLine } from './title-reasons'
import type { NewsHeadline } from './news-headlines.ts'
import type { WriteupsReader } from './title-writeups'

const [farol, milagres, cais, vila] = FILMS as [Film, Film, Film, Film]

export const ANA: Profile = {
  person: 'ana',
  name: 'Ana',
  avatar: { initial: 'A', color: 3 },
  playbackProfile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 0,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'small',
    subtitleStyle: 'yellow',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
}

/** The film of the page: its card with what the page adds. */
export const FILM: Film = {
  ...farol,
  originalTitle: 'The Sand Lighthouse',
  secondTitle: 'Suna no Tōdai',
  backdrop,
  genres: ['Drama', 'Mistério'],
  synopsis:
    'Numa ilha do litoral sul, a filha do faroleiro volta para fechar a casa do pai e encontra, no diário dele, as noites em que a luz ficou apagada de propósito.',
}

/** The series of the page, on its next episode. */
export const SHOW: Film = {
  ...vila,
  title: 'Vila Serena',
  seasons: 2,
  genres: ['Comédia', 'Drama'],
  synopsis:
    'Uma pousada que ninguém visita, numa serra que todo mundo esqueceu, e a família que insiste em mantê-la aberta, uma temporada de chuva por vez.',
}

const related = [
  {
    id: 'tt9000601',
    title: 'Milagres de Domingo',
    year: 2019,
    poster: milagres.poster ?? undefined,
  },
  { id: 'tt9000301', title: 'Cais', year: 2008, seen: 8 },
  { id: 'tt9000901', title: 'Maré Baixa', year: 2015 },
] as const

/** The Parecidos of either page. */
export const SIMILAR = [
  { ...related[0], seen: 8, imdbRating: 7.4 },
  ...related.slice(1),
  { id: 'tt9000403', title: 'A Volta do Mar', year: 2011, imdbRating: 6.9 },
]

/** Their rows by theme (#3842). */
const THEMES = [
  { tags: ['small town'], label: 'cidade pequena', titles: SIMILAR },
  { tags: ['family'], label: 'família', titles: [...SIMILAR].reverse() },
  {
    tags: ['small town', 'family', 'feel-good'],
    label: 'cidade pequena, família, aconchegante',
    titles: SIMILAR,
  },
]

/** Her reasons, as the server sends them: the three that count most, and
 * one against. */
export const REASONS_FOR: readonly ReasonLine[] = [
  {
    text: 'Você deu nota a 6 filmes com Marina Duarte: média 8,9, 1,4 acima da sua média.',
    details: [
      {
        text: 'Você deu 10 a Cais (2010), também com Marina Duarte.',
        source: 'Letterboxd',
      },
      {
        text: 'Com Marina Duarte no elenco, como 4 filmes a que você deu nota alta, entre eles Cais (2010) e Maré Baixa (2015).',
        source: 'Wikidata',
      },
    ],
    picture: { kind: 'person', person: 'Q9000011', titles: [] },
  },
  {
    text: 'Você deu 9 a Cais (2010); das 1.204 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este.',
    source: 'MovieLens',
    picture: {
      kind: 'titles',
      titles: [{ id: 'tt9000301', title: 'Cais (2010)' }],
    },
  },
  {
    text: 'Você disse "amo o Caio Braga"; com Caio Braga no elenco.',
    source: 'Meu gosto',
    picture: { kind: 'person', person: 'Q9000012', titles: [] },
  },
]

export const REASONS_AGAINST: readonly ReasonLine[] = [
  {
    text: 'Você deu nota a 2 filmes da série Faróis do Norte: média 3,0, 4,5 abaixo da sua média.',
    source: 'Wikidata',
    picture: {
      kind: 'titles',
      titles: [
        {
          id: 'tt9000602',
          title: 'Faróis do Norte 2 (2011)',
        },
        {
          id: 'tt9000603',
          title: 'Faróis do Norte (2009)',
        },
        {
          id: 'tt9000605',
          title: 'Faróis do Norte 3 (2013)',
        },
      ],
    },
  },
]

export const FILM_PAGE: TitlePage = {
  id: FILM.id,
  about: {
    ageRating: '14 anos',
    votes: '81 mil votos',
    imdbUrl: 'https://www.imdb.com/title/tt9000101/',
    fullCrew: true,
    brazil: brazilLine({ cinema: '2012-06-14', digital: '2012-09-20' })!,
    foreignReleases: true,
    otherTitles: true,
    otherVideos: true,
    ficha: [
      {
        label: 'Direção',
        value: 'Helena Prates',
        look: 'faces',
        credits: [{ id: 'Q9000001', name: 'Helena Prates', photo: face }],
      },
      {
        label: 'Roteiro',
        value: 'Helena Prates, Caio Vilela, Iara Souto, Dora Lins, Beto Maia',
        look: 'faces',
        credits: [
          { id: 'Q9000001', name: 'Helena Prates', photo: face },
          { name: 'Caio Vilela' },
          { name: 'Iara Souto' },
          { id: 'Q9000014', name: 'Dora Lins' },
          { name: 'Beto Maia' },
        ],
      },
      {
        label: 'País',
        value: 'Brasil',
        look: 'countries',
        links: [{ name: 'Brasil', code: 'BR' }],
      },
    ],
    cast: [
      { id: 'Q9000011', name: 'Marina Duarte', character: 'Lia' },
      { id: 'Q9000012', name: 'Otávio Reis', character: 'Seu Dito' },
      { name: 'Joana Lessa', character: 'Cida' },
    ],
    sagas: SAGAS_OF_FAROL,
    prizes: [
      { id: 'Q9000902', name: 'Kikito de melhor filme', kind: 'win' },
      { id: 'Q179808', name: 'Palma de Ouro', kind: 'nomination' },
    ],
    scores: [{ source: 'Rotten Tomatoes', score: 91 }],
  },
  watch: {
    link: null,
    checkedOn: '2026-11-20',
    flatrate: [{ id: 8, name: 'Netflix', logo: null }],
    free: [],
    ads: [],
    rent: [{ id: 2, name: 'Apple TV', logo: null }],
    buy: [],
  },
  friends: {
    film: FILM.id,
    friends: [
      {
        person: { handle: 'iara', name: 'Iara' },
        entry: {
          id: 'w1',
          target: FILM.id,
          watched: '2026-11-02',
          rating: 9,
          rewatched: false,
          writeup: 'O silêncio da ilha diz mais que qualquer diálogo.',
          spoiler: false,
        },
      },
    ],
    average: null,
  },
  you: {
    predicted: {
      value: 8.4,
      confidence: 0.72,
      caption: 'Nota prevista para você: 8,4, com 72% de confiança.',
    },
    whyTitle: 'Por que pode ser para você',
    why: [
      {
        text: 'deu 4,5 estrelas a Cais (2010), também escrito por Caio Braga',
      },
      {
        text: 'Drama de ritmo lento, como os que você termina',
      },
      {
        text: 'Longo para uma noite de semana',
        against: true,
      },
    ],
    reasons: [
      { title: REASONS.for.title, lines: REASONS_FOR },
      { title: REASONS.against.title, against: true, lines: REASONS_AGAINST },
    ],
    actions: [{ kind: 'want' }, { kind: 'veto' }],
  },
}

/** Her history on the series: the first season and the start of the
 * second. */
const WATCHED = [
  'ep-1-1',
  'ep-1-2',
  'ep-1-3',
  'ep-1-4',
  'ep-1-5',
  'ep-1-6',
  'ep-2-1',
  'ep-2-2',
  'ep-2-3',
]

export const SHOW_PROGRESS = {
  person: ANA.person,
  name: ANA.name,
  watched: WATCHED,
  next: 'T2:E4',
}

export const SHOW_PAGE: TitlePage = {
  id: SHOW.id,
  kind: 'show',
  viewerProgress: { watched: WATCHED, next: 'T2:E4' },
  about: {
    ageRating: '12 anos',
    votes: '12 mil votos',
    imdbUrl: 'https://www.imdb.com/title/tt9000701/',
    backdrop,
    cast: [
      {
        name: 'Rosa Amaral',
        character: 'Dona Celeste',
        photo: milagres.poster ?? undefined,
      },
      { name: 'Davi Montes', character: 'Juca' },
    ],
    scores: [{ source: 'Rotten Tomatoes', score: 88 }],
  },
  you: {
    rating: 8,
    whyTitle: 'Por que pode ser para você',
    why: [{ text: 'Você viu nove episódios em duas semanas' }],
    reasons: [
      {
        title: REASONS.for.seen,
        lines: [
          {
            text: 'Você deu nota a 2 séries com Rosa Amaral: média 8,5, 1,0 acima da sua média.',
          },
        ],
      },
    ],
    watched: true,
    actions: [{ kind: 'unwant' }, { kind: 'veto' }],
  },
}

const TITLES = [
  'A chegada',
  'Hóspede da chuva',
  'O forno a lenha',
  'Cartas na portaria',
  'Neblina',
  'Fim de estação',
]

const SYNOPSES = [
  'Juca chega à pousada com uma mala e nenhuma explicação.',
  'Uma tempestade prende na serra um casal que só queria passar a noite.',
  'Dona Celeste aposta o mês inteiro numa receita da avó.',
]

const episode = (season: number, number: number): Episode => ({
  episode: `ep-${season}-${number}`,
  season,
  number,
  code: `T${season}:E${number}`,
  title: TITLES[(number - 1 + season) % TITLES.length]!,
  synopsis: SYNOPSES[number % SYNOPSES.length],
  runtime: 28 + number,
  playable: true,
})

export const SEASONS: Season[] = [1, 2].map((number) => ({
  number,
  episodes: [1, 2, 3, 4, 5, 6].map((n) => episode(number, n)),
}))

/** Eight Temporadas, to pass over (#3967). */
export const MANY_SEASONS: Season[] = [1, 2, 3, 4, 5, 6, 7, 8].map(
  (number) => ({
    number,
    episodes: [1, 2, 3, 4, 5, 6].map((n) => episode(number, n)),
  }),
)

/** A series with one Temporada of 291 Episódios (#3471), as Dragon Ball Z's
 * (#3463): the same one as in `tests/fixture`. */
export const LONG_SHOW: Film = {
  id: 'tt9347101',
  kind: 'show',
  title: 'Mil Léguas de Serra',
  year: 1989,
  seasons: 1,
  genres: ['Aventura'],
  synopsis:
    'Uma caravana atravessa a serra uma légua por vez, e a serra não acaba.',
}

/** The synopsis of one of its Episódios: every third is longer than a card
 * shows, and no two are the same. */
export const longSynopsis = (number: number) =>
  number % 3
    ? `A caravana chega à légua ${number}.`
    : `Na légua ${number}, a caravana perde a ponte para a cheia, divide o que resta da farinha e descobre que o mapa comprado na feira desenha uma serra que ninguém ali atravessou.`

const leagues = (season: number, length: number): Season => ({
  number: season,
  episodes: Array.from({ length }, (_, at): Episode => {
    const number = at + 1
    return {
      episode: `tt93${50 - season}1` + String(number).padStart(3, '0'),
      season,
      number,
      code: `T${season}:E${number}`,
      title: 'Légua ' + number,
      synopsis: longSynopsis(number),
      runtime: 24,
      playable: true,
    }
  }),
})

export const LONG_SEASONS = [leagues(1, 291)]

/** More than three ranges, and a Temporada after it (#3475). */
export const LONGER_SEASONS = [leagues(1, 350), leagues(2, 3)]

/** The longest Temporada there is (#3967), over one of three Episódios. */
export const LONGEST_SEASONS = [leagues(1, 3), leagues(2, 1180)]

/** She is far into it. */
export const LONG_PROGRESS = {
  person: ANA.person,
  name: ANA.name,
  watched: LONG_SEASONS[0]!.episodes.slice(0, 249).map((row) => row.episode),
  next: 'T1:E250',
}

/** A film whose Ficha has the ten roles (#3813). */
export const WHOLE_CREW_PAGE: TitlePage = {
  ...FILM_PAGE,
  about: {
    ...FILM_PAGE.about,
    ficha: [
      {
        label: 'Direção',
        value: 'Helena Prates',
        look: 'faces',
        credits: [{ id: 'Q9000001', name: 'Helena Prates', photo: face }],
      },
      {
        label: 'Roteiro',
        value: 'Helena Prates, Caio Vilela',
        look: 'faces',
        credits: [
          { id: 'Q9000001', name: 'Helena Prates', photo: face },
          { id: 'Q9000013', name: 'Caio Vilela' },
        ],
      },
      { label: 'Autoria original', value: 'Célia Marinho' },
      { label: 'Fotografia', value: 'Davi Rocha' },
      { label: 'Montagem', value: 'Noemi Prado' },
      {
        label: 'Música',
        value: 'Fábio Nunes',
        look: 'faces',
        credits: [{ id: 'Q9000015', name: 'Fábio Nunes', photo: face }],
      },
      { label: 'Produção', value: 'Gil Porto, Marta Reis' },
      { label: 'Produção de elenco', value: 'Hugo Alencar' },
      { label: 'Direção de arte', value: 'Olga Serra' },
      { label: 'Figurino', value: 'Tito Vidal' },
      {
        label: 'Estúdios',
        value: 'Maré Filmes, Estúdio Azul',
        look: 'studios',
        links: [
          {
            name: 'Maré Filmes',
            logo: STUDIO_LOGOS.dark,
            facet: { kind: 'studio', id: 'Q1' },
          },
          { name: 'Estúdio Azul' },
        ],
      },
    ],
  },
}

export const LONGEST_PROGRESS = {
  person: ANA.person,
  name: ANA.name,
  watched: LONGEST_SEASONS.flatMap(({ episodes }) => episodes)
    .slice(0, 602)
    .map((row) => row.episode),
  next: 'T2:E600',
}

export const LONG_PAGE: TitlePage = {
  ...SHOW_PAGE,
  id: LONG_SHOW.id,
  viewerProgress: {
    watched: LONG_PROGRESS.watched,
    next: LONG_PROGRESS.next,
  },
  about: {
    ...SHOW_PAGE.about,
    ficha: [
      {
        label: 'Roteiro',
        value: 'Helena Prates, Caio Vilela, Iara Souto, Dora Lins, Beto Maia',
        names: [
          'Helena Prates',
          'Caio Vilela',
          'Iara Souto',
          'Dora Lins',
          'Beto Maia',
        ],
      },
    ],
  },
}

/** More titles for Início's rows, some without a poster. */
const more: Film[] = [
  {
    id: 'tt9000901',
    title: 'Maré Baixa',
    year: 2015,
    runtimeMinutes: 112,
    imdbRating: 7.1,
  },
  {
    id: 'tt9000902',
    title: 'Os Inquilinos',
    year: 2022,
    runtimeMinutes: 94,
    predicted: { value: 7.8, confidence: 0.6 },
  },
  {
    id: 'tt9000903',
    title: 'Bicicleta Azul',
    year: 2017,
    runtimeMinutes: 85,
    imdbRating: 6.8,
  },
  {
    id: 'tt9000904',
    title: 'Sertão em Chamas',
    year: 2010,
    runtimeMinutes: 128,
    imdbRating: 7.4,
  },
]

/** Início as the server answers it: her Prateleiras, with what she
 * started. */
export const SHELF: ShelfData = {
  title: 'Para você',
  films: [FILM, cais, ...more],
  home: {
    shelves: [
      {
        slug: 'para-voce',
        title: 'Para você',
        films: [FILM, more[1]!, cais, more[0]!],
      },
      {
        slug: 'leve',
        title: 'Para uma noite leve',
        films: [more[2]!, milagres, more[1]!],
      },
      {
        slug: 'da-sua-lista',
        title: 'Da sua lista',
        films: [more[3]!, cais, FILM],
      },
      { slug: 'series', title: 'Séries para você', films: [SHOW] },
    ],
  },
  unfinished: [
    {
      ...milagres,
      episode: undefined,
      position: 40 * 60000,
      lengthMs: 96 * 60000,
    },
    {
      ...SHOW,
      position: 12 * 60000,
      lengthMs: 31 * 60000,
      episode: SEASONS[1]!.episodes[3],
    },
  ],
}

const space = async () => 48_000_000_000

/** The downloads' client: room on this device, and a sheet nobody opens. */
export const downloads = {
  downloadSpace: space,
  prepareDownload: async () => ({
    options: { quality: 720, cellular: false },
    editing: false,
  }),
  saveDownloadOptions: async () => undefined,
}

/** The title page's client: `page` for any title it reads. */
export const titleClient = (page: TitlePage) => ({
  title: async () => page,
  similarTitles: async () => SIMILAR,
  fullCrew: async () => MANY_CREW,
  similarThemes: async () => THEMES,
  filmReleases: async () => MANY_RELEASES,
  otherTitles: async () => MANY_TITLES,
  otherVideos: async () => MANY_VIDEOS,
  outsideReviews: async () => OUTSIDE,
  titleNews: async () => NEWS,
  rateTitle: async () => ({ notice: '', page }),
  seenTitle: async () => ({ notice: '', page }),
  unseeTitle: async () => ({ notice: '', page }),
  titleAction: async () => ({ notice: '', page }),
  showState: async (
    _person: string,
    _film: string,
    state: ShowState | null,
  ): Promise<TitleActionDone> => ({
    notice: '',
    page: { ...page, you: page.you && { ...page.you, showState: state } },
  }),
  createList: async () => 'a1b2c3d4e5',
})

const outsideReview = (
  id: number,
  author: string,
  text: string,
  fields: Partial<OutsideReviewView> = {},
): OutsideReviewView => ({
  id,
  author,
  url: `https://trakt.tv/comments/${id}`,
  language: 'en',
  day: '2025-03-12',
  rating: null,
  spoiler: false,
  start: null,
  blocks: [{ kind: 'text', runs: [{ text }] }],
  ...fields,
})

/** Invented reviews from Trakt (#3833): a long one with a spoiler in it, one
 * that is all a spoiler, and one in Portuguese. */
export const OUTSIDE = [
  outsideReview(1, 'Sample Long', '', {
    rating: 8,
    start:
      'The lighthouse is the only thing on screen for ten minutes, and it is enough…',
    blocks: [
      {
        kind: 'text',
        runs: [
          { text: 'The ' },
          { text: 'lighthouse', strong: true },
          { text: ' is the only thing on screen for ten minutes, and it is ' },
          { text: 'enough', em: true },
          { text: '. The last act turns on one shot. ' },
          { text: 'The keeper was never there.', spoiler: 1 },
        ],
      },
      { kind: 'quote', runs: [{ text: '"Log it, and light it."' }] },
      {
        kind: 'text',
        runs: [
          { text: 'More on ' },
          { text: 'the island’s page', href: 'https://example.org/island' },
          { text: '.' },
        ],
      },
    ],
  }),
  outsideReview(2, 'sample_twist', 'Nobody lives on that island at all.', {
    spoiler: true,
  }),
  outsideReview(
    3,
    'sample_portuguese',
    'Um filme lento, e cada minuto vale a pena.',
    { language: 'pt', rating: 9 },
  ),
] as const

/** Read from the right, though it starts with the film's name. */
export const ARABIC = outsideReview(4, 'sample_arabic', '', {
  language: 'ar',
  blocks: [
    {
      kind: 'text',
      runs: [
        {
          text: 'Sand Lighthouse فيلم بطيء عن رجل يحرس الضوء، ولا أحد يأتي ليراه.',
        },
      ],
    },
    { kind: 'quote', runs: [{ text: 'الضوء لا ينام.' }] },
  ],
})
/** Notícias (#3850), invented: the Guardian's terms let nobody keep a real
 * headline for a day. */
const NEWS: readonly NewsHeadline[] = [
  {
    headline:
      '‘Nobody told us the lamp was real’: the cast of The Sand Lighthouse on nine weeks alone on an island',
    byline: 'Ada Vale and Ben Ode',
    date: '2012-11-20',
    url: 'https://www.theguardian.com/film/2012/invented-1',
    photo: backdrop,
  },
  {
    headline: 'The Sand Lighthouse review – a slow burn',
    byline: null,
    date: '2012-10-05',
    url: 'https://www.theguardian.com/film/2012/invented-2',
    photo: backdrop,
  },
  {
    headline: 'The Sand Lighthouse takes the top prize in Venice',
    byline: 'Ada Vale',
    date: '2012-09-08',
    url: 'https://www.theguardian.com/film/2012/invented-3',
    photo: null,
  },
  {
    headline: 'Rui Tavares: ‘I still dream of that staircase’',
    byline: 'Ben Ode',
    date: '2012-08-30',
    url: 'https://www.theguardian.com/film/2012/invented-4',
    photo: 'data:,',
  },
]

const writeup = (
  name: string,
  text: string,
  fields: Partial<TitleWriteupView> = {},
): TitleWriteupView => {
  const handle = name.toLowerCase()
  return {
    id: `f-${handle}`,
    target: `seen:${handle}.${FILM.id}`,
    person: { handle, name },
    watched: '2026-11-08',
    rating: 8,
    rewatched: false,
    text,
    spoiler: false,
    counts: { hearts: 0, comments: 0, hearted: false },
    ...fields,
  }
}

/** The Finder's Resenhas of a title (#3832): a short one, a Spoiler, a long
 * one, then the ones she asks for. */
export const WRITTEN = [
  writeup('Iara', 'A luz apaga na hora certa.', {
    rating: 9,
    rewatched: true,
    counts: { hearts: 3, comments: 1, hearted: true },
  }),
  writeup('Caio', 'O faroleiro nunca existiu.', {
    spoiler: true,
    watched: null,
    rating: null,
  }),
  writeup(
    'Dora',
    'Vi com o som alto e a sala escura, como pede. O começo demora, e é de propósito: a ilha só faz sentido depois que você também se cansa dela.\n\nA partir da tempestade o filme é outro. A câmera quase não se mexe, e o mar faz o resto. Saí querendo rever a primeira cena, que agora parece outra, e com vontade de discutir o final.',
  ),
  ...['Elis', 'Gil', 'Lia'].map((name) =>
    writeup(name, `O que ${name} achou da ilha.`),
  ),
] as const

/** Reads the rest of them; on the phone a tap goes to what it names. */
export const writtenReader = (go?: WriteupsReader['go']): WriteupsReader => ({
  account: {
    ...account,
    titleWriteups: async () => ({
      total: WRITTEN.length,
      canReact: true,
      items: WRITTEN,
      next: null,
    }),
  },
  origin: '',
  go,
})

/** Her account, on a device no account signed in on. */
export const account = personalClient(async () => ({}))

/** The page cache's events: none come. */
export const listen = () => () => undefined

/** The Notas to settle (`notas-pendentes`): none. */
export const noChoices = async () => ({ choices: [] })
