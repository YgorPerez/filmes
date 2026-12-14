// The words of Seguir and the Feed (#599): the button on `/u/<handle>`, the
// lists of who follows a Perfil and whom it follows, and `/feed`.

import { SPOILER } from './kit/spoiler-fold.copy'
import { ratingText } from './ds/nota'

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
  /** Who watched a Sessão's film with her (#1746): "com você, Caio e mais
   * 2 pessoas". */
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
