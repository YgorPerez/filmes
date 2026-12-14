import {
  type FilmNotice,
  type FilmRefusal,
  type StatementSide,
  REWATCH_STATEMENT,
} from '#/content/film-action'
import { ratingText } from './ds/nota'
import type {
  ClassIndRating,
  NameRole,
  FilmPageViewer,
  FilmCrew,
  FilmDetails,
  FilmPage,
} from '@filmes/engine'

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
  logDiary: 'Registrar no diário',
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
    'na-lista': 'Na sua lista para ver.',
    'fora-da-lista': 'Fora da sua lista para ver.',
    igual: 'Isso já estava salvo.',
  } satisfies Record<FilmNotice, string>,
  /** What a show's page says in place of the film's. */
  showNotices: {
    vetado: 'Veto gravado: a série não aparece mais nas suas Sessões.',
  } satisfies Partial<Record<FilmNotice, string>>,
  refusals: {
    pedido: 'Faltou um campo, ou a nota não é de 1 a 10.',
    item: 'Esse Veto já não está no seu arquivo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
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
  whyNeutral: 'O que o filmes sabe',
  /** No Evidência yet: no "fato", an internal word (#1043). */
  withoutFact: 'Ainda não sabemos o suficiente do seu gosto.',
  /** The shortcuts under the title (#1175), and each section's name. */
  shortcuts: 'Nesta página',
  sections: {
    watch: 'Onde assistir',
    synopsis: 'Sinopse',
    details: 'Ficha',
    why: 'Por que',
  },
  /** Over the link, where no JavaScript shares or copies it (#1175). */
  shareField: 'Link desta página, para copiar',
  /** Where her part would be, with no Conta (#1175): each action says
   * what it does, and leads to Entrar and back. */
  signIn: {
    lead: {
      film: 'Com uma conta, o filmes diz por que este filme pode ser para você e guarda o que você acha dele.',
      show: 'Com uma conta, o filmes diz por que esta série pode ser para você e guarda o que você acha dela.',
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
          film: 'Entre para dar uma nota de 1 a 10: é por elas que o filmes aprende o seu gosto.',
          show: 'Entre para dar uma nota de 1 a 10: é por elas que o filmes aprende o seu gosto.',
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

// The sections of a title's page that its shortcuts lead to (#1175): each
// one's anchor, and which of them a page has. Code, not a component.

/** The anchors, in the order the shortcuts show them. */
const FILM_SECTIONS = ['watch', 'synopsis', 'details', 'why'] as const

export type FilmSection = (typeof FILM_SECTIONS)[number]

/** Each section's `id` on the page: the address says it in Portuguese. */
export const SECTION_IDS: Record<FilmSection, string> = {
  watch: 'onde-assistir',
  synopsis: 'sinopse',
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

// The Tag Genome's tags that name a prize or a list (`config/tag_labels.toml`):
// on a page with "Prêmios e listas", the Ficha leaves them to it (#1297).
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

/** The sections `page` has, so no shortcut leads nowhere. */
export const sectionsOf = (
  page: FilmPage,
  providers: unknown,
): FilmSection[] => {
  const has: Record<FilmSection, boolean> = {
    watch: providers != null,
    synopsis: Boolean(page.synopsis),
    details: hasDetails(fichaOf(page)),
    why: page.viewer !== null,
  }
  return FILM_SECTIONS.filter((section) => has[section])
}
