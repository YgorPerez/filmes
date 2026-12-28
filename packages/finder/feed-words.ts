// The Feed's words (ADR 0017): what a Feed item says, next to its contract (`FeedItemView` in social-views.ts), so the
// site, the phone and the TV say it the same. Only words here: the web's entry chunk imports it.

import { plural } from './words.ts'

/** Where an import came from, by its source kind. */
const SOURCES: Readonly<Record<string, string>> = {
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  imdb: 'IMDb',
  simkl: 'Simkl',
  myanimelist: 'MyAnimeList',
  kitsu: 'Kitsu',
  anilist: 'AniList',
  tvtime: 'TV Time',
  csv: 'CSV',
  netflix: 'Netflix',
}

/** The first day beside the last, without the month and the year they share: "16", "28 nov", "30 dez 2025". */
const since = (from: string, to: string) => {
  const [day, month, year] = from.split(' ')
  const [, lastMonth, lastYear] = to.split(' ')
  if (year !== lastYear) return from
  return month === lastMonth ? day : `${day} ${month}`
}

/** Amigos with nothing in it, a tab each. */
export const FEED_EMPTY = {
  feed: {
    title: 'Seu Feed está vazio',
    body: 'Use Adicionar para achar alguém e seguir. O que quem você segue viu e as Listas públicas dela aparecem aqui.',
  },
  writeups: {
    title: 'Nenhuma Resenha pública ainda',
    body: 'Quando alguém com Perfil público escreve o que achou de um título, aparece aqui. Escreva o seu na página do título, sem marcar “só eu”.',
  },
} as const

export const FEED_ITEM = {
  /** "Ana viu", or "Ana reviu" for a Reprise. */
  watched: (name: string, rewatched = false) =>
    `${name} ${rewatched ? 'reviu' : 'viu'}`,
  /** A block (#2960): "Ana viu 12 filmes". */
  watchedMany: (name: string, n: number) =>
    `${name} viu ${plural(n, 'título', 'títulos')}`,
  /** "Ana criou uma Lista", "Ana mudou uma Lista". */
  list: (name: string, created: boolean) =>
    `${name} ${created ? 'criou' : 'mudou'} uma Lista`,
  sources: SOURCES,
  otherSource: 'import',
  /** When a block's films were watched and the import they came from (`source`), its first and last day as `shortDate`
   * writes them: "em 20 nov 2026 pelo Letterboxd", "de 16 a 20 nov 2026", "sem dia, pelo Trakt". */
  when: (from: string | null, to: string | null, source: string | null) => {
    if (from === null || to === null)
      return source === null
        ? FEED_ITEM.forgot
        : `sem dia, ${FEED_ITEM.via(source)}`
    const days = from === to ? `em ${to}` : `de ${since(from, to)} a ${to}`
    return source === null ? days : `${days} ${FEED_ITEM.via(source)}`
  },
  forgot: 'não lembra quando',
  /** Over what an admin hid. */
  hidden: (on: string, reason: string) =>
    `Oculto pela moderação em ${on}${reason ? `: ${reason}` : ''}. Só quem escreveu e os admins veem.`,
  /** The last tile of a block's row: "+8", and what it opens. */
  more: (n: number) => `+${n.toLocaleString('pt-BR')}`,
  seeAll: (n: number) => `Ver os ${plural(n, 'título', 'títulos')}`,
  heart: 'Curtir',
  comment: 'Comentar',
  /** The heart and the balloon to a screen reader: "Curtir, 2 curtidas". */
  hearts: (n: number) => plural(n, 'curtida', 'curtidas'),
  comments: (n: number) => plural(n, 'comentário', 'comentários'),
  /** Where an import came from, after its day: "pelo Letterboxd". */
  via: (kind: string) => `pelo ${SOURCES[kind] ?? 'import'}`,
  /** Who watched a Sessão's film with her (#1746): "com você, Caio e mais 2 pessoas"; `null` for nobody. */
  with: (names: readonly string[], you: boolean, others: number) => {
    const all = [
      ...(you ? ['você'] : []),
      ...names,
      ...(others > 0 ? [`mais ${plural(others, 'pessoa', 'pessoas')}`] : []),
    ]
    const last = all.at(-1)
    if (last === undefined) return null
    return `com ${all.length === 1 ? last : `${all.slice(0, -1).join(', ')} e ${last}`}`
  },
  films: (n: number) => plural(n, 'título', 'títulos'),
  ranked: 'numerada',
} as const

/** The posters a block's row shows, and how many more it opens: every film while they fit in `BLOCK_ROW`, else one place
 * goes to the "+8". */
export const BLOCK_ROW = 5

export const blockRow = <T>(films: number, watches: readonly T[]) => {
  const shown =
    films > watches.length ? watches.slice(0, BLOCK_ROW - 1) : watches
  return { shown, rest: films - shown.length }
}
