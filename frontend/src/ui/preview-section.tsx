import { PREVIEW, type PreviewWords } from '@filmes/finder/preview-words'
import {
  type QueryKey,
  skipToken,
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query'
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useState,
} from 'react'
import { OpensAt } from './carousel-start'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { NEAR_SECTION, useInSight } from './ds/near-end'
import { Sheet } from './ds/sheet'
import { Skeleton } from './ds/skeleton'
import { ReadBody } from './film-fold-read'
import { usePageClient } from './page-client'
import { useTakeFocus } from './take-focus'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'

// The frame of a long section of a title's page (#4517, spec #4515): its title, a rail of cards that rolls sideways,
// "Ver tudo" and the sheet it opens. The list is asked for once, when the section comes near the screen. The rail's
// height is known before the list is, so the page stays still whether it loads, comes or fails. The section takes the
// width it is given and knows nothing of what is beside it. The app's is `packages/finder/preview-section.tsx`.

/** The size of the section's cards, as classes. Its cards and their
 * skeletons are this tall, so a card's words must fit in it. */
type CardSize = { width: string; height: string }

const Size = createContext<CardSize>({ width: '', height: '' })

/** Skeletons enough for the widest column. */
const WAITING = [0, 1, 2, 3, 4, 5]

type SectionProps<T extends readonly unknown[], K extends QueryKey> = {
  /** The section's address, one of `SECTION_IDS`. */
  id: string
  words: PreviewWords
  /** With `initialData` alone nothing is asked for; `enabled: false` holds the ask,
   * for a list that a crawler must not spend. */
  query: UseQueryOptions<T, Error, T, K>
  /** How the list starts, when the page has that already: those cards are
   * there at once, and stay if the read fails. */
  known?: T
  card: CardSize
  /** The card the rail opens at, and which rail it is: another one in its
   * place, by a chip, opens at its own. */
  start?: number
  rail?: string
  /** The whole list, in the sheet of "Ver tudo"; without it, no button. */
  sheet?: (list: T) => ReactNode
  /** What the sheet is called, when it is not the section's title. */
  sheetTitle?: string
  /** Over the rail and under it: chips, a warning, what a card opens in
   * place. Drawn before the list too, so that it can hold its own room. */
  above?: (list: T | undefined) => ReactNode
  below?: (list: T | undefined) => ReactNode
  /** The rail: a `PreviewCard` each. */
  children: (list: T) => ReactNode
}

/** The section's list, asked for once it is near. */
function useList<T, K extends QueryKey>(
  query: UseQueryOptions<T, Error, T, K>,
) {
  const [near, setNear] = useState(false)
  const place = useInSight(near ? undefined : () => setNear(true), NEAR_SECTION)
  const read = useQuery(
    {
      staleTime: Infinity,
      queryFn: skipToken,
      ...query,
      enabled: near && query.enabled !== false,
    },
    usePageClient(),
  )
  return { near, place, read }
}

export function PreviewSection<
  T extends readonly unknown[],
  K extends QueryKey,
>({
  id,
  words,
  query,
  known,
  card,
  start,
  rail,
  sheet,
  sheetTitle,
  above,
  below,
  children,
}: SectionProps<T, K>) {
  const heading = useId()
  const [open, setOpen] = useState(false)
  const { near, place, read } = useList(query)
  const { data } = read
  if (data?.length === 0) return null
  const first = known?.length ? known : undefined
  if (read.isError && !first && words.failed === undefined) return null
  return (
    <section
      ref={place}
      id={id}
      aria-labelledby={heading}
      aria-busy={read.isFetching || undefined}
      className="flex min-w-0 flex-col gap-group"
    >
      <Shelf
        heading={heading}
        openAll={sheet && (() => setOpen(true))}
        {...{ words, read, first, near, card, start, rail, above }}
      >
        {children}
      </Shelf>
      {below?.(data)}
      {data && sheet && (
        <Sheet
          open={open}
          onClose={() => setOpen(false)}
          title={sheetTitle ?? words.title}
          size="tall"
        >
          {sheet(data)}
        </Sheet>
      )}
    </section>
  )
}

