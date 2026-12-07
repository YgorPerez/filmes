import type { ReactNode } from 'react'
import { Skeleton, SkeletonText } from './ds/skeleton'

// The page while its data comes (#995): the router shows it in the app
// shell, in the place of the page, when opening takes longer than a blink
// (`router.tsx`). Each shape is the screen it stands for, its title and its
// blocks where they will land, built only from `ds/skeleton.tsx`, so the
// first chunk of every page stays small. No spinner and no "Carregando":
// the reader hears it once, in the hidden line.

/** The screens a page can look like while it opens. */
export type PageShape =
  /** Início: the greeting, the shelves of posters. */
  | 'home'
  /** A list of films, Sessions or people: the title and the rows. */
  | 'list'
  /** The Galeria, the Lançamentos: the title, a band and a poster grid. */
  | 'grid'
  /** A film or a show: the poster beside the title, the notes, the text. */
  | 'film'
  /** A Pessoa, a Perfil, Meu gosto: the name, the counts, the sections. */
  | 'person'
  /** Anything else: the title and paragraphs. */
  | 'text'

/** The hidden line that says the page is opening. */
export const OPENING = 'Abrindo a página'

function Title({ width = '55%' }: { width?: string }) {
  return <SkeletonText width={width} className="text-display" />
}

function Poster() {
  return (
    <div>
      <Skeleton className="aspect-[2/3] rounded-md" />
      <SkeletonText width="85%" className="mt-2 text-title-s" />
      <SkeletonText width="55%" className="text-caption" />
    </div>
  )
}

function Row() {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Skeleton className="aspect-[2/3] w-14 shrink-0 rounded-sm" />
      <div className="flex-1">
        <SkeletonText width="70%" className="text-title-s" />
        <SkeletonText width="45%" className="text-caption" />
        <SkeletonText width="90%" className="mt-1 text-body-m" />
      </div>
    </div>
  )
}

const repeat = (count: number, piece: () => ReactNode) =>
  Array.from({ length: count }, (_, index) => <div key={index}>{piece()}</div>)

function Shelf() {
  return (
    <section className="mt-6">
      <SkeletonText width="40%" className="text-title-m" />
      <div className="mt-3 grid grid-cols-3 gap-3 min-[600px]:grid-cols-5">
        {repeat(3, Poster)}
        <div className="hidden min-[600px]:contents">{repeat(2, Poster)}</div>
      </div>
    </section>
  )
}

function Paragraphs() {
  return (
    <div className="mt-4 text-body-l">
      <SkeletonText width="100%" />
      <SkeletonText width="94%" />
      <SkeletonText width="62%" />
    </div>
  )
}

const SHAPES: Record<PageShape, () => ReactNode> = {
  home: () => (
    <>
      <Title width="70%" />
      <Skeleton className="mt-4 h-12 rounded-md" />
      <Shelf />
      <Shelf />
    </>
  ),
  list: () => (
    <>
      <Title />
      <Skeleton className="mt-4 h-11 w-40 rounded-md" />
      <div className="mt-4">{repeat(6, Row)}</div>
    </>
  ),
  grid: () => (
    <>
      <Title width="40%" />
      <Skeleton className="mt-4 h-11 rounded-md" />
      <div className="mt-4 grid grid-cols-3 gap-3 min-[600px]:grid-cols-4 min-[900px]:grid-cols-5">
        {repeat(9, Poster)}
      </div>
    </>
  ),
  film: () => (
    <>
      <div className="flex gap-4">
        <Skeleton className="aspect-[2/3] w-[120px] shrink-0 rounded-md" />
        <div className="flex-1">
          <SkeletonText width="90%" className="text-display" />
          <SkeletonText width="60%" className="text-display" />
          <SkeletonText width="70%" className="mt-2 text-caption" />
          <div className="mt-6 flex gap-5">
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-10 w-16" />
          </div>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-11 flex-1 rounded-md" />
        <Skeleton className="h-11 flex-1 rounded-md" />
      </div>
      <Paragraphs />
    </>
  ),
  person: () => (
    <>
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 shrink-0 rounded-full" />
        <div className="flex-1">
          <Title width="60%" />
          <SkeletonText width="45%" className="text-caption" />
        </div>
      </div>
      <div className="mt-4 flex gap-5">
        {repeat(3, () => (
          <Skeleton className="h-10 w-16" />
        ))}
      </div>
      <Shelf />
      <div className="mt-4">{repeat(3, Row)}</div>
    </>
  ),
  text: () => (
    <>
      <Title />
      <Paragraphs />
      <Paragraphs />
    </>
  ),
}

/** The page of `shape` while it opens, in the width of the page. */
export function PageSkeleton({ shape = 'text' }: { shape?: PageShape }) {
  return (
    <main
      aria-busy="true"
      className="mx-auto w-full max-w-page px-2xl py-2xl min-[900px]:max-w-wide"
    >
      <p role="status" className="sr-only">
        {OPENING}
      </p>
      {SHAPES[shape]()}
    </main>
  )
}

/** `pendingComponent` of a route that looks like `shape`. */
export const pendingShape = (shape: PageShape) =>
  function PendingPage() {
    return <PageSkeleton shape={shape} />
  }
