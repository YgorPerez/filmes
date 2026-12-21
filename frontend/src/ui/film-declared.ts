import {
  type FilmNotice,
  type FilmRefusal,
  type StatementSide,
  REWATCH_STATEMENT,
} from '#/content/person-action'
import { ratingText } from './ds/nota'
import type {
  ClassIndRating,
  NameRole,
  FilmPageViewer,
  FilmCrew,
  FilmDetails,
  FilmPage,
  ContentNotes,
  PredictionBreakdown,
  StatsShows,
  PublicYearInReview,
  StatsFilm,
} from '@filmes/engine'
import { createContext, useContext } from 'react'
import { listed, MONTH_NAMES, shortDate } from './dates'
import { ownSourceText } from './account-labels'
import { yearInReviewTitle } from './page-pending'

type ByKind = { readonly film: string; readonly show: string }

export const FILM_ACTIONS = {
  title: {
    film: 'O que fazer com este filme',
    show: 'O que fazer com esta série',
  } satisfies ByKind,
  /** The scale's name (#990). */
  yourRating: 'Sua nota',
  /** Her Nota now and its day, the scale's name over the cells that
   * change it (#923, #1087): the one line that says it. */
  ratingNow: (value: string, date: string) =>
    `Sua nota: ${ratingText(value)} · ${date}`,
  /** Under the scale (#970): a tap on a number gives the Nota. */
  rateHint: 'Um toque no número grava a nota.',
  want: 'Quero ver',
  unwant: 'Tirar da minha lista',
  logWatch: 'Registrar que vi',
  /** After a Nota (#1542): the sheet's name, and the field's under the
   * Nota. */
  why: 'Quer dizer por quê?',
  whyHint: 'É opcional: a nota já está salva.',
  skip: 'Agora não',
  /** The Declarado she wrote, under her Nota (#1542). */
  declared: (text: string) => `Você disse: “${text}”.`,
  counts: {
    'a-favor': 'Conta a favor.',
    misto: 'Misto: só a nota conta.',
    contra: 'Conta contra.',
  } satisfies Record<StatementSide, string>,
  edit: 'Editar',
  /** After a Nota from 1 to 3 (#1542). */
  vetoAsk: {
    film: 'Nunca mais quer ver este filme?',
    show: 'Nunca mais quer ver esta série?',
  } satisfies ByKind,
  veto: 'Nunca mais',
  vetoText: 'Por quê? (opcional)',
  /** Under the reason (#990): an empty one is still a Veto. */
  vetoHint: {
    film: 'Sem motivo, fica “nunca mais”. O filme sai das suas Sessões.',
    show: 'Sem motivo, fica “nunca mais”. A série sai das suas Sessões.',
  } satisfies ByKind,
  unveto: (text: string) => `Tirar o Veto “${text}”`,
  statement: {
    film: 'O que você acha deste filme?',
    show: 'O que você acha desta série?',
  } satisfies ByKind,
  statementHint:
    'fica no seu gosto; a favor ou contra pesa nas próximas Sessões',
  side: 'Isso conta',
  sides: {
    'a-favor': 'a favor',
    misto: 'misto',
    contra: 'contra',
  } satisfies Record<StatementSide, string>,
  state: 'Gravar no meu gosto',
  similar: {
    film: 'Nova Sessão parecida com este',
    show: 'Nova Sessão parecida com esta',
  } satisfies ByKind,
  trailer: 'Ver o trailer',
  imdb: 'Abrir no IMDb',
  letterboxd: 'Abrir no Letterboxd',
  elsewhere: 'Em outros sites',
  newTab: '(abre em outra aba)',
  notices: {
    nota: 'Nota salva.',
    vetado: 'Veto gravado: o filme não aparece mais nas suas Sessões.',
    'veto-removido': 'Veto tirado.',
    declarado: 'Gravado no seu gosto.',
    vez: 'Salvo no seu Histórico.',
    'na-lista': 'Na sua lista para ver.',
    'fora-da-lista': 'Fora da sua lista para ver.',
    igual: 'Isso já estava salvo.',
    'nao-vi': 'Não vi: o Já visto, a nota e o que você registrou saíram.',
    desfeito: 'Desfeito: voltou tudo como estava.',
  } satisfies Record<FilmNotice, string>,
  /** Não vi's "Desfazer" (#2029), for the 10 seconds before the removal goes to Trakt. */
  undo: 'Desfazer',
  /** A Já visto an import or a Sessão gave (#2029): where it came from, in her words ("seu Trakt", "Sessão de 20 nov"). */
  seenElsewhere: (sources: readonly string[]) =>
    `Você viu por ${listed(sources)}: isso não sai por aqui.`,
  /** What a show's page says in place of the film's. */
  showNotices: {
    vetado: 'Veto gravado: a série não aparece mais nas suas Sessões.',
  } satisfies Partial<Record<FilmNotice, string>>,
  refusals: {
    pedido: 'Faltou um campo, ou a nota não é de 1 a 10.',
    item: 'Esse Veto já não está no seu arquivo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
    'visto-fora':
      'Este filme veio de um import ou de uma Sessão: o Já visto não sai por aqui.',
    expirou:
      'Passaram os 10 segundos do Desfazer. Marque Vi de novo se quiser.',
  } satisfies Record<FilmRefusal, string>,
} as const

/** The Ficha técnica's words (#561). A pair is the label for one and for
 * more than one. */
export const FILM_DETAILS = {
  heading: 'Ficha técnica',
  runtime: 'Duração',
  countries: ['País', 'Países'],
  languages: ['Idioma original', 'Idiomas originais'],
  studios: ['Estúdio', 'Estúdios'],
  /** Wikidata's "distributed by" (P750), streaming services too (#1087). */
  distributors: ['Distribuição', 'Distribuição'],
  crew: {
    director: 'Direção',
    writer: 'Roteiro',
    cinematography: 'Fotografia',
    producer: 'Produção',
    music: 'Música',
  },
  cast: 'Elenco',
  tags: 'Tags',
  ageRating: 'Classificação',
} as const

