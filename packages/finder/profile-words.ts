// The Perfil (#2984, map #2937 D31 and D33) as the site, the phone and the TV say it: her Favoritos and where she picks
// them, the way to the whole Diário, and the ⋯ of someone else's.

import { shortDate } from './dates.ts'
import { plural } from './personal-words.ts'

export const PROFILE_WORDS = {
  since: (day: string) => `No Finder desde ${shortDate(day)}`,
  closed: 'Seu Perfil está fechado: só você vê esta página.',
  /** Her numbers, each opening what it counts. */
  counts: {
    label: 'Em números',
    watched: (n: number) => plural(n, 'filme', 'filmes'),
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
    pickHint: 'Até 4 filmes, no alto do seu Perfil',
    lead: 'Até 4 filmes, na sua ordem. Quem vê seu Perfil vê os seus Favoritos.',
    full: 'Já são 4 Favoritos: tire um para pôr outro.',
    up: (title: string) => `Subir ${title}`,
    down: (title: string) => `Descer ${title}`,
    remove: (title: string) => `Tirar ${title} dos Favoritos`,
    removeShort: 'Tirar',
    upShort: 'Subir',
    downShort: 'Descer',
    add: 'Acrescentar um filme',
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
  /** Nothing in the Diário nor in the Listas that who looks may see. */
  nothingYet: 'Nada público no Diário nem nas Listas ainda.',
  asFollower: {
    label: 'Como os outros me veem',
    hint: 'Sem o que só você vê',
  },
  more: (name: string) => `Mais sobre ${name}`,
} as const

/** How many of the latest of the Diário a Perfil shows: two lines of three posters on a phone, one line where it is
 * wide. */
export const LATEST = 6

/** How many Listas a Perfil shows before "Ver as 12 Listas". */
export const LISTS_OPEN = 4

/** The most Favoritos she has, as the engine's `FAVORITES_MAX`. */
export const FAVORITES_MAX = 4

export const titled = (title: string, year: number | null) =>
  year === null ? title : `${title} (${year})`

/** "18 nov", or "18 nov 2025" in another year than `today`'s: the day under one of the latest, which no month groups. */
export const latestDay = (day: string, today: string | null | undefined) =>
  shortDate(day, today ? Number(today.slice(0, 4)) : undefined)
