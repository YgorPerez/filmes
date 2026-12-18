// The Entrada pessoal of the Android phone (#2102): what `/api/pessoal/*` answers, and the client the phone's screens
// read it through. The native module keeps the tokens; this only sees the code to confirm and the JSON.

import { statsOf } from './personal-stats.ts'
import { MONTHS, plural } from './personal-words.ts'
import type {
  FeedItemView,
  FeedView,
  FilmListView,
  HistoryView,
  HistoryWatchView,
  ListPageView,
  ListsView,
  ProfileFollow,
  ProfileView,
  WatchView,
  WriteupView,
  WriteupsView,
} from './social-views.ts'

export type {
  FeedItemView,
  FeedView,
  FilmListView,
  HistoryView,
  HistoryWatchView,
  ListPageView,
  ListsView,
  ProfileFollow,
  ProfileView,
  WatchView,
  WriteupView,
  WriteupsView,
} from './social-views.ts'

/** A Perfil as the phone opens it: the site's, and whether she follows it. */
export type PersonalProfile = ProfileView & ProfileFollow

export type PersonalPairing = { code: string; url: string }

/** Where the sign-in stands after the browser: `done` once she confirmed. */
export type PersonalPoll = 'pending' | 'done' | 'expired' | 'denied'

type Request = (
  action: 'conta',
  body: Record<string, unknown>,
) => Promise<unknown>

const POLLS: readonly PersonalPoll[] = ['pending', 'done', 'expired', 'denied']

/** A page with `items` and `next`, or the error. */
function pageOf<T extends { items: readonly unknown[]; next: string | null }>(
  value: unknown,
  what: string,
): T {
  const page = value as T
  if (
    !page ||
    !Array.isArray(page.items) ||
    (page.next !== null && typeof page.next !== 'string')
  )
    throw new Error(`Invalid ${what} response`)
  return page
}

function historyOf(value: unknown): HistoryView {
  const page = pageOf<HistoryView>(value, 'history')
  if (typeof page.total !== 'number')
    throw new Error('Invalid history response')
  return page
}

function listsOf(value: unknown): ListsView {
  const lists = value as ListsView
  if (!lists || typeof lists.person !== 'string' || !Array.isArray(lists.lists))
    throw new Error('Invalid lists response')
  return lists
}

function listOf(value: unknown): ListPageView {
  const page = value as ListPageView
  if (
    !page?.list ||
    typeof page.list.title !== 'string' ||
    !Array.isArray(page.list.items) ||
    !page.covers
  )
    throw new Error('Invalid list response')
  return page
}

function profileOf(value: unknown): PersonalProfile {
  const page = value as PersonalProfile
  if (
    !page?.profile ||
    typeof page.profile.handle !== 'string' ||
    !page.profile.counts ||
    !Array.isArray(page.lists) ||
    !Array.isArray(page.favorites) ||
    page.follow === undefined
  )
    throw new Error('Invalid profile response')
  return page
}

const read = (
  path: string,
  query: Record<string, string | null | undefined>,
) => {
  const given = Object.fromEntries(
    Object.entries(query).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  )
  return {
    op: 'ler',
    path,
    ...(Object.keys(given).length > 0 && { query: given }),
  }
}

