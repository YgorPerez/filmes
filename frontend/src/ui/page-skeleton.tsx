import { EstimateBar } from './estimate-bar'
import { useEstimate } from '@filmes/finder/progress'
import type { ReactNode } from 'react'
import { OPENING, type PageShape } from '@filmes/finder/page-shape'
import { Skeleton, SkeletonText } from './ds/skeleton'

// The page while its data comes (#995): the router shows it in the app shell, in the place of the page, when opening
// takes longer than a blink (`router.tsx`). Each shape is the screen it stands for, its title and its blocks where
// they will land, built only from `ds/skeleton.tsx`, so the first chunk of every page stays small. No spinner and no
// "Carregando": the reader hears it once, in the hidden line.

// Build these static fragments only when a page is pending. They have no
// state or effects and need no separate React components for each copy.
function title(width = '55%') {
  return <SkeletonText width={width} className="text-display" />
}

function poster() {
  return (
    <div>
      <Skeleton className="aspect-[2/3] rounded-md" />
      <SkeletonText width="85%" className="mt-2 text-title-s" />
      <SkeletonText width="55%" className="text-caption" />
    </div>
  )
}

function row() {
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

function shelf() {
  return (
    <section className="mt-6">
      <SkeletonText width="40%" className="text-title-m" />
      <div className="mt-3 grid grid-cols-3 gap-3 min-[600px]:grid-cols-5">
        {repeat(3, poster)}
        <div className="hidden min-[600px]:contents">{repeat(2, poster)}</div>
      </div>
    </section>
  )
}

/** The latest Sessão on Início (#1041): its title and day over its films,
 * a row each, the list the page draws (`home-parts.tsx`). */
function latestSession() {
  return (
    <section className="mt-8">
      <SkeletonText width="35%" className="text-title-m" />
      <SkeletonText width="55%" className="text-caption" />
      <div className="mt-3 divide-y divide-line overflow-hidden rounded-md border border-line">
        {repeat(5, () => (
          <div className="flex min-h-14 items-center gap-3 px-3 py-1.5">
            <Skeleton className="aspect-[2/3] w-8 shrink-0 rounded-sm" />
            <SkeletonText width="60%" className="text-title-s" />
          </div>
        ))}
      </div>
    </section>
  )
}

function paragraphs() {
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
      {title('70%')}
      <SkeletonText width="85%" className="mt-4 text-body-m" />
      <Skeleton className="mt-4 h-12 rounded-md" />
      {latestSession()}
    </>
  ),
  list: () => (
    <>
      {title()}
      <Skeleton className="mt-4 h-11 w-40 rounded-md" />
      <div className="mt-4">{repeat(6, row)}</div>
    </>
  ),
  grid: () => (
    <>
      {title('40%')}
      <Skeleton className="mt-4 h-11 rounded-md" />
      <div className="mt-4 grid grid-cols-3 gap-3 min-[600px]:grid-cols-4 min-[900px]:grid-cols-5">
        {repeat(9, poster)}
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
      {paragraphs()}
    </>
  ),
  person: () => (
    <>
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 shrink-0 rounded-full" />
        <div className="flex-1">
          {title('60%')}
          <SkeletonText width="45%" className="text-caption" />
        </div>
      </div>
      <div className="mt-4 flex gap-5">
        {repeat(3, () => (
          <Skeleton className="h-10 w-16" />
        ))}
      </div>
      {shelf()}
      <div className="mt-4">{repeat(3, row)}</div>
    </>
  ),
  stats: () => (
    <>
      {title('50%')}
      <div className="mt-4 flex gap-2">
        {repeat(4, () => (
          <Skeleton className="h-11 w-16 rounded-md" />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 min-[600px]:grid-cols-4">
        {repeat(4, () => (
          <Skeleton className="h-20 rounded-md" />
        ))}
      </div>
      <SkeletonText width="40%" className="mt-8 text-title-m" />
      <Skeleton className="mt-3 h-40 rounded-md" />
      <SkeletonText width="40%" className="mt-8 text-title-m" />
      <div className="mt-3">{repeat(4, row)}</div>
    </>
  ),
  text: () => (
    <>
      {title()}
      {paragraphs()}
      {paragraphs()}
    </>
  ),
}

/** The page of `shape` while it opens, in the width of the page. */
export function PageSkeleton({ shape = 'text' }: { shape?: PageShape }) {
  const estimate = useEstimate('page.' + shape, 0, 2000)
  return (
    <main
      aria-busy="true"
      className="mx-auto w-full max-w-page px-2xl py-2xl min-[900px]:max-w-wide"
    >
      <p role="status" className="sr-only">
        {OPENING}
      </p>
      {estimate && (
        <div className="mb-4 flex flex-col gap-2 text-body-m tabular-nums">
          <p>
            {OPENING} · {estimate}
          </p>
          <EstimateBar estimate={estimate} />
        </div>
      )}
      {SHAPES[shape]()}
    </main>
  )
}
