import {
  createContext,
  type ComponentType,
  type ReactNode,
  useContext,
} from 'react'
import { OPENING, type PageShape } from '@filmes/finder/page-shape'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { UntilOpen } from './lost-page'

// The page while its data comes (#995): the router shows it in the app shell, in the place of the page, when opening
// takes longer than a blink (`router.tsx`). Each shape is the screen it stands for, its title and its blocks where
// they will land, built only from `ds/skeleton.tsx`, so the first chunk of every page stays small. No text, bar,
// spinner nor estimate (#3169): the reader hears it once, in the hidden line, and at the limit the page says that it
// did not open.

// Build these static fragments only when a page is pending. They have no
// state or effects and need no separate React components for each copy.
function line(percent: number, className?: string) {
  return <SkeletonText width={`${percent}%`} className={className} />
}

function title(width = '55%') {
  return <SkeletonText width={width} className="text-display" />
}

function poster() {
  return (
    <div>
      <Skeleton shape="md" className="aspect-[2/3]" />
      {line(85, 'mt-2 text-title-s')}
      {line(55, 'text-caption')}
    </div>
  )
}

function row() {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Skeleton shape="sm" className="aspect-[2/3] w-14 shrink-0" />
      <div className="flex-1">
        {line(70, 'text-title-s')}
        {line(45, 'text-caption')}
        {line(90, 'mt-1 text-body-m')}
      </div>
    </div>
  )
}

const repeat = (count: number, piece: () => ReactNode) =>
  Array.from({ length: count }, (_, index) => <div key={index}>{piece()}</div>)

function shelf() {
  return (
    <section className="mt-6">
      {line(40, 'text-title-m')}
      <div className="mt-3 grid grid-cols-3 gap-3 min-[600px]:grid-cols-5">
        {repeat(3, poster)}
        <div className="hidden min-[600px]:contents">{repeat(2, poster)}</div>
      </div>
    </section>
  )
}

function paragraphs() {
  return (
    <div className="mt-4 text-body-l">
      {line(100)}
      {line(94)}
      {line(62)}
    </div>
  )
}

const SHAPES: Record<PageShape, () => ReactNode> = {
  home: () => (
    <>
      <div className="flex items-center justify-between gap-4">
        {line(45, 'text-title-l')}
        <Skeleton shape="md" className="h-11 w-36 shrink-0" />
      </div>
      {shelf()}
      {shelf()}
    </>
  ),
  list: () => (
    <>
      {title()}
      <Skeleton shape="md" className="mt-4 h-11 w-40" />
      <div className="mt-4">{repeat(6, row)}</div>
    </>
  ),
  grid: () => (
    <>
      {title('40%')}
      <Skeleton shape="md" className="mt-4 h-11" />
      <div className="poster-grid mt-4">{repeat(9, poster)}</div>
    </>
  ),
  film: () => (
    <>
      <div className="flex gap-4">
        <Skeleton shape="md" className="aspect-[2/3] w-[120px] shrink-0" />
        <div className="flex-1">
          {line(90, 'text-display')}
          {line(60, 'text-display')}
          {line(70, 'mt-2 text-caption')}
          <div className="mt-6 flex gap-5">
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-10 w-16" />
          </div>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Skeleton shape="md" className="h-11 flex-1" />
        <Skeleton shape="md" className="h-11 flex-1" />
      </div>
      {paragraphs()}
    </>
  ),
  person: () => (
    <>
      <div className="flex items-center gap-4">
        <Skeleton shape="full" className="size-16 shrink-0" />
        <div className="flex-1">
          {title('60%')}
          {line(45, 'text-caption')}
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
          <Skeleton shape="md" className="h-11 w-16" />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 min-[600px]:grid-cols-4">
        {repeat(4, () => (
          <Skeleton shape="md" className="h-20" />
        ))}
      </div>
      {line(40, 'mt-8 text-title-m')}
      <Skeleton shape="md" className="mt-3 h-40" />
      {line(40, 'mt-8 text-title-m')}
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

/** The page of `shape` while it opens, up to the limit. */
export function PageSkeleton({ shape }: { shape?: PageShape }) {
  return (
    <UntilOpen>
      <PageShapes shape={shape} />
    </UntilOpen>
  )
}

/** Whether what asks is in the app shell already. */
export const InShell = createContext(false)

/** The app shell around a page that waits outside of one: `shell.tsx` puts it
 * here as it loads, so the first chunk of every page goes without it. */
export const waitingShell: {
  Frame?: ComponentType<{ children: ReactNode }>
} = {}

/** The router's own pending page, for a page whose code, its skeleton
 * included, is still on its way. A page with a shell of its own (Explorar) or
 * the first one under `_owner` would take the tab bar away meanwhile, and a
 * press on a tab with it (#4431). */
export function WaitingPage() {
  const inside = useContext(InShell)
  const { Frame } = waitingShell
  if (inside || !Frame) return <PageSkeleton />
  return (
    <Frame>
      <PageSkeleton />
    </Frame>
  )
}

/** The grey shapes of `shape`, in the width of the page. */
export function PageShapes({ shape = 'text' }: { shape?: PageShape }) {
  return (
    <main
      aria-busy="true"
      className="mx-auto w-full max-w-page px-gutter pt-4 min-[900px]:max-w-wide"
    >
      <p role="status" className="sr-only">
        {OPENING}
      </p>
      {SHAPES[shape]()}
    </main>
  )
}
