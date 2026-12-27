// The Perfil (#2984, map #2937 D31 and D33) as the site, the phone and the TV say it: her Favoritos and where she picks
// them, the way to the whole Diário, and the ⋯ of someone else's.

import { shortDate } from './dates.ts'
import { plural } from './words.ts'

export const PROFILE_WORDS = {
  since: (day: string) => `No Finder desde ${shortDate(day)}`,
  closed: 'Seu Perfil está fechado para os outros.',
  /** Her numbers, each opening what it counts. */
  counts: {
    label: 'Em números',
    watched: (n: number) => plural(n, 'título', 'títulos'),
    lists: (n: number) => plural(n, 'Lista', 'Listas'),
    followers: (n: number) => plural(n, 'seguidor', 'seguidores'),
    following: (n: number) => `${n.toLocaleString('pt-BR')} seguindo`,
  },
  favorites: {
    title: 'Favoritos',
    edit: 'Editar',
    editLabel: 'Editar Favoritos',
    /** Her own Perfil with none yet. */
    pick: 'Escolher seus Favoritos',
    pickHint: 'Até 4 títulos, no alto do seu Perfil',
    lead: 'Até 4 filmes, séries ou animes, na sua ordem. Quem vê seu Perfil vê os seus Favoritos.',
    places: 'Seus quatro lugares',
    /** A free place, by its number. */
    free: (n: number) => `Lugar ${n}, livre`,
    /** A filled one: a tap offers to take it out or move it. */
    filled: (title: string, n: number) => `${title}, lugar ${n}`,
    put: (title: string) => `Pôr ${title} nos Favoritos`,
    remove: (title: string) => `Tirar ${title}`,
    earlier: 'Mover para antes',
    later: 'Mover para depois',
    /** With the four taken: her answer is the one that leaves. */
    whoLeaves: (title: string) => `Quem sai para ${title} entrar?`,
    added: (title: string) => `${title} entrou nos Favoritos.`,
    swapped: (title: string, gone: string) =>
      `${title} entrou no lugar de ${gone}.`,
    removed: (title: string) => `${title} saiu dos Favoritos.`,
    moved: (title: string) => `${title} mudou de lugar.`,
    undo: 'Desfazer',
    failed: 'Não deu para salvar os Favoritos. Tente de novo.',
    search: 'Buscar um título',
    /** The heading of the titles offered, by where they come from. */
    offered: {
      ratings: 'Suas maiores notas',
      votes: 'Os mais votados',
      search: 'Encontrados',
    },
    none: 'Nenhum título com esse nome.',
    unread: 'Os títulos não abriram.',
    more: 'Mais títulos',
    moreFailed: 'Não deu para trazer mais títulos.',
    loading: 'Trazendo mais títulos…',
  },
  /** Her Listas past the first `LISTS_OPEN`. */
  allLists: (n: number) => `Ver as ${n.toLocaleString('pt-BR')} Listas`,
  diary: {
    title: 'Diário',
    all: 'Ver tudo',
    allLabel: 'Ver tudo do Diário',
    of: (name: string) => `Diário de ${name}`,
    empty: 'Nada público no Diário ainda.',
  },
  /** The séries she put aside (#4190), on her own Perfil and on someone else's. */
  aside: {
    paused: () => 'Séries pausadas',
    left: (own: boolean) => (own ? 'Séries que larguei' : 'Séries que largou'),
    all: (n: number) => `Ver as ${n.toLocaleString('pt-BR')} séries`,
  },
  /** Nothing in the Diário nor in the Listas that who looks may see. */
  nothingYet: 'Nada público no Diário nem nas Listas ainda.',
  asFollower: {
    label: 'Como os outros me veem',
    hint: 'Sem o que é privado',
  },
  more: (name: string) => `Mais sobre ${name}`,
} as const

/** How many of the latest of the Diário a Perfil shows: two lines of three posters on a phone, one line where it is
 * wide. */
export const LATEST = 6

/** How many Listas a Perfil shows before "Ver as 12 Listas". */
export const LISTS_OPEN = 4

/** How many séries of each kind she put aside a Perfil shows before "Ver as 12 séries". */
export const ASIDE_OPEN = 4

/** The most Favoritos she has, as the engine's `FAVORITES_MAX`. */
export const FAVORITES_MAX = 4

export const titled = (title: string, year: number | null) =>
  year === null ? title : `${title} (${year})`

/** "18 nov", or "18 nov 2025" in another year than `today`'s: the day under one of the latest, which no month groups. */
export const latestDay = (day: string, today: string | null | undefined) =>
  shortDate(day, today ? Number(today.slice(0, 4)) : undefined)
