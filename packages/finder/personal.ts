// The Entrada pessoal of the Android phone (#2102): what `/api/pessoal/*` answers, and the client the phone's screens
// read it through. The native module keeps the tokens; this only sees the code to confirm and the JSON.

import { statsOf } from './personal-stats.ts'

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
          ...(before && { query: before }),
        }),
      )
    },
    /** Her Estatísticas of a year, or of all time without one (#2113). */
    async stats(this: void, year?: number | null) {
      return statsOf(
        await request('conta', {
          op: 'ler',
          path: 'estatisticas',
          ...(year && { query: String(year) }),
        }),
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

/** "No filmes desde novembro de 2026", as her Perfil says it. */
export function memberSince(day: string) {
  const months = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ]
  const [year, month] = day.split('-')
  const name = months[Number(month) - 1]
  return name ? `No filmes desde ${name} de ${year}` : ''
}

/** Her counts as the Perfil's header shows them, singular or plural. */
export function profileCounts({ counts }: Pick<PersonalProfile, 'counts'>) {
  const count = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`
  return [
    count(counts.history, 'vez no Histórico', 'vezes no Histórico'),
    count(counts.lists, 'Lista', 'Listas'),
    count(counts.followers, 'seguidor', 'seguidores'),
    `seguindo ${counts.following}`,
  ]
}

/** The history pages read so far, with the next one appended. */
export function appendHistory(
  shown: PersonalHistory | null,
  page: PersonalHistory,
): PersonalHistory {
  return shown
    ? {
        items: [...shown.items, ...page.items],
        total: page.total,
        next: page.next,
      }
    : page
}
