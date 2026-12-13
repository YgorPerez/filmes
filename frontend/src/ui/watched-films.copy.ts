// The words of what she watched outside the Diário (#1681, map #1676): the
// Feed's Sessão picks and "Também viram", the Perfil's "Já viu" and Meu
// gosto's switch.

import { ratingText } from './ds/nota'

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
