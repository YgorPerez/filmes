import { SPOILER } from './diary-text'
import { ratingText } from './ds/nota'
import { FOLLOWER_VIEW } from './tab-of'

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
      `Você segue ${name}. As entradas públicas do Diário e as Listas públicas de ${name} aparecem no seu Feed.`,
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
        'Quem seguir seu Perfil aparece aqui. Um Diário público ajuda a ser encontrado.',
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
  lead: 'O que as pessoas que você segue deixam público no Diário e nas Listas.',
  empty: {
    title: 'Seu Feed está vazio',
    body: 'Busque alguém pelo nome, ou abra o link do Perfil da pessoa, e escolha Seguir. As entradas públicas do Diário e as Listas públicas de quem você segue aparecem aqui.',
  },
  watched: (name: string) => `${name} viu`,
  rewatched: (name: string) => `${name} reviu`,
  /** The day she watched, after "viu" (#1108). */
  on: (date: string) => `em ${date}`,
  forgot: 'não lembra quando',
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

/** "1 entrada", "3 entradas". */
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const PROFILE = {
  memberSince: (date: string) => `No filmes desde ${date}`,
  counts: {
    label: 'Em números',
    diary: (n: number) => count(n, 'no Diário', 'no Diário'),
    lists: (n: number) => count(n, 'Lista', 'Listas'),
    followers: (n: number) => count(n, 'seguidor', 'seguidores'),
    following: (n: number) => `${n.toLocaleString('pt-BR')} seguindo`,
  },
  statsHint: 'Filmes, horas e a Retrospectiva',
  closed: 'Seu Perfil está fechado: só você vê esta página.',
  /** On her own Perfil (#1039): what it is, and where she fills it. */
  own: {
    lead: 'Assim os outros veem você.',
    diary: { label: 'Seu Diário', hint: 'Registrar um filme que você viu' },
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
  /** No Lista and no Diário entry to show (#929). */
  nothingYet: 'Nada público no Diário nem nas Listas ainda.',
  diary: {
    title: 'Diário',
    forgotten: 'não lembra quando',
    rating: ratingText,
    ratingLabel: (n: number) => `nota ${ratingText(n)}`,
    rewatched: 'revisto',
    /** Her private entry, on her own Perfil (#1044). */
    onlyYou: 'só você',
    spoiler: SPOILER.show,
    /** The next page of the Diário (#895). */
    pages: {
      more: 'Mais do Diário',
      loading: 'Carregando…',
      failed: 'Não deu para trazer mais do Diário.',
      retry: 'Tentar de novo',
    },
    reactions: (hearts: number, comments: number) =>
      `${count(hearts, 'curtida', 'curtidas')} · ${count(comments, 'comentário', 'comentários')}`,
  },
  entry: {
    of: 'Diário de',
    private: 'Entrada privada. Só você a vê, e ninguém curte nem comenta.',
  },
} as const

export const PROFILE_SWITCH = {
  title: 'Perfil público',
  lead: 'Seu Perfil mostra seu nome, desde quando você está aqui e o que você deixa público no Diário e nas Listas. O e-mail e quem estava com você nas Sessões nunca aparecem.',
  on: 'Aberto',
  off: 'Fechado',
  switchLabel: 'Perfil público',
  see: 'Ver meu Perfil',
  lists: 'Suas Listas',
  notices: {
    aberto: 'Seu Perfil está aberto: qualquer pessoa com o link o vê.',
    fechado: 'Seu Perfil está fechado: só você o vê.',
    falha: 'Não deu para mudar o Perfil agora. Tente de novo daqui a pouco.',
  },
} as const

// The words of what she watched outside the Diário (#1681, map #1676): the
// Feed's Sessão picks and "Também viram", the Perfil's "Já viu" and Meu
// gosto's switch.

const films = (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`

export const WATCHED = {
  /** Under the Feed's timeline: what they watched without a day. */
  alsoWatched: {
    title: 'Também viram',
    lead: 'O que as pessoas que você segue viram, sem data.',
    /** Under her row, to her Perfil. */
    more: (name: string, n: number) => `${name} viu mais ${films(n)}`,
  },
  /** A Sessão's film on the Feed's timeline. */
  pick: {
    /** After "Ana viu": the night of the Sessão. */
    on: (date: string) => `numa Sessão em ${date}`,
    see: 'Curtir e comentar',
  },
  /** The Perfil's section. */
  section: {
    title: 'Já viu',
    count: (n: number) => films(n),
    /** On her own Perfil with the switch off. */
    off: 'Você mostra só o Diário e as Listas. Mude em Perfil público.',
    pages: {
      more: 'Mais filmes',
      loading: 'Carregando…',
      failed: 'Não deu para trazer mais filmes.',
      retry: 'Tentar de novo',
    },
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

export const SHOW_WATCHED = {
  label: 'Mostrar a quem me segue tudo que eu vi',
  lead: 'Ligado, seu Perfil e o Feed de quem segue você mostram cada filme que você viu, com a sua nota: os imports, as notas, os filmes das Sessões. Desligado, só o Diário e as Listas.',
  notices: {
    mostra: 'Quem segue você vê tudo que você viu.',
    esconde: 'Quem segue você vê só o Diário e as Listas.',
  },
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
    body: 'Quando alguém com Perfil público escreve uma Resenha no Diário, ela aparece aqui. Escreva a sua no Diário e deixe a entrada pública.',
  },
  end: 'Isso é tudo por enquanto.',
} as const
