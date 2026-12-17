import type { ReactionAnswer } from '#/content/person-action'
import { ratingText } from './ds/nota'
import { FOLLOWER_VIEW } from './came-from'

/** "1 entrada", "3 entradas". */
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

// The start of a long text for a card (the Feed's Resenha, #599).

/** How much a card shows. */
const EXCERPT = 280

/** The start of `text`, cut at a word, with "…" when it goes on. */
export const excerpt = (text: string, size = EXCERPT): string => {
  if (text.length <= size) return text
  const cut = text.slice(0, size)
  const space = cut.lastIndexOf(' ')
  return `${(space > size / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

// The words of a text folded behind its Spoiler (#1297).

export const SPOILER = {
  show: 'Mostrar spoiler',
  hide: 'Esconder spoiler',
} as const

// The Como foi page's words (#581): one Presente gives her Nota in one tap, often from a notification and without an
// account. No jargon.

export const QUICK_REACTION = {
  ask: (film: string, name: string) => `Como foi ${film}, ${name}?`,
  lead: 'Toque na sua nota, de 1 a 10.',
  notSeen: 'Não vi',
  rated: (n: number) => `Anotado: ${ratingText(n)}`,
  notSeenDone: 'Anotado: você não viu.',
  change: 'Mudar',
  session: 'Ver a Sessão',
  failed: 'Não deu para anotar agora. Tente de novo daqui a pouco.',
  expired: 'Este link expirou',
  expiredLead:
    'Peça um novo pra quem te mandou, ou dê a nota pela Sessão no Finder.',
  /** The way out of an expired link (#1239): the home, or the login. */
  expiredHome: 'Abrir o Finder',
  noFilm: 'Ainda não sabemos o que vocês viram',
  /** The link's preview in a chat (#1998): the film, never her name. */
  preview: {
    title: (film: string) => `Como foi ${film}?`,
    description: 'Dá a nota em 1 toque',
  },
  noFilmLead: 'Volte quando alguém contar como foi a Sessão.',
  /** The way back to the Link da Sessão, while it is open (#939). */
  toLink: 'Ver os filmes da Sessão',
  tell: 'O que vocês viram?',
  tellLead: 'Conte como foi a Sessão, e cada um dá a nota depois.',
  tellLink: 'Contar como foi',
  /** Contar como foi's "copiar link" for each other Presente. */
  share: {
    title: 'Cada um dá a nota',
    lead: 'Mande o link: cada um dá a nota em 1 toque, sem conta.',
    copy: (name: string) => `Copiar link de ${name}`,
    pasted: (name: string) => `Copiado. Agora mande para ${name}.`,
  },
} as const

export const REACTIONS = {
  title: 'Curtidas e comentários',
  hearts: (n: number) => count(n, 'curtida', 'curtidas'),
  heart: 'Curtir',
  hearted: 'Curtiu',
  heartBusy: 'Enviando…',
  signIn: 'Entre para curtir e comentar',
  comments: {
    title: 'Comentários',
    count: (n: number) => count(n, 'comentário', 'comentários'),
    empty: 'Nenhum comentário ainda.',
    more: 'Aqui aparecem só os 50 primeiros comentários.',
    label: 'Seu comentário',
    hint: 'Até 2.000 letras. Quem vê esta página lê o comentário.',
    send: 'Comentar',
    sending: 'Enviando…',
    edited: 'editado',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o comentário de ${name}`,
    editTitle: 'Editar comentário',
    save: 'Salvar',
    saving: 'Salvando…',
    cancel: 'Cancelar',
    remove: 'Apagar',
    removeLabel: (name: string) => `Apagar o comentário de ${name}`,
    removeWarning: 'O comentário sai desta página para todo mundo.',
    removeSure: 'Apagar comentário',
    removing: 'Apagando…',
  },
  hidden: (on: string, reason: string) =>
    `Oculto pela moderação em ${on}${reason ? `: ${reason}` : ''}. Só quem escreveu e os admins veem.`,
  answers: {
    comentado: 'Comentário publicado.',
    editado: 'Comentário salvo.',
    apagado: 'Comentário apagado.',
    pedido: 'O comentário precisa de um texto, de até 2.000 letras.',
    alvo: 'Isso não está mais aqui. Foi apagado, ficou privado ou você não pode mais ver.',
    conta: 'Só quem entrou com a própria Conta curte e comenta.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar.',
  } satisfies Record<ReactionAnswer, string>,
} as const