/** What a screen reader says of the ClassInd badge. */
export const ageRatingLabel = (rating: ClassIndRating) =>
  rating === 'L' ? 'Livre' : `Classificação indicativa: ${rating} anos`

/** Another country's rating beside the facts (#1369): the age and the
 * country in words, "12 (Alemanha)", never ClassInd's coloured seal. */
export const foreignRating = (rating: ClassIndRating, country: string | null) =>
  `${rating === 'L' ? 'Livre' : rating} (${country ?? 'outro país'})`

/** What a screen reader says before it. */
export const foreignRatingPrefix = 'Classificação de outro país: '

const films = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`

export const FILM_LIST = {
  films,
  ranked: 'numerada',
  private: 'privada',
  /** The way back names where it goes, her Perfil (#1372). */
  back: (name: string | null) =>
    name === null ? 'Seu Perfil' : `Perfil de ${name}`,
  empty: 'Nenhum filme nesta Lista ainda.',
  emptyHint: 'Os filmes aparecem aqui quando entrarem na Lista.',
  position: (n: number) => `${n}º`,
  clone: 'Copiar para mim',
  cloneLead: 'A cópia é privada e fica nas suas Listas, para você mudar.',
  edit: 'Editar esta Lista',
  shelf: {
    title: 'Listas',
    empty: 'Nenhuma Lista pública ainda.',
    mine: 'Suas Listas',
  },
} as const

export const MY_LISTS_COPY = {
  title: 'Suas Listas',
  lead: 'Filmes em ordem ou não, com um comentário seu em cada um. Uma Lista pública aparece no seu Perfil; a privada só você vê.',
  empty: 'Você ainda não tem nenhuma Lista.',
  emptyHint: 'Crie uma acima com um título.',
  create: {
    title: 'Nova Lista',
    label: 'Título',
    submit: 'Criar Lista',
    lead: 'Ela começa privada. Deixe pública quando estiver pronta.',
  },
  done: {
    criada: 'Lista criada.',
    salva: 'Lista salva.',
    copiada: 'Lista copiada. A cópia é privada até você mudar.',
    excluida: 'Lista excluída.',
  },
  refusals: {
    titulo: 'A Lista precisa de um título.',
    longo: 'O título vai até 100 letras.',
    muitos: 'Uma Lista vai até 500 filmes.',
    filme: 'Um dos filmes não está no Catálogo.',
    falha: 'Não deu para fazer isso com esta Lista.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  },
  unavailable:
    'Não deu para abrir as Listas agora. Tente de novo daqui a pouco.',
} as const

export const LIST_EDITOR = {
  back: 'Suas Listas',
  title: 'Editar Lista',
  about: 'Sobre a Lista',
  fields: {
    title: 'Título',
    description: 'Descrição',
    descriptionHint: 'Opcional.',
    ranked: 'Numerada',
    rankedHint: 'Cada filme leva o número do lugar.',
    visibility: 'Quem vê',
    public: 'Pública',
    publicHint: 'Aparece no seu Perfil para qualquer pessoa.',
    private: 'Privada',
    privateHint: 'Só você vê.',
  },
  films: {
    title: 'Filmes',
    lead: 'Arraste pela alça ou use as setas para mudar a ordem.',
    empty: 'Nenhum filme ainda. Busque um abaixo para pôr na Lista.',
    note: (title: string) => `Comentário sobre ${title}`,
    noteHint: 'Opcional.',
    /** An empty note, folded (#1044); "comentário", since a Nota is the
     * 1-to-10 (#1239). */
    addNote: '+ comentário',
    addNoteLabel: (title: string) => `Escrever um comentário sobre ${title}`,
    up: (title: string) => `Subir ${title}`,
    down: (title: string) => `Descer ${title}`,
    remove: (title: string) => `Tirar ${title}`,
    removeText: 'Tirar',
    moved: (title: string, place: number, total: number) =>
      `${title} no ${place}º lugar de ${total}.`,
    added: (title: string) => `${title} entrou no fim da Lista.`,
    already: (title: string) => `${title} já está na Lista.`,
    removed: (title: string) => `${title} saiu da Lista.`,
  },
  add: {
    title: 'Pôr filmes',
    label: 'Filme para a Lista',
    pick: 'Pôr na Lista',
    pickLabel: (title: string) => `Pôr ${title} na Lista`,
  },
  save: 'Salvar',
  unsaved: 'Há mudanças não salvas.',
  /** Leaving the editor with them (#968). */
  /** Leaving with changes not saved, in the room's sheet (#1044). */
  leave: {
    title: 'Sair sem salvar?',
    description: 'As mudanças da Lista que você não salvou se perdem.',
    stay: 'Continuar editando',
    leave: 'Sair sem salvar',
  },
  see: 'Ver como os outros veem',
  remove: {
    summary: 'Excluir esta Lista',
    lead: 'A Lista sai de vez, também do seu Perfil. As cópias que outras pessoas fizeram ficam.',
    confirm: 'Excluir de vez',
  },
} as const

const n = (count: number) => count.toLocaleString('pt-BR')

export const FILM_SOCIAL = {
  lists: {
    title: (count: number) =>
      `Em ${n(count)} ${count === 1 ? 'Lista' : 'Listas'}`,
    by: (name: string) => `de ${name}`,
    all: (count: number) => `Ver as ${n(count)} Listas`,
  },
  favorites: {
    title: 'Nos Favoritos de',
    tabs: { friends: 'Amigos', everyone: 'Todos' },
    /** "esta série" on a Série de TV's page. */
    noFriends: (kind: 'film' | 'show' = 'film') =>
      `Ninguém que você segue tem ${kind === 'show' ? 'esta série' : 'este filme'} nos Favoritos.`,
    more: (count: number) =>
      `e mais ${n(count)} ${count === 1 ? 'pessoa' : 'pessoas'}`,
  },
  page: {
    title: (film: string) => `Listas com ${film}`,
    total: (count: number) =>
      `${n(count)} ${count === 1 ? 'Lista pública' : 'Listas públicas'}`,
    empty: 'Nenhuma Lista pública tem este título.',
    emptyHint: 'Quando alguém o puser numa Lista pública, ela aparece aqui.',
    previous: 'Página anterior',
    next: 'Próxima página',
    pages: 'Páginas',
  },
} as const

const ROLES = {
  director: 'Direção',
  writer: 'Roteiro',
  cast: 'Elenco',
  cinematography: 'Fotografia',
  producer: 'Produção',
} satisfies Record<NameRole, string>

export const NAME_PAGE = {
  roles: ROLES,
  /** The one list of the name's films, each once with its roles (#1232). */
  films: 'Filmes',
  /** The order of the films. */
  order: 'Ordem dos filmes',
  newest: 'Mais novos',
  byVotes: 'Mais votados',
  /** The new Sessão with the name in "Com" (#650, #930). */
  newSession: (name: string) => `Nova Sessão com ${name}`,
  /** The fold of the whole list under the shelves (#1368). */
  all: (n: number) => (n === 1 ? 'O filme' : `Todos os ${n} filmes`),
  seeAll: 'Ver todos',
  seeAllLabel: (role: string) => `Ver todos os filmes: ${role.toLowerCase()}`,
  count: (n: number) => (n === 1 ? '1 filme' : `${n} filmes`),
  billing: (place: number) => `${place}º no elenco`,
  /** A film's roles in a sentence: "Direção, roteiro e 3º no elenco". */
  rolesLine: (parts: readonly string[]) => {
    const line =
      parts.length < 2
        ? (parts[0] ?? '')
        : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`
    return line.charAt(0).toUpperCase() + line.slice(1)
  },
  rated: (value: number) => `sua nota: ${ratingText(value)}`,
  seen: 'você já viu',
  you: 'Você e este nome',
  /** Her elo weight on a role of the name, said only when it changes the
   * name's films for her: she rated a film of the name in that role
   * (#1598). One short line per elo (#1654): "Direção: conta mais · 1
   * filme com sua nota". Before, a long sentence said each thing twice. */
  weightLine: (role: NameRole, rated: number, factor: number) => {
    const steps: Record<number, string> = {
      0: 'não conta',
      0.5: 'conta menos',
      1.5: 'conta mais',
      2: 'conta bem mais',
    }
    const step =
      steps[factor] ?? `vale ${factor.toLocaleString('pt-BR')} vezes o padrão`
    const films = rated === 1 ? '1 filme' : `${rated} filmes`
    return `${ROLES[role]}: ${step} · ${films} com sua nota`
  },
  changeLinks: 'Mudar',
  changeLinksLabel: 'Mudar em Como o app escolhe',
  /** The person from TMDB (#1536): the photo's text and the birth line. */
  photo: (name: string) => `Foto de ${name}`,
  born: (date: string | null, place: string | null) =>
    date !== null && place !== null
      ? `Nasceu em ${date}, em ${place}.`
      : `Nasceu em ${date ?? place}.`,
  about: 'Sobre',
  statement: (text: string) => `Você disse: “${text}”`,
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Esse nome não está no Catálogo',
    lead: 'Ninguém com esse endereço fez um filme do Catálogo, ou o endereço veio cortado.',
    home: 'Voltar a Explorar',
  },
} as const

