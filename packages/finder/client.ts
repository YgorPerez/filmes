import type { Filters, Discovery, Option } from './discovery'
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
export type ShelfData = { title: string; films: readonly Film[] }

type Request = (
  action: 'explorar' | 'buscar' | 'perfis' | 'prateleiras' | 'codigo' | 'token',
  body?: { person: string; query?: string; filters?: Filters; field?: string },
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
    async explore(person: string, filters: Filters) {
      const page = (await request('explorar', { person, filters })) as Discovery
      if (!Array.isArray(page.films) || !Array.isArray(page.groups))
        throw new Error('Invalid discovery response')
      return page
    },
    async options(person: string, field: string, query: string) {
      const { options } = (await request('explorar', {
        person,
        field,
        query,
      })) as { options: Option[] }
      return options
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
      const { shelves } = (await request('prateleiras', { person })) as {
        shelves: ShelfData[]
      }
      return shelves.find((row) => row.films.length > 0) ?? null
    },
  }
}
