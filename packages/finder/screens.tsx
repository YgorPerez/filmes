import { useState, type ReactNode } from 'react'
import { ShelfFrame, Identity, Title, Original, Facts } from './platform'
import { pickerStart, type LastViewers } from './last-viewers'

export type Film = import('./home').CardProgress & {
  kind?: 'film' | 'show'
  seasons?: number
  id: string
  title: string
  year?: number | null
  backdrop?: string | null
  imdbRating?: number | null
  poster?: string | null
  originalTitle?: string | null
  synopsis?: string | null
  runtimeMinutes?: number | null
  genres?: readonly string[]
  /** The YouTube trailer of the title the home opens on (#1953). */
  trailer?: string | null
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
  film: { title: string; originalTitle?: string | null; facts: string }
  heading: 'h1' | 'h2'
  badge?: ReactNode
  children?: ReactNode
}) {
  return (
    <Identity>
      <Title as={heading}>{film.title}</Title>
      {film.originalTitle && <Original>{film.originalTitle}</Original>}
      <Facts badge={badge}>{film.facts}</Facts>
      {children}
    </Identity>
  )
}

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
      {field('identificador', 'Identificador da Casa')}
      {field('senha', setting ? 'Nova senha da Casa' : 'Senha da Casa')}
      {submit(setting ? 'Salvar acesso' : 'Entrar na Casa')}
    </ShelfFrame>
  )
}

/** A profile's place on the picker: `selected` is undefined outside a
 * group; in one, the first tapped is the default chooser. */
export type PickerChoice = {
  selected?: boolean
  chooser: boolean
  preferred: boolean
  toggle: () => void
}

const titledShelf = (choices: ReactNode, title?: string) => (
  <>
    {title && <Title as="h2">{title}</Title>}
    <ShelfFrame>{choices}</ShelfFrame>
  </>
)

/** "Quem vai assistir?": the profiles, with this device's last choice
 * already marked, so one tap or OK confirms. Alone, a tap goes in. In a
 * group, choosing another profile keeps everyone in the group. */
export function ProfilePicker<T extends { person: string; name: string }>({
  profiles,
  last,
  choice,
  actor,
  row = titledShelf,
  mode,
  hint,
  submit,
}: {
  profiles: readonly T[]
  last?: LastViewers | null
  choice: (profile: T, state: PickerChoice) => ReactNode
  actor: (
    profile: T,
    title: string,
    active: boolean,
    select: () => void,
  ) => ReactNode
  /** Lays out the profiles and, with its title, who chooses; by default the
   * title goes above. */
  row?: (choices: ReactNode, title?: string) => ReactNode
  mode: (title: string, toggle: () => void, group: boolean) => ReactNode
  hint: (text: string) => ReactNode
  submit: (
    title: string,
    group: T[],
    chooser: T,
    preferred: boolean,
  ) => ReactNode
}) {
  const [start] = useState(() => pickerStart(profiles, last))
  const [ids, setIds] = useState(start.ids)
  const [restored, setRestored] = useState(!!start.ids)
  // Keep the chooser first for PIN prompts and group shelves.
  const group = ids?.flatMap(
    (id) => profiles.find((p) => p.person === id) ?? [],
  )
  const chooser = group?.[0]
  return (
    <>
      <Title as="h1">Quem vai assistir?</Title>
      {row(
        profiles.map((profile) => {
          const id = profile.person
          const selected = ids?.includes(id)
          return choice(profile, {
            selected,
            chooser: id === chooser?.person,
            preferred: !ids && start.focus === id,
            toggle: () => {
              setRestored(false)
              if (ids)
                setIds(
                  selected ? ids.filter((item) => item !== id) : [...ids, id],
                )
            },
          })
        }),
      )}
      {group &&
        group.length >= 2 &&
        row(
          profiles
            .filter((p) => ids?.includes(p.person))
            .map((profile) =>
              actor(
                profile,
                'Quem escolhe · ' + profile.name,
                profile === chooser,
                () => {
                  setRestored(false)
                  setIds([
                    profile.person,
                    ...group.filter((p) => p !== profile).map((p) => p.person),
                  ])
                },
              ),
            ),
          'Quem escolhe',
        )}
      {group &&
        hint(
          !chooser
            ? 'Comece por quem escolhe o título.'
            : group.length < 2
              ? `${chooser.name} escolhe. Inclua quem vai assistir junto.`
              : `${chooser.name} escolhe, e o título começa de onde parou.`,
        )}
      {group &&
        chooser &&
        group.length >= 2 &&
        submit(
          `Continuar com ${group.length} pessoas`,
          group,
          chooser,
          restored,
        )}
      {profiles.length > 1 &&
        mode(
          ids ? 'Assistir sozinho' : 'Assistir em grupo',
          () => {
            setRestored(false)
            setIds(ids ? undefined : [])
          },
          !!ids,
        )}
    </>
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

type EpisodeSelection = { id: string; household?: string }

export function EpisodePicker<T extends { episode: string }>({
  seasons,
  selection,
  resume,
  season,
  row,
}: {
  selection?: [EpisodeSelection | undefined, (value: EpisodeSelection) => void]
  resume?: string
  seasons: readonly { number: number; episodes: readonly T[] }[]
  season: (number: number, children: ReactNode) => ReactNode
  row: (
    item: T,
    playing: boolean,
    select: () => void,
    advance: (id: string, household: string) => void,
    household?: string,
  ) => ReactNode
}) {
  const local = useState<EpisodeSelection>()
  const [selected, select] = selection ?? local

  return seasons.map(({ number, episodes }) =>
    season(
      number,
      episodes.map((item) =>
        row(
          item,
          (selected?.id ?? resume) === item.episode,
          () => select({ id: item.episode }),
          (id, household) => select({ id, household }),
          selected?.id === item.episode ? selected.household : undefined,
        ),
      ),
    ),
  )
}