/** The Declarado she wrote of the film herself, the latest; the
 * Reveria's line is not one she wrote. */
export const declaredOf = (viewer: FilmPageViewer) =>
  viewer.statements.findLast(
    (s) => s.kind === 'said' && s.text !== REWATCH_STATEMENT,
  ) ?? null

/** "a", "a e b", "a, b e c". */
const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

export const FILM_PAGE = {
  series: (name: string) => `Série: ${name}`,
  tmdbCollection: (name: string) => `Da coleção ${name}`,
  distinctions: 'Prêmios e listas',
  critics: 'Crítica',
  you: 'Você e este filme',
  youShow: 'Você e esta série',
  /** A show's span (#529): "2015–2022", "2015–" while it runs. */
  years: (from: number, to: number | null) => `${from}–${to ?? ''}`,
  episodeLength: (duration: string) => `episódios de ~${duration}`,
  /** Under the IMDb's Nota (#990): "81 mil votos". */
  votes: (count: string) => `${count} votos`,
  /** What a screen reader hears while the page loads (#990). */
  loading: 'Carregando a página…',
  /** The sheet's title (#990), over the film's own. */
  sheetTitle: { film: 'Filme', show: 'Série' },
  /** The sheet's link to the film's own page (#990). */
  openPage: 'Abrir página',
  /** The film's page opened from a vote's card (#1585): back to that
   * card. */
  backToVote: 'Voltar à votação',
  seen: (date: string) => `Você já viu · ${date}`,
  watchlist: (source: string) => `Na sua lista para ver · ${source}`,
  veto: (text: string, target: string) => `Seu Veto: “${text}” (${target})`,
  statement: (text: string) => `Você disse: “${text}”`,
  /** The tags her Letterboxd brought (#930): never "Você disse: tag: …". */
  tags: (tags: readonly string[]) =>
    `Você marcou com ${tags.length === 1 ? 'a tag' : 'as tags'} ${andList(tags)}`,
  /** Her review from the Letterboxd (#930), shown as her text, without
   * quotes around it. */
  review: 'Sua resenha',
  /** With how sure it is (#1702). */
  predicted: (value: string, raters: number, confidence: number) =>
    `Nota prevista para você: ${value}, com ${Math.round(confidence * 100)}% de confiança, pela nota de ${raters} ${raters === 1 ? 'pessoa' : 'pessoas'} de gosto parecido`,
  /** Not a promise the lines may not keep (#1043). */
  why: 'Por que pode ser para você',
  /** The same list, on a film she saw or whose strongest line weighs
   * against it (#930). */
  whyNeutral: 'O que o Finder sabe',
  /** The shortcuts under the title (#1175), and each section's name. */
  shortcuts: 'Nesta página',
  sections: {
    watch: 'Onde assistir',
    synopsis: 'Sinopse',
    cast: 'Elenco',
    details: 'Ficha',
    why: 'Por que',
  },
  /** Over the link, where no JavaScript shares or copies it (#1175). */
  shareField: 'Link desta página, para copiar',
  /** Where her part would be, with no Conta (#1175): each action says
   * what it does, and leads to Entrar and back. */
  signIn: {
    lead: {
      film: 'Com uma conta, o Finder diz por que este filme pode ser para você e guarda o que você acha dele.',
      show: 'Com uma conta, o Finder diz por que esta série pode ser para você e guarda o que você acha dela.',
    },
    enter: 'Entrar',
    actions: [
      {
        label: 'Quero ver',
        does: {
          film: 'Entre para guardar o filme na sua lista.',
          show: 'Entre para guardar a série na sua lista.',
        },
      },
      {
        label: 'Dar nota',
        does: {
          film: 'Entre para dar uma nota de 1 a 10: é por elas que o Finder aprende o seu gosto.',
          show: 'Entre para dar uma nota de 1 a 10: é por elas que o Finder aprende o seu gosto.',
        },
      },
      {
        label: 'Já vi',
        does: {
          film: 'Entre para marcar que você já viu este filme.',
          show: 'Entre para marcar os episódios que você já viu.',
        },
      },
    ],
  },
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Não achamos este filme',
    lead: 'Ele não está no Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const

// The sections of a title's page that its shortcuts lead to (#1175): each one's anchor, and which of them a page has.
// Code, not a component.

/** The anchors, in the order the shortcuts show them. */
const FILM_SECTIONS = ['watch', 'synopsis', 'why', 'cast', 'details'] as const

export type FilmSection = (typeof FILM_SECTIONS)[number]

/** Each section's `id` on the page: the address says it in Portuguese. */
export const SECTION_IDS: Record<FilmSection, string> = {
  watch: 'onde-assistir',
  synopsis: 'sinopse',
  cast: 'elenco',
  details: 'ficha',
  why: 'por-que',
}

/** The `id` of "Fatos de cada um", the sheet opened from a Session
 * (#1534): the Cartaz's card opens the sheet on it. */
export const PEOPLE_SECTION_ID = 'fatos-de-cada-um'

/** A section a shortcut scrolls to stops under the bar that stays at the
 * top from 900px. */
export const SECTION_SCROLL = 'scroll-mt-4 min-[900px]:scroll-mt-20'

/** The crew the Ficha técnica shows, in its order. */
export const CREW_ROLES: ReadonlyArray<keyof FilmCrew> = [
  'director',
  'writer',
  'cinematography',
  'producer',
  'music',
]

/** Whether the Ficha técnica has anything to show. */
export const hasDetails = (details: FilmDetails) =>
  Boolean(details.runtime || details.ageRating) ||
  [
    details.countries,
    details.originalLanguages,
    details.studios,
    details.distributors,
    details.cast,
    details.tags,
    ...CREW_ROLES.map((role) => details.crew[role]),
  ].some((list) => list.length > 0)

// The Tag Genome's tags that name a prize or a list (`config/tag_labels.toml`): on a page with "Prêmios e listas",
// the Ficha leaves them to it (#1297).
const DISTINCTION_TAG = /^(oscar\b|golden palm|saturn award|criterion)/

/** The Ficha técnica the page shows: without the tags that repeat its
 * "Prêmios e listas". */
export const fichaOf = (page: FilmPage): FilmDetails =>
  page.awards.length + page.curatedLists.length === 0
    ? page.details
    : {
        ...page.details,
        tags: page.details.tags.filter(({ tag }) => !DISTINCTION_TAG.test(tag)),
      }

export const hasWhy = (
  viewer: FilmPageViewer | null,
): viewer is FilmPageViewer =>
  viewer !== null && (viewer.lines.length > 0 || viewer.predicted !== null)

/** The sections `page` has, so no shortcut leads nowhere. */
export const sectionsOf = (page: FilmPage): FilmSection[] => {
  const has: Record<FilmSection, boolean> = {
    watch: true,
    synopsis: Boolean(page.synopsis),
    cast: page.details.cast.length > 0,
    details: hasDetails(fichaOf(page)),
    why: hasWhy(page.viewer),
  }
  return FILM_SECTIONS.filter((section) => has[section])
}

// How a page hands the Notas de conteúdo's loader (#639) to the pieces deep in it (the film sheet), apart from the
// pieces themselves.

/** How a screen loads a film's notes: null when it may not, or failed. */
export type LoadContentNotes = (film: string) => Promise<ContentNotes | null>

/** The page's loader; none, no section. */
export const ContentNotesLoader = createContext<LoadContentNotes | null>(null)

/** The loader the page gave, or null. */
export const useContentNotesLoader = () => useContext(ContentNotesLoader)

// How a page hands the loader of a Nota prevista's breakdown (#651) to the "previsto" line deep in it (the Cartaz's
// card, the film sheet). No loader, as in the MCP Apps view, and the line only says the number.

/** A Pessoa's breakdown on a film: null when it may not, or failed. */
export type LoadPredictionBreakdown = (
  person: string,
  film: string,
) => Promise<PredictionBreakdown | null>

/** The page's loader; none, no panel. */
export const PredictionBreakdownLoader =
  createContext<LoadPredictionBreakdown | null>(null)

/** Each country the engine names after a converted rating, with the
 * article it takes in Portuguese. */
const COUNTRY_OF: Readonly<Record<string, string>> = {
  EUA: 'dos EUA',
  'Reino Unido': 'do Reino Unido',
  Alemanha: 'da Alemanha',
  'Países Baixos': 'dos Países Baixos',
  Dinamarca: 'da Dinamarca',
  Japão: 'do Japão',
  França: 'da França',
}

/** The country a converted rating came from, by its name in Portuguese
 * ("Alemanha"); null when the engine didn't name one. */
export const ratingCountry = (from: string): string | null =>
  from.startsWith('convertida ')
    ? (/\(([^()]+)\)$/u.exec(from)?.[1] ?? null)
    : null

/** Where a badge's rating came from, as a parent reads it (#1277): ClassInd
 * as it is, and another country's rating by its country only ("convertida
 * do Medierådet Suitable for a general audience (Dinamarca)" is
 * "classificação da Dinamarca"), never the foreign label. */
export const ratingOrigin = (from: string): string => {
  if (!from.startsWith('convertida ')) return from
  const country = ratingCountry(from)
  const of = country === null ? undefined : COUNTRY_OF[country]
  return `classificação ${of ?? 'de outro país'}`
}

const count = (n: number) => n.toLocaleString('pt-BR')

/** A mean on 1 to 10 with one decimal at most: "8,3". */
export const oneDecimal = (value: number) => Math.round(value * 10) / 10

const MONTHS = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
] as const