/** The answers that say something went through. */
export const DONE_ANSWERS: ReadonlySet<ReactionAnswer> =
  new Set<ReactionAnswer>(['comentado', 'editado', 'apagado'])

/** "1 pessoa", "3 pessoas". */
const people = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'pessoa' : 'pessoas'}`

export const FOLLOW = {
  follow: 'Seguir',
  unfollow: 'Deixar de seguir',
  youFollow: (name: string) => `Você segue ${name}.`,
  label: (name: string) => `Seguir ${name}`,
  notices: {
    seguindo: (name: string) =>
      `Você segue ${name}. O que ${name} viu e as Listas públicas de ${name} aparecem no seu Feed.`,
    deixou: (name: string) => `Você deixou de seguir ${name}.`,
    falha: 'Não deu para mudar agora. Tente de novo daqui a pouco.',
  },
} as const

export const FOLLOW_LIST = {
  followers: {
    title: (name: string) => `Quem segue ${name}`,
    empty: (name: string) => `Ninguém segue ${name} ainda.`,
    emptyHint: 'Quem seguir este Perfil aparece aqui.',
  },
  following: {
    title: (name: string) => `Quem ${name} segue`,
    empty: (name: string) => `${name} não segue ninguém ainda.`,
    emptyHint: 'Quem este Perfil seguir aparece aqui.',
  },
  /** Her own lists (#1039): said to her, with the way to find people. */
  own: {
    followers: {
      title: 'Quem segue você',
      empty: 'Ninguém segue você ainda.',
      emptyHint:
        'Quem seguir seu Perfil aparece aqui. Um Histórico à mostra no Perfil ajuda a ser encontrado.',
    },
    following: {
      title: 'Quem você segue',
      empty: 'Você ainda não segue ninguém.',
      emptyHint:
        'Busque alguém pelo nome ou pelo endereço do Perfil e escolha Seguir.',
    },
  },
  total: people,
  since: (date: string) => `desde ${date}`,
  back: (name: string) => `Perfil de ${name}`,
  /** The next page of the list (#895). */
  pages: {
    more: 'Mais pessoas',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais pessoas.',
    retry: 'Tentar de novo',
  },
} as const

export const FEED = {
  title: 'Feed',
  lead: 'O que as pessoas que você segue viram, de todo lugar, e as Listas delas.',
  empty: {
    title: 'Seu Feed está vazio',
    body: 'Busque alguém pelo nome, ou abra o link do Perfil da pessoa, e escolha Seguir. O que quem você segue viu e as Listas públicas dela aparecem aqui.',
  },
  watched: (name: string) => `${name} viu`,
  rewatched: (name: string) => `${name} reviu`,
  /** The day she watched, after "viu" (#1108). */
  on: (date: string) => `em ${date}`,
  forgot: 'não lembra quando',
  /** An import day (#1746): "Ana viu 3 filmes". */
  watchedMany: (name: string, n: number) =>
    `${name} viu ${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`,
  /** Where an import day came from, after its day. */
  via: (source: string) => `pelo ${source}`,
  sources: {
    letterboxd: 'Letterboxd',
    trakt: 'Trakt',
    imdb: 'IMDb',
    simkl: 'Simkl',
    tvtime: 'TV Time',
    csv: 'CSV',
    netflix: 'Netflix',
  } as Readonly<Record<string, string>>,
  otherSource: 'import',
  /** The title of an import day: its first films. */
  importTitle: (titles: readonly string[]) =>
    titles.length <= 2
      ? titles.join(' e ')
      : `${titles.slice(0, 2).join(', ')} e mais ${titles.length - 2}`,
  seeFilms: (n: number) => `Ver os ${n.toLocaleString('pt-BR')} filmes`,
  /** Who watched a Sessão's film with her (#1746): "com você, Caio e mais 2 pessoas". */
  with: (names: readonly string[], you: boolean, others: number) => {
    const all = [
      ...(you ? ['você'] : []),
      ...names,
      ...(others > 0
        ? [`mais ${others} ${others === 1 ? 'pessoa' : 'pessoas'}`]
        : []),
    ]
    if (all.length === 0) return null
    const last = all.at(-1)!
    return `com ${all.length === 1 ? last : `${all.slice(0, -1).join(', ')} e ${last}`}`
  },
  newList: (name: string) => `${name} criou uma Lista`,
  changedList: (name: string) => `${name} mudou uma Lista`,
  rating: ratingText,
  ratingLabel: (n: number) => `nota ${ratingText(n)}`,
  spoiler: SPOILER.show,
  films: (n: number) =>
    `${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`,
  ranked: 'numerada',
  seeEntry: 'Curtir e comentar',
  seeList: 'Ver a Lista',
  more: 'Carregar mais',
  loading: 'Carregando…',
  failed: 'Não deu para trazer mais.',
  retry: 'Tentar de novo',
  end: 'Isso é tudo por enquanto.',
} as const

export const PROFILE_SEARCH = {
  title: 'Encontrar pessoas',
  label: 'Nome ou endereço do Perfil',
  submit: 'Buscar',
  search: 'Buscar pessoas',
  short: 'Digite pelo menos 2 letras do nome.',
  none: (query: string) => `Ninguém com Perfil público se chama “${query}”.`,
  results: 'Perfis encontrados',
  following: 'você segue',
  suggestions: {
    title: 'Das suas Sessões e Casas',
    lead: 'Quem viu filmes com você e tem Perfil público.',
    sessions: (n: number) =>
      `${n.toLocaleString('pt-BR')} ${n === 1 ? 'Sessão' : 'Sessões'} juntos`,
    household: 'da sua Casa',
  },
} as const

/** The words of the Feed's growing list, shared with Resenhas (#1680). */
export const FEED_WORDS = {
  more: FEED.more,
  loading: FEED.loading,
  failed: FEED.failed,
  retry: FEED.retry,
}

export const PROFILE = {
  memberSince: (date: string) => `No Finder desde ${date}`,
  counts: {
    label: 'Em números',
    history: (n: number) => count(n, 'no Histórico', 'no Histórico'),
    lists: (n: number) => count(n, 'Lista', 'Listas'),
    followers: (n: number) => count(n, 'seguidor', 'seguidores'),
    following: (n: number) => `${n.toLocaleString('pt-BR')} seguindo`,
  },
  statsHint: 'Filmes, horas e a Retrospectiva',
  closed: 'Seu Perfil está fechado: só você vê esta página.',
  /** On her own Perfil (#1039): what it is, and where she fills it. */
  own: {
    lead: 'Assim os outros veem você.',
    history: {
      label: 'Seu Histórico',
      hint: 'Cada filme que você viu, e o que achou',
    },
    lists: { label: 'Suas Listas', hint: 'Criar e editar Listas de filmes' },
    /** The follower's view of it (#1683). */
    asFollower: {
      label: FOLLOWER_VIEW.link,
      hint: 'Sem o que só você vê',
    },
    settings: { label: 'Perfil público', hint: 'Abrir ou fechar o Perfil' },
  },
  /** Her Favoritos (#1174): "O Farol de Areia (2012)". */
  favorites: {
    title: 'Favoritos',
    titled: (title: string, year: number | null) =>
      year === null ? title : `${title} (${year})`,
  },
  /** No Lista and nothing in the Histórico to show (#929). */
  nothingYet: 'Nada público no Histórico nem nas Listas ainda.',
  /** A watch on its page (#602, #1743). */
  watch: {
    forgotten: 'não lembra quando',
    rating: ratingText,
    ratingLabel: (n: number) => `nota ${ratingText(n)}`,
    rewatched: 'revisto',
    /** Her "só eu" watch, on her own page (#1044). */
    onlyYou: 'só você',
    spoiler: SPOILER.show,
    reactions: (hearts: number, comments: number) =>
      `${count(hearts, 'curtida', 'curtidas')} · ${count(comments, 'comentário', 'comentários')}`,
  },
  entry: {
    of: 'Histórico de',
    private: 'Só você vê esta vez, e ninguém curte nem comenta.',
  },
  /** An import day's page (#1747). */
  importDay: {
    private:
      'Só você vê este dia: seu Histórico não aparece no Perfil, e ninguém curte nem comenta.',
    /** The ones without a day, by the day they entered. */
    entered: (date: string) => `sem dia, entraram em ${date}`,
  },
} as const

export const PROFILE_SWITCH = {
  title: 'Perfil público',
  lead: 'Seu Perfil mostra seu nome, desde quando você está aqui e o que você deixa público no Histórico e nas Listas. O e-mail e quem estava com você nas Sessões nunca aparecem.',
  on: 'Aberto',
  off: 'Fechado',
  see: 'Ver meu Perfil',
  lists: 'Suas Listas',
  notices: {
    aberto: 'Seu Perfil está aberto: qualquer pessoa com o link o vê.',
    fechado: 'Seu Perfil está fechado: só você o vê.',
    falha: 'Não deu para mudar o Perfil agora. Tente de novo daqui a pouco.',
  },
} as const

// The words of what she watched outside the Diário (#1681, map #1676): the
// Feed's Sessão picks and the page of a film she watched.

export const WATCHED = {
  /** A Sessão's film on the Feed's timeline. */
  pick: {
    /** After "Ana viu": the night of the Sessão. */
    on: (date: string) => `numa Sessão em ${date}`,
    see: 'Curtir e comentar',
  },
  /** A film's facts under its poster: her Nota, or the year. */
  rating: ratingText,
  ratingLabel: (n: number) => `nota ${ratingText(n)}`,
  /** The badge of a mark someone reacted to. */
  reactions: (hearts: number, comments: number) =>
    [
      hearts > 0 && `${hearts} ${hearts === 1 ? 'curtida' : 'curtidas'}`,
      comments > 0 &&
        `${comments} ${comments === 1 ? 'comentário' : 'comentários'}`,
    ]
      .filter(Boolean)
      .join(' e '),
} as const

export const WRITEUPS = {
  tabs: {
    label: 'O que ver em Amigos',
    following: 'Seguindo',
    writeups: 'Resenhas',
  },
  title: 'Resenhas',
  popular: 'Populares da semana',
  recent: 'Recentes',
  empty: {
    title: 'Nenhuma Resenha pública ainda',
    body: 'Quando alguém com Perfil público escreve o que achou de um filme, junto da nota, aparece aqui. Escreva o seu na página do filme, sem marcar “só eu”.',
  },
  end: 'Isso é tudo por enquanto.',
} as const

/** "Mostrar meu Histórico no Perfil" (#1743; the "Já viu" switch of #1681): off, no one else sees her Histórico, imports and
 * Sessões included; the Perfil stays open with her Listas. */
export const SHOW_HISTORY = {
  notices: {
    mostra: 'Seu Histórico aparece no seu Perfil.',
    esconde: 'Só você vê seu Histórico. O Perfil continua aberto.',
  },
} as const

// Remover de Continuar assistindo (#2030): what the removal says, on the home's cards and the film page.

export const REMOVE_CONTINUE = {
  remove: 'Remover de Continuar assistindo',
  done: 'Removido de Continuar assistindo.',
  failed: 'Não foi possível remover. Tente novamente.',
  options: (title: string) => 'Opções: ' + title,
}

// The words of the watch under her Nota on the film page (#1742).

export const FILM_WATCH = {
  title: 'Quando você viu e o que achou',
  day: 'Quando você viu',
  dayHint: 'dd/mm/aaaa; em branco é hoje',
  dayFormat: 'dd/mm/aaaa',
  forgot: 'Não lembro',
  rewatch: 'Já tinha visto antes',
  text: 'O que achou',
  textHint: 'opcional, até 20.000 letras',
  spoiler: 'Tem spoiler',
  onlyMe: 'Só eu',
  onlyMeHint:
    'Marcado, só você vê esta vez no seu Histórico; sem marcar, ela aparece no seu Perfil.',
  save: 'Salvar',
  saving: 'Salvando…',
} as const

// The words of the Histórico (#1743, map #1740): `/historico` and the Perfil's section.

const watches = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'vez' : 'vezes'}`

/** Where each import comes from, by its source kind. */
const IMPORTS: Readonly<Record<string, string>> = {
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  imdb: 'IMDb',
  simkl: 'Simkl',
  tvtime: 'TV Time',
  csv: 'CSV',
  netflix: 'Netflix',
}

export const WATCH_HISTORY = {
  title: 'Histórico',
  lead: 'Cada vez que você viu um filme, de onde quer que tenha vindo: as notas daqui, as Sessões e o que você importou.',
  /** How to add one: a Nota on the film's page. */
  register: 'Para registrar um filme, dê a nota na página dele.',
  search: 'Buscar um filme',
  count: watches,
  empty: {
    title: 'Nada no Histórico ainda',
    body: 'Dê nota a um filme que você viu, ou traga seu histórico do Letterboxd ou do Trakt.',
  },
  /** The Perfil's section. */
  section: {
    title: 'Histórico',
    /** On her own Perfil with the switch off. */
    off: 'Só você vê seu Histórico. Mude em Perfil público.',
  },
  forgotten: 'não lembra quando',
  on: (date: string) => date,
  source: (kind: string) => {
    if (kind === 'app') return 'no Finder'
    if (kind === 'session') return 'numa Sessão'
    const name = IMPORTS[kind]
    return name === undefined ? 'de um import' : `pelo ${name}`
  },
  rating: ratingText,
  ratingLabel: (n: number) => `nota ${ratingText(n)}`,
  rewatch: 'revisto',
  onlyYou: 'só você',
  hidden: 'oculto',
  spoiler: SPOILER.show,
  /** An import's watch, on her own Histórico. */
  readOnly: (kind: string) => {
    const name = IMPORTS[kind]
    return name === undefined
      ? 'Veio de um import: mude lá.'
      : `Veio do ${name}: mude lá.`
  },
  edit: {
    open: 'Editar',
    title: (film: string) => `Editar ${film}`,
    day: FILM_WATCH.day,
    dayHint: 'dd/mm/aaaa; em branco fica como está',
    dayFormat: FILM_WATCH.dayFormat,
    forgot: FILM_WATCH.forgot,
    rating: 'Sua nota',
    noRating: 'Sem nota',
    rewatch: FILM_WATCH.rewatch,
    text: FILM_WATCH.text,
    textHint: FILM_WATCH.textHint,
    spoiler: FILM_WATCH.spoiler,
    onlyMe: FILM_WATCH.onlyMe,
    onlyMeHint:
      'Marcado, só você vê esta vez; sem marcar, ela aparece no seu Perfil.',
    /** A Sessão's watch (map #1740). */
    sessionHint:
      'Marcado, só você vê esta Sessão no seu Histórico, e seu nome sai do "com quem" dos outros.',
    /** A watch her connected Trakt gave (#1745). */
    traktHint: 'O dia e a nota mudam também no seu Trakt.',
    save: FILM_WATCH.save,
    saving: FILM_WATCH.saving,
  },
  remove: {
    open: 'Apagar',
    confirm: 'Apagar esta vez do Histórico? A nota dela sai junto.',
    confirmTrakt:
      'Apagar esta vez do Histórico e do seu Trakt? A nota dela sai junto.',
    button: 'Sim, apagar',
    pending: 'Apagando…',
  },
  notices: {
    editado: 'Pronto: mudou.',
    apagado: 'Apagado do Histórico.',
  },
  /** The change stayed here but did not reach Trakt (#1745). */
  warnings: {
    trakt:
      'A mudança ficou no Finder, mas não chegou ao Trakt. Ela continua valendo aqui.',
    reconectar:
      'A mudança ficou no Finder, mas o Trakt recusou a conexão. Reconecte o Trakt em Importar para voltar a enviar.',
  },
  refusals: {
    pedido: 'Confira o dia: ele precisa existir e não pode ser depois de hoje.',
    alvo: 'Essa vez não está mais no seu Histórico.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Algo deu errado do nosso lado. Tente de novo mais tarde.',
  },
  pages: {
    more: 'Mais do Histórico',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais do Histórico.',
    retry: 'Tentar de novo',
  },
} as const
