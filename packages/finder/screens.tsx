import type { ReactNode } from 'react'
import { ShelfFrame, Identity, Title, Original, Facts } from './platform'

export type Film = {
  kind?: 'film' | 'show'
  seasons?: number
  id: string
  title: string
  year?: number | null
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

export function TitleSearch({
  value,
  change,
  submit,
  children,
}: {
  value: string
  change: (text: string) => void
  submit: (text: string) => void
  children: (field: {
    label: string
    placeholder: string
    value: string
    change: (text: string) => void
    search: (text?: string) => void
  }) => ReactNode
}) {
  return children({
    label: 'Buscar no Catálogo',
    placeholder: 'Buscar um título',
    value,
    change,
    search: (text = value) => submit(text.trim()),
  })
}
