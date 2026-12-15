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
export type ShelfData = {
  title: string
  films: readonly Film[]
  unfinished?: readonly (Film & { position: number })[]
}

type Request = (
  action: 'buscar' | 'perfis' | 'prateleiras' | 'codigo' | 'token',
  body?: { person: string; query?: string },
) => Promise<unknown>

export type Pairing = { kind: 'pair'; code: string; url: string; qr?: string }
export type Home =
  | Pairing
  | { kind: 'profiles'; profiles: Profile[]; household: string }

function needsPairing(error: unknown) {
  return error instanceof Object && 'code' in error && error.code === 'pair'
}

export function finderClient(request: Request) {
  async function home(): Promise<Home> {
    try {
      const { profiles, household } = (await request('perfis')) as {
        profiles: Profile[]
        household: string
      }
      return { kind: 'profiles', profiles, household }
    } catch (error) {
      if (!needsPairing(error)) throw error
      const { code, url, qr } = (await request('codigo')) as Pairing
      return { kind: 'pair', code, url, qr }
    }
  }
  return {
    home,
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
    async shelf(person: string) {
      const { shelves, unfinished } = (await request('prateleiras', {
        person,
      })) as {
        shelves: ShelfData[]
        unfinished?: ShelfData['unfinished']
      }
      const shelf = shelves.find((row) => row.films.length > 0)
      if (!shelf && !unfinished?.length) return null
      return {
        title: shelf?.title ?? '',
        films: shelf?.films ?? [],
        ...(unfinished && { unfinished }),
      }
    },
  }
}
