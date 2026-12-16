import { Fragment, useState, type ReactNode } from 'react'
import { ShelfFrame, Identity, Title, Original, Facts } from './platform'
import { pickerStart, type LastViewers } from './last-viewers'

export type Film = {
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

/** "Quem está assistindo?": the profiles, with this device's last choice
 * already marked (a group opens with its people and who chose), so one tap
 * or OK confirms. */
export function ProfilePicker<T extends { person: string; name: string }>({
  profiles,
  last,
  choice,
  mode,
  submit,
}: {
  profiles: readonly T[]
  last?: LastViewers | null
  choice: (
    profile: T,
    selected: boolean | undefined,
    toggle: () => void,
    preferred: boolean,
  ) => ReactNode
  mode: (title: string, toggle: () => void, active?: boolean) => ReactNode
  submit: (
    title: string,
    group: T[],
    chooser: T,
    preferred: boolean,
  ) => ReactNode
}) {
  const [start] = useState(() => pickerStart(profiles, last))
  const [ids, setIds] = useState(start.ids)
  const [who, setWho] = useState(start.who)
  const [restored, setRestored] = useState(!!start.ids)
  const group = ids?.flatMap(
    (id) => profiles.find((p) => p.person === id) ?? [],
  )
  const chooser = group?.find((p) => p.person === who)
  return (
    <>
      <Title as="h1">Quem está assistindo?</Title>
      <ShelfFrame>
        {profiles.map((profile) => {
          const id = profile.person
          const selected = ids?.includes(id)
          return choice(
            profile,
            selected,
            () => {
              setRestored(false)
              if (id === who) setWho(undefined)
              if (ids)
                setIds(
                  selected ? ids.filter((item) => item !== id) : [...ids, id],
                )
            },
            !ids && start.focus === id,
          )
        })}
      </ShelfFrame>
      {profiles.length > 1 &&
        mode(ids ? 'Assistir sozinho' : 'Assistir em grupo', () => {
          setRestored(false)
          setWho(undefined)
          setIds(ids ? undefined : [])
        })}
      {group && group.length >= 2 && (
        <>
          <Title as="h2">De quem é a escolha?</Title>
          <Original>O filme começa onde essa pessoa parou.</Original>
          <ShelfFrame>
            {group.map(({ person, name }) => (
              <Fragment key={person}>
                {mode(
                  'Quem escolhe · ' + name,
                  () => {
                    setRestored(false)
                    setWho(person)
                  },
                  who === person,
                )}
              </Fragment>
            ))}
          </ShelfFrame>
          {chooser &&
            submit(
              `Continuar com ${group.length} pessoas`,
              group,
              chooser,
              restored,
            )}
        </>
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
      {scale(viewer.name ? 'Nota de ' + viewer.name : 'Sua nota para o filme')}
      {skip('Pular nota')}
    </>
  )
}

export function EpisodePicker<T extends { episode: string }>({
  seasons,
  resume,
  season,
  row,
}: {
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
  const [selected, select] = useState<{ id: string; household?: string }>()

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
