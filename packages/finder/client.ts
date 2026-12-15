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
  action: 'perfis' | 'prateleiras',
  body?: { person: string },
) => Promise<unknown>

export function finderClient(request: Request) {
  return {
    async profiles() {
      const { profiles } = (await request('perfis')) as { profiles: Profile[] }
      return profiles
    },
    async shelf(person: string) {
      const { shelves } = (await request('prateleiras', { person })) as {
        shelves: ShelfData[]
      }
      return shelves.find((row) => row.films.length > 0) ?? null
    },
  }
}
