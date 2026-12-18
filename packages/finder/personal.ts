// The Entrada pessoal of the Android phone (#2102): what `/api/pessoal/*` answers, and the client the phone's screens
// read it through. The native module keeps the tokens; this only sees the code to confirm and the JSON.

import { statsOf } from './personal-stats.ts'
import { MONTHS, plural } from './personal-words.ts'

/** One time she watched a title, as her Histórico shows it to her. */
export type PersonalWatch = {
  film: string
  title: string
  year: number | null
  kind: 'film' | 'show'
  /** The day she watched it; `null` for "não lembro". */
  day: string | null
  rating: number | null
  text: string | null
  spoiler: boolean
  rewatch: boolean
  /** "Só você": one of its Fatos is hers alone. */
  private: boolean
  /** Where it came from: `app`, `session`, `letterboxd`, `trakt`… */
  source: string
}

export type PersonalHistory = {
  items: PersonalWatch[]
  total: number
  /** The cursor of the next page; `null` on the last. */
  next: string | null
}

export type PersonalProfile = {
  person: string
  name: string
  memberSince: string
  public: boolean
  showHistory: boolean
  counts: {
    lists: number
    followers: number
    following: number
    watched: number
    history: number
  }
  favorites: { film: string; title: string; year: number | null }[]
}

/** A Lista in her Listas, as the site's "Suas Listas" lists it. */
export type PersonalListSummary = {
  id: string
  owner: string
  title: string
  description: string | null
  ranked: boolean
  /** Only its owner sees it. */
  private: boolean
  /** An admin hid it: only its owner and the admins see it. */
  hidden: boolean
  editedOn: string
  /** How many films it has. */
  films: number
}

/** The Listas of one Perfil she may see: all of hers, the public ones of others. */
export type PersonalLists = { person: string; lists: PersonalListSummary[] }

/** A film on a Lista, with the note its owner wrote. */
export type PersonalListItem = {
  film: string
  title: string
  year: number | null
  note: string | null
}

/** One Lista, opened. */
export type PersonalList = PersonalListSummary & { items: PersonalListItem[] }

/** Someone she follows, or who wrote a Resenha: the handle and the name, nothing else. */
export type PersonalPerson = { handle: string; name: string }

/** One time someone she follows watched a title, as the Feed shows it. */
export type PersonalFeedWatch = Omit<PersonalWatch, 'private'>

/** One item of her Feed (Seguindo, #2111), as the site's Feed has it. */
export type PersonalFeedItem =
  | {
      kind: 'watch'
      at: string
      person: PersonalPerson
      watch: PersonalFeedWatch
    }
  | {
      kind: 'imports'
      at: string
      person: PersonalPerson
      /** `letterboxd`, `trakt`… */
      source: string
      /** `null` for "não lembro". */
      day: string | null
      watches: PersonalFeedWatch[]
    }
  | {
      kind: 'list'
      at: string
      person: PersonalPerson
      list: {
        title: string
        description: string | null
        ranked: boolean
        /** Not changed since the day it was made. */
        created: boolean
        films: number
        preview: { film: string; title: string; year: number | null }[]
      }
    }
  | {
      kind: 'session'
      at: string
      person: PersonalPerson
      watch: PersonalFeedWatch
      /** Who watched it with her, as the engine lets the viewer know. */
      with: { named: string[]; you: boolean; others: number }
    }

export type PersonalFeed = { items: PersonalFeedItem[]; next: string | null }

/** A public Resenha, as the Resenhas tab of Amigos shows it. */
export type PersonalWriteup = {
  at: string
  person: PersonalPerson
  film: string
  title: string
  year: number | null
  kind: 'film' | 'show'
  /** The day watched; `null` for "não lembro". */
  day: string | null
  rating: number | null
  rewatch: boolean
  text: string
  spoiler: boolean
  /** Among "Populares da semana". */
  popular: boolean
  hearts: number
  comments: number
}

export type PersonalWriteups = { items: PersonalWriteup[]; next: string | null }

export type PersonalPairing = { code: string; url: string }

/** Where the sign-in stands after the browser: `done` once she confirmed. */
export type PersonalPoll = 'pending' | 'done' | 'expired' | 'denied'

type Request = (
  action: 'conta',
  body: Record<string, unknown>,
) => Promise<unknown>

const POLLS: readonly PersonalPoll[] = ['pending', 'done', 'expired', 'denied']

function historyOf(value: unknown): PersonalHistory {
  const page = value as PersonalHistory
  if (
    !page ||
    !Array.isArray(page.items) ||
    typeof page.total !== 'number' ||
    (page.next !== null && typeof page.next !== 'string')
  )
    throw new Error('Invalid history response')
  return page
}

function listsOf(value: unknown): PersonalLists {
  const lists = value as PersonalLists
  if (!lists || typeof lists.person !== 'string' || !Array.isArray(lists.lists))
    throw new Error('Invalid lists response')
  return lists
}

function listOf(value: unknown): PersonalList {
  const list = value as PersonalList
  if (
    !list ||
    typeof list.id !== 'string' ||
    typeof list.title !== 'string' ||
    !Array.isArray(list.items)
  )
    throw new Error('Invalid list response')
  return list
}

