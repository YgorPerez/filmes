// Where to watch a film in Brazil (#482), as the engine gives it (#478):
// offers of several kinds, and a film TMDB knows with none in Brazil.
import type { WatchProviders } from '@filmes/engine'
// Made-up logos, each the service's initial on a colour, as files so the
// story needs no network.
import apple from './fixture-posters/logo-apple.svg?url'
import claro from './fixture-posters/logo-claro.svg?url'
import netflix from './fixture-posters/logo-netflix.svg?url'
import pluto from './fixture-posters/logo-pluto.svg?url'

export const OFFERS: WatchProviders = {
  link: 'https://www.themoviedb.org/movie/9104-as-horas-lentas/watch?locale=BR',
  checkedOn: '2026-12-08',
  flatrate: [
    { id: 8, name: 'Netflix', logo: null },
    { id: 167, name: 'Claro video', logo: null },
  ],
  free: [{ id: 300, name: 'Pluto TV', logo: null }],
  ads: [
    { id: 300, name: 'Pluto TV', logo: null },
    { id: 546, name: 'YouTube Free', logo: null },
  ],
  rent: [{ id: 2, name: 'Apple TV', logo: null }],
  buy: [],
}

export const NO_OFFER: WatchProviders = {
  link: null,
  checkedOn: '2026-12-08',
  flatrate: [],
  free: [],
  ads: [],
  rent: [],
  buy: [],
}

/** The offers with logos, as TMDB has them for most services; one
 * without, written. */
export const WITH_LOGOS: WatchProviders = {
  ...OFFERS,
  flatrate: [
    { id: 8, name: 'Netflix', logo: netflix },
    { id: 167, name: 'Claro video', logo: claro },
  ],
  free: [{ id: 300, name: 'Pluto TV', logo: pluto }],
  ads: [],
  rent: [
    { id: 3, name: 'Google Play Filmes', logo: null },
    { id: 2, name: 'Apple TV', logo: apple },
  ],
  buy: [{ id: 2, name: 'Apple TV', logo: apple }],
}