export function personalClient(request: Request) {
  const ask = (
    path: string,
    query: Record<string, string | null | undefined> = {},
  ) => request('conta', read(path, query))
  const act = (path: string, body: Record<string, unknown>) =>
    request('conta', { op: 'agir', path, body })
  return {
    async signedIn(this: void) {
      const { signedIn } = (await request('conta', { op: 'estado' })) as {
        signedIn?: boolean
      }
      return signedIn === true
    },
    async start(this: void): Promise<PersonalPairing> {
      const { code, url } = (await request('conta', {
        op: 'entrar',
      })) as PersonalPairing
      if (typeof code !== 'string' || typeof url !== 'string')
        throw new Error('Invalid sign-in response')
      return { code, url }
    },
    async poll(this: void): Promise<PersonalPoll> {
      const { status } = (await request('conta', { op: 'confirmar' })) as {
        status?: PersonalPoll
      }
      return status && POLLS.includes(status) ? status : 'expired'
    },
    /** Her Perfil, or with `of` the one at that handle, as the site shows it
     * to her; `asFollower`: hers as her followers see it. */
    async profile(this: void, of?: string, asFollower = false) {
      return profileOf(
        await ask('perfil', { de: of, como: asFollower ? 'seguidor' : null }),
      )
    },
    /** A page of her Histórico, or with `of` of that Perfil's. */
    async history(this: void, before?: string | null, of?: string) {
      return historyOf(await ask('historico', { antes: before, de: of }))
    },
    /** Her Estatísticas of a year, or of all time without one (#2113). */
    async stats(this: void, year?: number | null) {
      return statsOf(
        await ask('estatisticas', { ano: year ? String(year) : null }),
      )
    },
    async lists(this: void) {
      return listsOf(await ask('listas'))
    },
    /** Her Lista `id`, or with `of` that Perfil's. */
    async list(this: void, id: string, of?: string) {
      return listOf(await ask('lista', { id, de: of }))
    },
    async feed(this: void, before?: string | null) {
      return pageOf<FeedView>(await ask('feed', { antes: before }), 'feed')
    },
    async writeups(this: void, before?: string | null) {
      return pageOf<WriteupsView>(
        await ask('resenhas', { antes: before }),
        'writeups',
      )
    },
    /** Seguir (`on`) or Deixar de seguir the Perfil at `handle`. */
    async follow(this: void, handle: string, on: boolean) {
      await act('seguir', { handle, on })
    },
    /** Curtir (`on`) an item by its `target`, or take the Curtida back. */
    async heart(this: void, target: string, on: boolean) {
      await act('curtir', { target, on })
    },
    async signOut(this: void) {
      await request('conta', { op: 'sair' })
    },
  }
}

export type PersonalClient = ReturnType<typeof personalClient>

const SOURCES: Readonly<Record<string, string>> = {
  app: 'Finder',
  session: 'Sessão',
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  imdb: 'IMDb',
  simkl: 'Simkl',
  tvtime: 'TV Time',
  csv: 'CSV',
  netflix: 'Netflix',
}

/** "20/11/2026", as the site writes a day. */
export const dayText = (day: string) => {
  const [year, month, date] = day.split('-')
  return `${date}/${month}/${year}`
}

/** The line under a watch's title: the day, the Nota, Reprise, where from
 * and "só você", in the site's words. */
