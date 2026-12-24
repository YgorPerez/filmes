import type { StatsScope } from '@filmes/finder/stats-page'
import type { GallerySearch } from './gallery-search'

// The Galeria of what the Estatísticas list (#3194): "Ver na Galeria", in the whole list behind a value.

const WITH = 'com'

/** The filter each list of the Estatísticas is in Explorar. */
const FIELDS: Readonly<Record<string, keyof GallerySearch>> = {
  directors: WITH,
  creators: WITH,
  cast: WITH,
  writers: WITH,
  cinematographers: WITH,
  producers: WITH,
  composers: 'compositor',
  studios: 'estudio',
  genres: 'genero',
  countries: 'pais',
  languages: 'idioma',
  themes: 'tag',
  moods: 'clima',
  lists: 'curadoria',
  awards: 'premio',
  series: 'saga',
  filmLists: 'lista_id',
}

const searchOf = (list: string, id: string, own: boolean) => {
  if (list === 'lists' && id === 'top-rated')
    return { maior_nota: 'sim' as const }
  // A watchlist in Explorar is the one looking's.
  if (list === 'filmLists' && id === 'watchlist')
    return own ? { lista: 'sim' as const } : null
  const field = FIELDS[list]
  return field === undefined ? null : { [field]: id }
}

/** The same titles in Explorar; null where it has no such list. Explorar
 * knows what the one looking has seen, so only her own page asks it for
 * what is left. */
export const galleryOf = (
  of: string,
  { own, kind }: Pick<StatsScope, 'own' | 'kind'>,
): GallerySearch | null => {
  if (of.startsWith('decade:')) return { decada: Number(of.slice(7)) }
  const [list = '', id = '', side] = of.split('/')
  const search = searchOf(list, id, own)
  if (search === null) return null
  return {
    ...(kind === 'shows' || list === 'creators' ? { tipo: 'serie' } : {}),
    ...search,
    ...(own && side === 'left' ? { visto: 'nao' } : {}),
  }
}
