import { useState, type ReactNode } from 'react'
import { ShelfFrame, Identity, Title, Original, Facts } from './platform'

export { Title } from './platform'

export type Film = import('./home').CardProgress & {
  kind?: 'film' | 'show'
  seasons?: number
  id: string
  title: string
  year?: number | null
  backdrop?: string | null
  /** The picture of the Episódio she resumes (#3962): only of a title in
   * Continuar assistindo, on the TV. */
  scene?: string
  /** Its title as the film draws it (#3959): `film-logo.tsx`. */
  logo?: string | null
  imdbRating?: number | null
  poster?: string | null
  originalTitle?: string | null
  synopsis?: string | null
  runtimeMinutes?: number | null
  genres?: readonly string[]
  /** The YouTube trailer of the title the home opens on (#1953). */
  trailer?: string | null
  /** The one thing the TV's open card says of it (#3960), by the engine's rule:
   * its new Episódios (#3961), who in the group it suits, in amber, or an
   * award. */
  badge?: { kind: 'episodes' | 'group' | 'award'; text: string }
  /** TMDB's address of a Lançamento the Catálogo has no page of (#4086). */
  outside?: string
}

export function Shelf<T extends Film>({
  films,
  grid,
  card,
}: {
  films: readonly T[]
  grid: (
    films: readonly T[],
    render: (film: T, index: number) => ReactNode,
  ) => ReactNode
  card: (film: T, priority: boolean) => ReactNode
}) {
  return (
    <ShelfFrame>
      {grid(films, (film, index) => card(film, index < 6))}
    </ShelfFrame>
  )
}

export function FilmIdentity({
  film,
  heading,
  badge,
  children,
}: {
  film: {
    title: string
    originalTitle?: string | null
    facts: string
    logo?: string | null
  }
  heading: 'h1' | 'h2'
  badge?: ReactNode
  children?: ReactNode
}) {
  return (
    <Identity>
      <Title as={heading} logo={film.logo}>
        {film.title}
      </Title>
      {film.originalTitle && <Original>{film.originalTitle}</Original>}
      <Facts badge={badge}>{film.facts}</Facts>
      {children}
    </Identity>
  )
}

/** The Casa's identifier and password, where they are typed. */
export const SIGN_IN_WORDS = {
  identifier: 'Identificador da Casa',
  password: 'Senha da Casa',
  newPassword: 'Nova senha da Casa',
  enter: 'Entrar na Casa',
  save: 'Salvar acesso',
} as const

export function HouseholdSignIn({
  setting,
  field,
  submit,
}: {
  setting: boolean
  field: (name: 'identificador' | 'senha', label: string) => ReactNode
  submit: (label: string) => ReactNode
}) {
  return (
    <ShelfFrame stacked>
      {field('identificador', SIGN_IN_WORDS.identifier)}
      {field(
        'senha',
        setting ? SIGN_IN_WORDS.newPassword : SIGN_IN_WORDS.password,
      )}
      {submit(setting ? SIGN_IN_WORDS.save : SIGN_IN_WORDS.enter)}
    </ShelfFrame>
  )
}

export function ViewerRating({
  viewer,
  scale,
  skip,
}: {
  viewer: { name: string } | undefined
  scale: (label: string) => ReactNode
  skip: (label: string) => ReactNode
}) {
  if (!viewer) return null
  return (
    <>
      {scale(viewer.name ? 'Nota de ' + viewer.name : 'Sua nota para o título')}
      {skip('Pular nota')}
    </>
  )
}

export type EpisodeSelection = {
  id: string
  household?: string
  restart?: number
}

export function EpisodePicker<
  S extends {
    number: number
    episodes: readonly { episode: string }[]
  },
>({
  seasons,
  selection,
  resume,
  season,
  row,
}: {
  selection?: [EpisodeSelection | undefined, (value: EpisodeSelection) => void]
  resume?: string
  seasons: readonly S[]
  season: (number: number, children: ReactNode, season: S) => ReactNode
  row: (
    item: S['episodes'][number],
    playing: boolean,
    select: () => void,
    advance: (id: string, household: string) => void,
    household?: string,
    restart?: number,
  ) => ReactNode
}) {
  const local = useState<EpisodeSelection>()
  const [selected, select] = selection ?? local

  return seasons.map((shown) =>
    season(
      shown.number,
      shown.episodes.map((item) =>
        row(
          item,
          (selected?.id ?? resume) === item.episode,
          () => select({ id: item.episode }),
          (id, household) => select({ id, household }),
          selected?.id === item.episode ? selected.household : undefined,
          selected?.id === item.episode ? selected.restart : undefined,
        ),
      ),
      shown,
    ),
  )
}