/** A month of `YYYY-MM`, short: "jan.". */
export const monthName = (month: string) =>
  MONTHS[Number(month.slice(5, 7)) - 1] ?? month

/** A day of `YYYY-MM-DD`, short, as the Retrospectiva says it (#1044):
 * "5 jan", with the year when `withYear`: "5 jan 2025". */
const dayName = (date: string, withYear: boolean) =>
  `${Number(date.slice(8, 10))} ${monthName(date).replace('.', '')}${withYear ? ` ${date.slice(0, 4)}` : ''}`

/** Her Notas of Séries de TV, out of the films' count: why Avaliar and Meu
 * gosto, which count every Nota, say more (#1106). */
const showsApart = (n: number) =>
  n === 0
    ? ''
    : n === 1
      ? ' A Nota de 1 série fica fora desta conta.'
      : ` As Notas de ${count(n)} séries ficam fora desta conta.`

/** A signed difference to one place: "+1,2", "−0,4", "0". */
const signed = (value: number) => {
  const text = Math.abs(oneDecimal(value)).toLocaleString('pt-BR')
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text
}

const statsKindsFilms = (n: number) =>
  n === 1 ? '1 filme' : `${count(n)} filmes`

export const STATS = {
  gallery: 'Ver na Galeria',
  missing: 'Faltam',
  /** A title the Catálogo no longer has (#1034). */
  outsideCatalog: 'Um filme fora do Catálogo',
  seen: 'Vistos',
  title: (own: boolean, name: string) =>
    own ? 'Suas estatísticas' : `Estatísticas de ${name}`,
  lead: (own: boolean, name: string, year: number | null) => {
    const when = year === null ? 'de todos os tempos' : `em ${year}`
    return own
      ? `Os filmes que você ${year === null ? 'já viu' : 'viu'}, ${when}: quantos, quanto tempo, como você dá nota e o que mais aparece.`
      : `Os filmes que ${name} ${year === null ? 'já viu' : 'viu'}, ${when}: quantos, quanto tempo, como dá nota e o que mais aparece.`
  },
  /** The kind switch (#629). */
  kinds: {
    label: 'O que contar',
    films: 'Filmes',
    shows: 'Séries',
    all: 'Tudo',
  },
  /** The year tabs (#621). All time is "Sempre": "Tudo" is the kind
   * switch's (#1106). */
  tabs: { label: 'Período', all: 'Sempre' },
  /** A year tab without an Assistida. */
  emptyYear: (own: boolean, name: string, year: number) =>
    own
      ? `Você não tem nenhum filme visto com data em ${year}.`
      : `${name} não tem nenhum filme visto com data em ${year}.`,
  back: (own: boolean, name: string) => (own ? 'Você' : name),
  unavailable:
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  empty: (own: boolean, name: string) =>
    own
      ? 'Você ainda não tem nenhum filme visto. Importe seu Letterboxd ou dê Notas, e as estatísticas aparecem aqui.'
      : `${name} ainda não tem nenhum filme visto. Importe o Letterboxd de ${name} ou dê Notas, e as estatísticas aparecem aqui.`,
  importLink: 'Importar',
  tiles: {
    films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
    hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
    directors: (n: number) => (n === 1 ? 'diretor' : 'diretores'),
    countries: (n: number) => (n === 1 ? 'país' : 'países'),
  },
  /** The films outside the hours. */
  withoutDuration: (n: number) =>
    n === 1
      ? '1 filme sem duração conhecida ficou fora das horas.'
      : `${count(n)} filmes sem duração conhecida ficaram fora das horas.`,
  ratings: {
    title: 'Notas',
    caption: 'Quantos filmes com cada Nota, de 1 a 10',
    /** Her Notas of the films seen, the Séries de TV apart (#629): says
     * so, since Meu gosto counts every Nota (#923). */
    lead: (n: number, mean: number, shows = 0) =>
      `${n === 1 ? '1 Nota de filme' : `${count(n)} Notas de filmes`}, média ${ratingText(oneDecimal(mean))}.${showsApart(shows)}`,
    none: (shows = 0) => `Nenhuma Nota nos filmes vistos.${showsApart(shows)}`,
  },
  decades: {
    title: 'Décadas',
    caption: 'Filmes vistos por década de lançamento',
    head: ['Década', 'Filmes'] as const,
  },
  mostWatchedFilms: {
    title: 'Filmes mais vistos',
    caption: 'Filmes vistos mais de uma vez, com quantas vezes',
  },
  /** The rankings the page shows, in order: a section of `personStats` that is a ranking, or a part of one that groups them
   * (the crew, the themes). What the engine returns and this list does not name is left out; so is a ranking without films. */
  rankings: [
    { section: 'genres', title: 'Gêneros' },
    { section: 'countries', title: 'Países' },
    { section: 'languages', title: 'Idiomas' },
    { section: 'crew', part: 'directors', title: 'Diretores' },
    { section: 'crew', part: 'cast', title: 'Elenco' },
    { section: 'crew', part: 'writers', title: 'Roteiro' },
    { section: 'crew', part: 'cinematographers', title: 'Fotografia' },
    { section: 'crew', part: 'producers', title: 'Produção' },
    { section: 'crew', part: 'composers', title: 'Música' },
    { section: 'crew', part: 'studios', title: 'Estúdios' },
    { section: 'themes', part: 'tags', title: 'Temas' },
    { section: 'themes', part: 'moods', title: 'Climas' },
  ] as ReadonlyArray<{ section: string; part?: string; title: string }>,
  toggle: { watched: 'Vistos', rated: 'Nota' },
  /** The crew's lists in one card, a switch over them (#1455). */
  crewTitle: 'Elenco e equipe',
  /** The switch over the crew's lists, for the screen reader. */
  crewLabel: 'Que parte do elenco e da equipe',
  /** The page's one switch over every ranking (#1289), for the screen
   * reader. */
  toggleLabel: 'Ordem das listas',
  /** A list past its first five (#1289): "Ver todos os 10". */
  showAll: (n: number) => `Ver todos os ${n.toLocaleString('pt-BR')}`,
  /** The list under "Ver todos", for a screen reader: "Gêneros mais
   * vistos, por filmes: os outros". */
  restCaption: (caption: string) => `${caption}: os outros`,
  watchedCaption: (title: string, unit = 'filmes') =>
    `${title} mais vistos, por ${unit}`,
  ratedCaption: (title: string) =>
    `${title} de maior nota, pela média de 1 a 10`,
  /** No item has enough rated films for "Maior nota". */
  fewRated: 'Ainda faltam filmes com Nota para esta lista.',
  calendar: {
    title: 'Calendário',
    streak: (weeks: number) =>
      weeks === 1
        ? 'semana na maior sequência'
        : 'semanas seguidas, a maior sequência',
    /** One day only (#927, #969): "1 semana", in weeks as the streak
     * counts, not "de 10 jan a 10 jan". The year only when the two days'
     * differ, or for a single day (#1044). */
    streakSpan: (start: string, end: string) => {
      if (start === end)
        return `A maior sequência de semanas com filme: 1 semana (${dayName(start, true)}).`
      const years = start.slice(0, 4) !== end.slice(0, 4)
      return `A maior sequência de semanas com filme foi de ${dayName(start, years)} a ${dayName(end, years)}${years ? '' : ` de ${end.slice(0, 4)}`}.`
    },
    /** All time, beside the films of the tiles (#1044): the chart counts
     * the viewings with a day only. */
    undated: (dated: number) =>
      `O calendário conta ${dated === 1 ? 'a 1 vez' : `as ${count(dated)} vezes`} com data; os filmes vistos sem dia ficam fora dele.`,
    busyDays: (n: number) =>
      n === 1 ? 'dia com 2 ou mais filmes' : 'dias com 2 ou mais filmes',
    first: (n: number) => (n === 1 ? 'primeira vez' : 'primeiras vezes'),
    repeats: (n: number) => (n === 1 ? 'Reprise' : 'Reprises'),
    inYear: (year: number, n: number) =>
      `${n === 1 ? 'lançado' : 'lançados'} em ${year}`,
    earlier: (n: number) => (n === 1 ? 'lançado antes' : 'lançados antes'),
    heat: (year: number) => `Filmes por dia em ${year}`,
    months: 'Filmes por mês',
    monthsHead: ['Mês', 'Filmes'] as const,
    years: 'Filmes por ano',
    yearsHead: ['Ano', 'Filmes'] as const,
    weekdays: 'Filmes por dia da semana',
    weekdaysHead: ['Dia', 'Filmes'] as const,
    weekdayNames: ['seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.', 'dom.'],
    /** A bar's name and the title of the films it opens (#1724): "34
     * filmes em 2024", "5 filmes em março de 2024", "2 filmes às terças". */
    bar: (n: number, when: string) =>
      `${count(n)} ${n === 1 ? 'filme' : 'filmes'} ${when}`,
    inYearBar: (year: string) => `em ${year}`,
    inMonthBar: (month: string) =>
      `em ${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month} de ${month.slice(0, 4)}`,
    onWeekday: [
      'às segundas',
      'às terças',
      'às quartas',
      'às quintas',
      'às sextas',
      'aos sábados',
      'aos domingos',
    ],
    /** Under the films of a bar: back to the calendar, closing them. */
    closeBar: 'Fechar',
  },
  crowd: {
    title: 'Contra o IMDb',
    /** In the person's words (#1428): how much more or less she gives
     * than the IMDb, then how often hers is the higher. A mean that rounds
     * to 0 is the same Nota (#1044). `who` null is the one looking. */
    lead: (who: string | null, mean: number, shareAbove: number) => {
      const gap = oneDecimal(mean)
      const amount = Math.abs(gap).toLocaleString('pt-BR')
      const gives =
        gap === 0
          ? 'a mesma nota que o IMDb'
          : `${amount} a ${gap > 0 ? 'mais' : 'menos'} que o IMDb`
      const share = `${Math.round(shareAbove * 100)}%`
      return who === null
        ? `Você dá em média ${gives}; em ${share} dos filmes, a sua nota é maior.`
        : `${who} dá em média ${gives}; em ${share} dos filmes, a nota de ${who} é maior.`
    },
    above: 'Mais acima do IMDb',
    below: 'Mais abaixo do IMDb',
    row: (rating: number, imdb: number, difference: number) =>
      `${count(rating)} · IMDb ${imdb.toLocaleString('pt-BR')} · ${signed(difference)}`,
  },
  progress: {
    title: 'Progresso',
    lead: (year: number | null) =>
      year === null
        ? 'Quantos filmes de cada lista foram vistos.'
        : `Quantos filmes de cada lista foram vistos em ${year}.`,
    lists: 'Listas',
    /** A curated list's label is a line of the film ("na Criterion
     * Collection"); here it names the list: "Criterion Collection". */
    listName: (label: string) => {
      const name = label.replace(/^n[ao]s? /, '')
      return name.charAt(0).toUpperCase() + name.slice(1)
    },
    awards: 'Ganhadores',
    /** Her Listas and those of whom she follows (#631). */
    filmLists: 'Listas no Finder',
    /** A followed Pessoa's Lista: "de Beto". */
    by: (name: string) => `de ${name}`,
    topRated: (n: number) => `As ${count(n)} maiores notas do IMDb`,
    of: (seen: number, total: number) => `${count(seen)} de ${count(total)}`,
    series: 'Séries de filmes',
    /** A group past its first five (#1362): "Ver todas as 70". */
    showAll: (n: number, feminine: boolean) =>
      feminine ? `Ver todas as ${count(n)}` : `Ver todos os ${count(n)}`,
    complete: 'completa',
    missing: (title: string) => `falta ${title}`,
    watchlist: 'Watchlist',
    watchlistLead: (
      current: number,
      listed: number,
      seen: number,
      year: number | null,
    ) =>
      `${statsKindsFilms(current)} na lista agora. Dos ${statsKindsFilms(listed)} que já estiveram nela, ${count(seen)} ${seen === 1 ? 'foi visto' : 'foram vistos'}${year === null ? '' : ` em ${year}`}.`,
  },
  /** Her Séries de TV (#629). */
  shows: {
    title: 'Séries',
    /** A Série de TV the Catálogo no longer has (#1034). */
    outsideCatalog: 'Uma série fora do Catálogo',
    tiles: {
      shows: (n: number) => (n === 1 ? 'série' : 'séries'),
      episodes: (n: number) => (n === 1 ? 'episódio' : 'episódios'),
      hours: (n: number) =>
        n === 1 ? 'hora de episódios' : 'horas de episódios',
      finished: (n: number) => (n === 1 ? 'terminada' : 'terminadas'),
    },
    started: (n: number, year: number | null) =>
      year === null
        ? `${n === 1 ? '1 série começada' : `${count(n)} séries começadas`} com data.`
        : `${n === 1 ? '1 série começada' : `${count(n)} séries começadas`} em ${year}.`,
    withoutDuration: (n: number) =>
      n === 1
        ? '1 episódio sem duração conhecida ficou fora das horas.'
        : `${count(n)} episódios sem duração conhecida ficaram fora das horas.`,
    months: 'Episódios por mês',
    monthsHead: ['Mês', 'Episódios'] as const,
    years: 'Episódios por ano',
    yearsHead: ['Ano', 'Episódios'] as const,
    mostWatched: 'Séries mais vistas',
    mostWatchedCaption: 'Séries com mais episódios vistos',
    finished: 'Terminadas',
    finishedOn: (date: string) => `terminou em ${dayName(date, true)}`,
    creators: 'Criadores',
    genres: 'Gêneros das séries',
    unit: 'séries',
    /** "Vila Serena (2019–2022)", "(2015–)" while it runs. */
    label: (title: string, year: number | null, endYear: number | null) =>
      year === null
        ? title
        : `${title} (${endYear === null ? `${year}–` : endYear === year ? year : `${year}–${endYear}`})`,
    empty: (own: boolean, name: string, year: number | null) => {
      const when = year === null ? '' : ` com data em ${year}`
      return own
        ? `Você não tem nenhum episódio visto${when}. Marque os episódios na página da série, ou importe o Trakt ou o TV Time.`
        : `${name} não tem nenhum episódio visto${when}.`
    },
  },
  /** Films and episodes together (#629). */
  all: {
    hours: (n: number) => (n === 1 ? 'hora no total' : 'horas no total'),
  },
  /** The link from her page. */
  link: (own: boolean, name: string) =>
    own ? 'Suas estatísticas' : `Estatísticas de ${name}`,
}