export function watchDetails(watch: WatchView & Partial<HistoryWatchView>) {
  return [
    watch.day ? dayText(watch.day) : 'Não lembro o dia',
    watch.rating !== null && `Nota ${watch.rating}`,
    watch.rewatch && 'Reprise',
    SOURCES[watch.source.kind],
    watch.visibility === 'private' && 'Só você',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "No Finder desde novembro de 2026", as her Perfil says it. */
export function memberSince(day: string) {
  const [year, month] = day.split('-')
  const name = MONTHS[Number(month) - 1]
  return name ? `No Finder desde ${name} de ${year}` : ''
}

/** The counts as a Perfil's header shows them, singular or plural. */
export function profileCounts({
  counts,
}: Pick<ProfileView['profile'], 'counts'>) {
  return [
    plural(counts.history, 'vez no Histórico', 'vezes no Histórico'),
    plural(counts.lists, 'Lista', 'Listas'),
    plural(counts.followers, 'seguidor', 'seguidores'),
    `seguindo ${counts.following}`,
  ]
}

/** The line under a Lista's title, in the site's words: how many films,
 * "numerada", "privada" and "oculta". */
export function listDetails(list: FilmListView) {
  return [
    plural(list.items.length, 'filme', 'filmes'),
    list.ranked && 'numerada',
    list.visibility === 'private' && 'privada',
    list.hidden && 'oculta pela moderação',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The heading and the empty line of Listas: hers (`null`), or the ones she
 * sees of another Perfil. */
export function listsWords(owner: string | null) {
  return owner === null
    ? {
        heading: 'Listas',
        empty: 'Você ainda não tem nenhuma Lista. Crie as suas no site.',
      }
    : {
        heading: `Listas de ${owner}`,
        empty: `${owner} não tem nenhuma Lista que você possa ver.`,
      }
}

/** The Seguir button of a Perfil, in the site's words; null on her own. */
export function followWords(name: string, follow: ProfileFollow['follow']) {
  if (follow === null) return null
  return follow.following
    ? { state: `Você segue ${name}.`, action: 'Deixar de seguir' }
    : { state: null, action: 'Seguir' }
}

/** The Curtir button of an item, in the site's words. */
export const heartWords = (hearted: boolean) => (hearted ? 'Curtiu' : 'Curtir')

/** The pages read so far, with the next one appended: its `next` and the
 * rest of it (a history's `total`). */
export function appendPage<
  P extends { items: readonly unknown[]; next: string | null },
>(shown: P | null, page: P): P {
  return shown ? { ...page, items: [...shown.items, ...page.items] } : page
}

/** "com você, Caio e mais 2 pessoas", as the site's Feed says who watched
 * with her; `null` for nobody. */
export function companyText({
  named,
  you,
  others,
}: Extract<FeedItemView, { kind: 'session' }>['with']) {
  const all = [
    ...(you ? ['você'] : []),
    ...named.map((person) => person.name),
    ...(others > 0 ? [`mais ${plural(others, 'pessoa', 'pessoas')}`] : []),
  ]
  const last = all.at(-1)
  if (last === undefined) return null
  return `com ${all.length === 1 ? last : `${all.slice(0, -1).join(', ')} e ${last}`}`
}

/** The line that opens a Feed item, in the site's words: "Ana viu", "Ana
 * reviu", "Ana viu 3 filmes", "Ana criou uma Lista", "Ana mudou uma Lista". */
export function feedHeadline(item: FeedItemView) {
  const name = item.person.name
  switch (item.kind) {
    case 'imports':
      return `${name} viu ${plural(item.watches.length, 'filme', 'filmes')}`
    case 'list':
      return `${name} ${item.list.created ? 'criou' : 'mudou'} uma Lista`
    default:
      return `${name} ${item.watch.rewatch ? 'reviu' : 'viu'}`
  }
}

/** The Curtidas and comments of an item, when it has any. */
function countsText(counts: FeedItemView['counts']) {
  return [
    counts && counts.hearts > 0 && plural(counts.hearts, 'Curtida', 'Curtidas'),
    counts &&
      counts.comments > 0 &&
      plural(counts.comments, 'comentário', 'comentários'),
  ]
}

/** The line under a Feed item's headline: the day, where from, with whom,
 * or what the Lista has, and its Curtidas. */
export function feedDetails(item: FeedItemView) {
  return [...itemDetails(item), ...countsText(item.counts)]
    .filter(Boolean)
    .join(' · ')
}

function itemDetails(item: FeedItemView) {
  switch (item.kind) {
    case 'imports':
      return [
        item.day ? dayText(item.day) : 'Não lembra quando',
        `pelo ${SOURCES[item.source.kind] ?? 'import'}`,
      ]
    case 'list':
      return [
        item.list.title,
        plural(item.list.films, 'filme', 'filmes'),
        item.list.ranked && 'numerada',
      ]
    case 'session':
      return [
        item.watch.day
          ? `Numa Sessão em ${dayText(item.watch.day)}`
          : 'Numa Sessão',
        companyText(item.with),
        item.watch.rating !== null && `Nota ${item.watch.rating}`,
      ]
    case 'watch':
      return [watchDetails(item.watch)]
  }
}

/** The line under a Resenha's title: who, the day, the Nota, Reprise and
 * the Curtidas and comments. */
export function writeupDetails(writeup: WriteupView) {
  const { watch } = writeup
  return [
    writeup.person.name,
    watch.day ? dayText(watch.day) : 'Não lembra quando',
    watch.rating !== null && `Nota ${watch.rating}`,
    watch.rewatch && 'Reprise',
    ...countsText(writeup.counts),
  ]
    .filter(Boolean)
    .join(' · ')
}
