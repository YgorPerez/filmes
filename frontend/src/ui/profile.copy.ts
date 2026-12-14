// The words of the Perfil (#594): `/u/<handle>` and Meu gosto's switch.

import { SPOILER } from './kit/spoiler-fold.copy'
import { ratingText } from './ds/nota'
import { FOLLOWER_VIEW } from './follower-view-bar.copy'

/** "1 entrada", "3 entradas". */
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const PROFILE = {
  memberSince: (date: string) => `No filmes desde ${date}`,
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
  switchLabel: 'Perfil público',
  see: 'Ver meu Perfil',
  lists: 'Suas Listas',
  notices: {
    aberto: 'Seu Perfil está aberto: qualquer pessoa com o link o vê.',
    fechado: 'Seu Perfil está fechado: só você o vê.',
    falha: 'Não deu para mudar o Perfil agora. Tente de novo daqui a pouco.',
  },
} as const

/** "Mostrar meu Histórico no Perfil" (#1743; the "Já viu" switch of #1681):
 * off, no one else sees her Histórico, imports and Sessões included; the
 * Perfil stays open with her Listas. */
export const SHOW_HISTORY = {
  label: 'Mostrar meu Histórico no Perfil',
  lead: 'Ligado, seu Perfil e o Feed de quem segue você mostram cada filme que você viu, com a sua nota: as notas daqui, as Sessões e o que você importou (menos o que você marcar como "só eu"). Desligado, só você vê seu Histórico; o Perfil continua aberto, com as Listas.',
  notices: {
    mostra: 'Seu Histórico aparece no seu Perfil.',
    esconde: 'Só você vê seu Histórico. O Perfil continua aberto.',
  },
} as const
