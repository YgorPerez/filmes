import type { Film } from './screens'

export type Profile = {
  person: string
  name: string
  playbackProfile: {
    preferredAudioLanguage: string
    fallbackAudioLanguage: string
    subtitleLanguage: string
    subtitlesOnlyWhenAudioDiffers: boolean
    subtitleSize: string
    subtitleStyle: string
  }
}
export type Download = Pick<Film, 'id' | 'title'> & {
  quality: number
  show?: string
  progress?: string
}
export type Episode = {
  episode: string
  season: number
  number: number
  code: string
  title: string
}
export type Season = { number: number; episodes: readonly Episode[] }
export type ShelfData = {
  series?: readonly Film[]
  title: string
  films: readonly Film[]
}

type Request = (
  action:
    | 'episodios'
    | 'buscar'
    | 'perfis'
    | 'prateleiras'
    | 'codigo'
    | 'token'
    | 'downloads'
    | 'download',
  body?: { person: string; query?: string; show?: string },
) => Promise<unknown>

export type Downloads = {
  kind: 'downloads'
  profiles: Pick<Profile, 'person' | 'name'>[]
  revoked?: boolean
}
export type Pairing = { kind: 'pair'; code: string; url: string; qr?: string }
export type Home =
  | Pairing
  | { kind: 'profiles'; profiles: Profile[]; household: string }

function needsPairing(error: unknown) {
  return error instanceof Object && 'code' in error && error.code === 'pair'
}

export function finderClient(request: Request) {
  async function downloads(): Promise<Downloads> {
    return {
      kind: 'downloads',
      profiles: (await request('downloads')) as Downloads['profiles'],
    }
  }
  async function connected(): Promise<Home> {
    const { profiles, household } = (await request('perfis')) as {
      profiles: Profile[]
      household: string
    }
    return { kind: 'profiles', profiles, household }
  }
  async function pair(): Promise<Pairing> {
    const { code, url, qr } = (await request('codigo')) as Pairing
    return { kind: 'pair', code, url, qr }
  }
  async function home(): Promise<Home> {
    try {
      return await connected()
    } catch (error) {
      if (!needsPairing(error)) throw error
      return pair()
    }
  }
  async function onlinePhone(): Promise<Downloads | Home> {
    try {
      return await connected()
    } catch (error) {
      if (!needsPairing(error)) throw error
      const local = await downloads()
      return local.profiles.length ? { ...local, revoked: true } : pair()
    }
  }
  return {
    home,
    downloads,
    onlinePhone,
    download(
      film: Download & { person: string; name: string; household: string },
      cellular = false,
    ) {
      const body = { ...film, cellular }
      return request('download', body)
    },
    downloadEpisodes(
      profile: { person: string; name: string; household: string },
      show: Film,
      episodes: readonly Episode[],
      quality: number,
      cellular = false,
    ) {
      const body = {
        ...profile,
        show: show.id,
        quality,
        cellular,
        episodes: episodes.map(({ episode, season, number, code, title }) => ({
          id: episode,
          season,
          number,
          title: [show.title, code, title].join(' · '),
        })),
      }
      return request('download', body)
    },
    retry(person: string, retry: string) {
      const body = { person, retry }
      return request('download', body)
    },
    async library(person: string) {
      return (await request('downloads', { person })) as Download[]
    },
    async startPhone() {
      const local = await downloads()
      return local.profiles.length ? local : onlinePhone()
    },
    async resume(pair: Pairing): Promise<Home> {
      try {
        const { status } = (await request('token')) as { status?: string }
        if (status === 'pending') return pair
      } catch (error) {
        if (!needsPairing(error)) throw error
      }
      return home()
    },
    async profiles() {
      const { profiles } = (await request('perfis')) as { profiles: Profile[] }
      return profiles
    },
    async search(person: string, query: string) {
      const { films } = (await request('buscar', {
        person,
        query: query.trim(),
      })) as ShelfData
      if (!Array.isArray(films)) throw new Error('Invalid search response')
      return films
    },
    async seasons(person: string, show: string): Promise<Season[]> {
      const result = (await request('episodios', { person, show })) as {
        show: string
        episodes: Episode[]
      }
      if (result.show !== show || !Array.isArray(result.episodes))
        throw new Error('Invalid episode response')
      // The resolver only receives season and number. Never guess between catalog IDs.
      const ordinals = new Map<string, Episode | null>()
      for (const item of result.episodes) {
        const key = item.season + '/' + item.number
        const previous = ordinals.get(key)
        if (previous === undefined) ordinals.set(key, item)
        else if (previous?.episode !== item.episode) ordinals.set(key, null)
      }
      const seasons = new Map<number, Episode[]>()
      for (const item of ordinals.values()) {
        if (!item) continue
        const entries = seasons.get(item.season) ?? []
        entries.push(item)
        seasons.set(item.season, entries)
      }
      return Array.from(seasons, ([number, episodes]) => ({ number, episodes }))
    },
    async shelf(person: string) {
      const { shelves } = (await request('prateleiras', { person })) as {
        shelves: ShelfData[]
      }
      const first = shelves.find((row) => row.films.length > 0)
      const series = shelves.find((row) => row.films[0]?.kind === 'show')
      if (!first) return null
      return series && first !== series
        ? { ...first, series: series.films }
        : first
    },
  }
}