/** The title over the rail, which holds its height whatever is in it. */
function Shelf<T extends readonly unknown[]>({
  heading,
  words,
  openAll,
  read,
  first,
  near,
  card,
  start,
  rail,
  above,
  children,
}: Pick<
  SectionProps<T, QueryKey>,
  'words' | 'card' | 'start' | 'rail' | 'above' | 'children'
> & {
  /** The id of the title. */
  heading: string
  openAll: (() => void) | undefined
  read: UseQueryResult<T>
  first: T | undefined
  near: boolean
}) {
  return (
    <Carousel deferDrag={!start}>
      <div className="flex flex-col gap-group">
        <Heading
          id={heading}
          title={words.title}
          came={!!read.data}
          openAll={openAll}
        />
        {above?.(read.data)}
        <Size value={card}>
          <div className="grid grid-cols-1 *:col-start-1 *:row-start-1">
            <span aria-hidden className={card.height} />
            <Rail
              key={rail}
              heading={heading}
              failed={words.failed}
              {...{ read, first, near, start }}
            >
              {children}
            </Rail>
          </div>
        </Size>
      </div>
    </Carousel>
  )
}

/** The title, "Ver tudo" and the arrows. */
const Heading = ({
  id,
  title,
  came,
  openAll,
}: {
  id: string
  title: string
  /** The list is there. */
  came: boolean
  openAll: (() => void) | undefined
}) => (
  <div className="flex items-center justify-between gap-3">
    <h2 id={id} className="text-title-m">
      {title}
    </h2>
    {/* 44px targets over the title's 24px, there from the start: the title
        breaks in the same place before the list and after. */}
    <div
      className="-my-2.5 flex shrink-0 items-center gap-1"
      style={came ? undefined : { visibility: 'hidden' }}
    >
      {openAll && (
        <Button
          variant="quiet"
          aria-label={PREVIEW.allOf(title)}
          aria-haspopup="dialog"
          onClick={openAll}
        >
          {PREVIEW.all}
        </Button>
      )}
      <CarouselPrevious />
      <CarouselNext />
    </div>
  </div>
)

/** The cards, or, in their place, that they are on their way or failed. With
 * the `first` ones there, only the place after them says so. */
function Rail<T>({
  heading,
  failed = '',
  read,
  first,
  near,
  start,
  children,
}: {
  heading: string
  failed: string | undefined
  read: Pick<UseQueryResult<T>, 'data' | 'isError' | 'refetch'>
  first: T | undefined
  near: boolean
  start: number | undefined
  children: (list: T) => ReactNode
}) {
  const cards = (list: T, rest?: ReactNode) => {
    const row = (
      <CarouselContent variant="shelf" aria-labelledby={heading}>
        {children(list)}
        {rest}
      </CarouselContent>
    )
    return start ? <OpensAt start={start}>{row}</OpensAt> : row
  }
  const { data } = read
  if (!first)
    return (
      <ReadBody failed={failed} read={read} waiting={<Waiting asked={near} />}>
        {(list) => cards(list)}
      </ReadBody>
    )
  return (
    <Started came={!!data}>
      {(handleAgain) =>
        cards(
          data ?? first,
          !data && (
            // What the page's column leaves beside a trailer.
            <PreviewCard width="w-52">
              <ReadBody
                failed={failed}
                read={read}
                onAgain={handleAgain}
                waiting={<Skeleton shape="md" className="size-full" />}
              >
                {() => null}
              </ReadBody>
            </PreviewCard>
          ),
        )
      }
    </Started>
  )
}

/** A rail whose first cards came with the page. The rest takes the focus that
 * "Tentar de novo" had. */
function Started({
  came,
  children,
}: {
  came: boolean
  children: (handleAgain: () => void) => ReactNode
}) {
  const [asked, setAsked] = useState(false)
  const place = useTakeFocus(came && asked)
  return (
    <div ref={place} tabIndex={-1} className="outline-none">
      {children(() => setAsked(true))}
    </div>
  )
}

/** The rail before its list: the same cards, empty. */
function Waiting({ asked }: { asked: boolean }) {
  const { width, height } = useContext(Size)
  return (
    <div>
      {asked && (
        <p role="status" className="sr-only">
          {PREVIEW.loading}
        </p>
      )}
      <div
        aria-hidden
        className="-mx-gutter flex gap-group overflow-hidden px-gutter"
      >
        {WAITING.map((n) => (
          <div key={n} className={cx('shrink-0', width, height)}>
            <Skeleton shape="md" className="size-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** One card of the rail, in the size the section gave. */
export function PreviewCard({
  width,
  children,
}: {
  /** For a card wider or narrower than the others. */
  width?: string
  children: ReactNode
}) {
  const card = useContext(Size)
  return (
    <CarouselItem>
      <div className={cx(width ?? card.width, card.height)}>{children}</div>
    </CarouselItem>
  )
}