// What the Estatísticas count (#629, map #586): whether a period has a Série de TV. The years its tabs offer come
// from the engine (`tabs`, #1085), whatever the page counts.

/** Whether she has anything to show: a show or an episode in the period. */
export const hasShows = (shows: StatsShows) =>
  shows.shows > 0 || shows.episodes > 0

const yearInReviewCardFilmsCount = (n: number) => n.toLocaleString('pt-BR')

const yearInReviewCardFilmsFilms = (n: number) =>
  n === 1 ? '1 filme' : `${yearInReviewCardFilmsCount(n)} filmes`

const hours = (n: number) =>
  n === 1 ? '1 hora' : `${yearInReviewCardFilmsCount(n)} horas`

export const YEAR_IN_REVIEW_CARD = {
  heading: 'RETROSPECTIVA',
  label: (review: PublicYearInReview) =>
    `Retrospectiva de ${review.year} de ${review.name}: ${yearInReviewCardFilmsFilms(review.totals.films)} e ${hours(Math.round(review.totals.minutes / 60))}.`,
  films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
  hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
  viewings: (n: number) => (n === 1 ? 'vez' : 'vezes'),
  summary: (filmCount: number, hourCount: number) =>
    `${yearInReviewCardFilmsFilms(filmCount)} · ${hours(hourCount)}`,
  top: 'As maiores Notas',
  firstAndLast: 'O primeiro e o último',
  rating: ratingText,
  /** TMDB's name where its posters are (the credits' rule). */
  posters: 'Pôsteres: TMDB',
  share: {
    share: 'Compartilhar',
    download: 'Baixar imagem',
    /** The file the phone saves or shares. */
    fileName: (handle: string, year: number) =>
      `retrospectiva-${year}-${handle}.png`,
    title: yearInReviewTitle,
    failed:
      'Não deu para compartilhar a imagem. Tente de novo ou baixe a imagem.',
  },
}