/** A page with `items` and `next`, or the error. */
function pageOf<T extends { items: unknown[]; next: string | null }>(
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

function profileOf(value: unknown): PersonalProfile {
  const profile = value as PersonalProfile
  if (
    !profile ||
    typeof profile.person !== 'string' ||
    typeof profile.name !== 'string' ||
    !profile.counts ||
    !Array.isArray(profile.favorites)
  )
    throw new Error('Invalid profile response')
  return profile
}

export function personalClient(request: Request) {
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
    async profile(this: void) {
      return profileOf(await request('conta', { op: 'ler', path: 'perfil' }))
    },
    async history(this: void, before?: string | null) {
      return historyOf(
        await request('conta', {
          op: 'ler',
          path: 'historico',
          ...(before && { query: { antes: before } }),
        }),
      )
    },
    /** Her Estatísticas of a year, or of all time without one (#2113). */
    async stats(this: void, year?: number | null) {
      return statsOf(
        await request('conta', {
          op: 'ler',
          path: 'estatisticas',
          ...(year && { query: { ano: String(year) } }),
        }),
      )
    },
    /** Her Listas, or with `of` the ones of that Perfil she may see. */
    async lists(this: void, of?: string) {
      return listsOf(
        await request('conta', {
          op: 'ler',
          path: 'listas',
          ...(of && { query: { de: of } }),
        }),
      )
    },
    async list(this: void, id: string) {
      return listOf(
        await request('conta', { op: 'ler', path: 'lista', query: { id } }),
      )
    },
    async feed(this: void, before?: string | null) {
      return pageOf<PersonalFeed>(
        await request('conta', {
          op: 'ler',
          path: 'feed',
          ...(before && { query: { antes: before } }),
        }),
        'feed',
      )
    },
    async writeups(this: void, before?: string | null) {
      return pageOf<PersonalWriteups>(
        await request('conta', {
          op: 'ler',
          path: 'resenhas',
          ...(before && { query: { antes: before } }),
        }),
        'writeups',
      )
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
export function watchDetails(watch: PersonalWatch) {
  return [
    watch.day ? dayText(watch.day) : 'Não lembro o dia',
    watch.rating !== null && `Nota ${watch.rating}`,
    watch.rewatch && 'Reprise',
    SOURCES[watch.source],
    watch.private && 'Só você',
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

/** Her counts as the Perfil's header shows them, singular or plural. */
export function profileCounts({ counts }: Pick<PersonalProfile, 'counts'>) {
  return [
    plural(counts.history, 'vez no Histórico', 'vezes no Histórico'),
    plural(counts.lists, 'Lista', 'Listas'),
    plural(counts.followers, 'seguidor', 'seguidores'),
    `seguindo ${counts.following}`,
  ]
}

/** The line under a Lista's title, in the site's words: how many films,
 * "numerada", "privada" and "oculta". */
export function listDetails(list: PersonalListSummary) {
  return [
    plural(list.films, 'filme', 'filmes'),
    list.ranked && 'numerada',
    list.private && 'privada',
    list.hidden && 'oculta pela moderação',
  ]
    .filter(Boolean)
    .join(', ')
}

/** Whose public Listas a Feed item opens: the one who made or changed the Lista; null for any other item. */
export function listsOwner(item: PersonalFeedItem) {
  if (item.kind !== 'list') return null
  const { handle, name } = item.person
  return { handle, name, action: `Ver as Listas de ${name}` }
}

/** The heading and the empty line of Listas: hers (`null`), or the ones she sees of another Perfil. */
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

/** The pages read so far, with the next one appended: its `next` and the rest of it (a history's `total`). */
export function appendPage<P extends { items: unknown[]; next: string | null }>(
  shown: P | null,
  page: P,
): P {
  return shown ? { ...page, items: [...shown.items, ...page.items] } : page
}

/** "com você, Caio e mais 2 pessoas", as the site's Feed says who watched with her; `null` for nobody. */
export function companyText({
  named,
  you,
  others,
}: Extract<PersonalFeedItem, { kind: 'session' }>['with']) {
  const all = [
    ...(you ? ['você'] : []),
    ...named,
    ...(others > 0 ? [`mais ${plural(others, 'pessoa', 'pessoas')}`] : []),
  ]
  const last = all.at(-1)
  if (last === undefined) return null
  return `com ${all.length === 1 ? last : `${all.slice(0, -1).join(', ')} e ${last}`}`
}

/** The line that opens a Feed item, in the site's words: "Ana viu", "Ana reviu", "Ana viu 3 filmes", "Ana criou uma
 * Lista", "Ana mudou uma Lista". */
export function feedHeadline(item: PersonalFeedItem) {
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

/** The line under a Feed item's headline: the day, where from, with whom, or what the Lista has. */
export function feedDetails(item: PersonalFeedItem) {
  switch (item.kind) {
    case 'imports':
      return [
        item.day ? dayText(item.day) : 'Não lembra quando',
        `pelo ${SOURCES[item.source] ?? 'import'}`,
      ].join(' · ')
    case 'list':
      return [
        item.list.title,
        plural(item.list.films, 'filme', 'filmes'),
        item.list.ranked && 'numerada',
      ]
        .filter(Boolean)
        .join(' · ')
    case 'session':
      return [
        item.watch.day
          ? `Numa Sessão em ${dayText(item.watch.day)}`
          : 'Numa Sessão',
        companyText(item.with),
        item.watch.rating !== null && `Nota ${item.watch.rating}`,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'watch':
      return watchDetails({ ...item.watch, private: false })
  }
}

/** The line under a Resenha's title: who, the day, the Nota, Reprise and the Curtidas and comments. */
export function writeupDetails(writeup: PersonalWriteup) {
  return [
    writeup.person.name,
    writeup.day ? dayText(writeup.day) : 'Não lembra quando',
    writeup.rating !== null && `Nota ${writeup.rating}`,
    writeup.rewatch && 'Reprise',
    writeup.hearts > 0 && plural(writeup.hearts, 'Curtida', 'Curtidas'),
    writeup.comments > 0 &&
      plural(writeup.comments, 'comentário', 'comentários'),
  ]
    .filter(Boolean)
    .join(' · ')
}