/** The sentence with its period, once: "jan." already ends in one. */
const endSentence = (text: string) => (text.endsWith('.') ? text : `${text}.`)

export const YEAR_IN_REVIEW = {
  title: (own: boolean, name: string, year: number) =>
    own
      ? `Sua Retrospectiva de ${year}`
      : `Retrospectiva de ${year} de ${name}`,
  lead: (own: boolean, name: string, year: number) =>
    own
      ? `O seu ${year} no cinema, contado pelos filmes que você viu com data.`
      : `O ${year} de ${name} no cinema, contado pelos filmes que viu com data.`,
  back: 'Estatísticas',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  empty: (own: boolean, name: string, year: number) =>
    own
      ? `Nenhum filme com data de quando você viu em ${year}. O diário do Letterboxd, o histórico do Trakt e as Sessões contadas dão essa data.`
      : `Nenhum filme com data de quando ${name} viu em ${year}. O diário do Letterboxd, o histórico do Trakt e as Sessões contadas dão essa data.`,
  /** A year not offered yet (#927): the current one before December 1st,
   * or one to come. */
  soon: (own: boolean, name: string, year: number) => ({
    title: `Ainda pouco em ${year}`,
    body: own
      ? `A sua Retrospectiva de ${year} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
      : `A Retrospectiva de ${year} de ${name} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
    link: `Ver as Estatísticas de ${year}`,
  }),
  tiles: {
    films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
    hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
    viewings: (n: number) =>
      n === 1 ? 'vez, com as Reprises' : 'vezes, com as Reprises',
  },
  withoutDuration: (n: number) =>
    n === 1
      ? '1 filme sem duração conhecida ficou fora das horas.'
      : `${yearInReviewCardFilmsCount(n)} filmes sem duração conhecida ficaram fora das horas.`,
  first: 'O primeiro do ano',
  last: 'O último do ano',
  milestones: 'Marcos',
  milestone: (n: number) => `${yearInReviewCardFilmsCount(n)}º filme do ano`,
  top: {
    title: 'As maiores Notas',
    caption: (year: number) => `Os filmes de ${year} com as suas maiores Notas`,
  },
  rating: ratingText,
  people: {
    title: 'Quem mais apareceu',
    director: 'Diretor',
    actor: 'Elenco',
    films: yearInReviewCardFilmsFilms,
  },
  numbers: {
    title: 'O ano em números',
    repeats: (first: number, repeats: number) =>
      `${yearInReviewCardFilmsFilms(first)} pela primeira vez e ${repeats === 1 ? '1 Reprise' : `${yearInReviewCardFilmsCount(repeats)} Reprises`}.`,
    released: (year: number, inYear: number, earlier: number) =>
      `${yearInReviewCardFilmsFilms(inYear)} ${inYear === 1 ? 'lançado' : 'lançados'} em ${year} e ${yearInReviewCardFilmsFilms(earlier)} ${earlier === 1 ? 'mais antigo' : 'mais antigos'}.`,
    /** One day only (#927, #969) reads "1 semana com filme (10 de jan.)". The dates may end
     * in a period ("jan."): the sentence does not add another. */
    streak: (weeks: number, start: string, end: string) =>
      endSentence(
        start === end
          ? `A maior sequência: 1 semana com filme (${start})`
          : weeks === 1
            ? `A maior sequência: 1 semana com filme, de ${start} a ${end}`
            : `A maior sequência: ${yearInReviewCardFilmsCount(weeks)} semanas seguidas com filme, de ${start} a ${end}`,
      ),
  },
  sessions: {
    title: 'Sessões',
    count: (n: number) =>
      n === 0
        ? 'Nenhuma Sessão no ano.'
        : n === 1
          ? '1 Sessão no ano.'
          : `${yearInReviewCardFilmsCount(n)} Sessões no ano.`,
    favourite: 'O Filme escolhido de que mais gostou',
    liked: 'gostou',
  },
  /** Her Séries de TV of the year (#629). */
  shows: {
    title: 'Séries do ano',
    lead: (episodes: number, shows: number) =>
      `${episodes === 1 ? '1 episódio' : `${yearInReviewCardFilmsCount(episodes)} episódios`} de ${shows === 1 ? '1 série' : `${yearInReviewCardFilmsCount(shows)} séries`}.`,
    hours: (n: number) =>
      n === 1
        ? '1 hora de episódios.'
        : `${yearInReviewCardFilmsCount(n)} horas de episódios.`,
    started: (n: number) =>
      n === 1
        ? '1 série começada no ano.'
        : `${yearInReviewCardFilmsCount(n)} séries começadas no ano.`,
    most: 'As mais vistas',
    episodes: (n: number) =>
      n === 1 ? '1 episódio' : `${yearInReviewCardFilmsCount(n)} episódios`,
    finished: 'Terminou',
    empty: (own: boolean, name: string, year: number) =>
      own
        ? `Nenhum episódio com data de quando você viu em ${year}.`
        : `Nenhum episódio com data de quando ${name} viu em ${year}.`,
  },
  /** The link from a year's tab of the Estatísticas (#621). */
  link: {
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}

// The films on the Retrospectiva's share image (#628, map #586).

export type CardFormat = 'story' | 'og'

/** The films the card shows: her highest Notas, else the first and the
 * last of the year. */
export const cardFilms = (
  review: PublicYearInReview,
  format: CardFormat,
): ReadonlyArray<StatsFilm> => {
  const films =
    review.top.length > 0
      ? review.top
      : [review.first, review.last].filter(
          (film, i, all): film is NonNullable<typeof film> =>
            film !== null &&
            all.findIndex((other) => other?.filmId === film.filmId) === i,
        )
  return films.slice(0, format === 'story' ? 5 : 3)
}

/** Her Já visto (her Nota is over the scale), watchlist, Vetos, Declarados and Letterboxd
 * tags, as lines; her reviews are `Reviews`. */
export function viewerFacts(viewer: FilmPageViewer): string[] {
  // The Declarado under her Nota is said there, with Editar (#1542).
  const under = viewer.rating ? declaredOf(viewer) : null
  const tags = viewer.statements
    .filter((s) => s.kind === 'tag')
    .map((s) => s.text)
  // Her Nota and its day are the scale's name, over it (#1087).
  const seen = viewer.rating
    ? []
    : viewer.seen
      ? [FILM_PAGE.seen(shortDate(viewer.seen.date))]
      : []
  return [
    ...seen,
    ...(viewer.watchlist
      ? [
          FILM_PAGE.watchlist(
            ownSourceText(viewer.watchlist.source) ?? viewer.watchlist.source,
          ),
        ]
      : []),
    ...viewer.vetoes.map((v) => FILM_PAGE.veto(v.text, v.target)),
    ...viewer.statements
      .filter((s) => s.kind === 'said' && s.id !== under?.id)
      .map((s) => FILM_PAGE.statement(s.text)),
    ...(tags.length > 0 ? [FILM_PAGE.tags([...new Set(tags)])] : []),
  ]
}

/** "Por que pode ser para você" only while it reads as that, on a film she has not seen and whose lines are all for it
 * (#930): over a line that weighs against, it is "O que o Finder sabe" (#1348). */
export const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines.some((line) => line.against)
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why
