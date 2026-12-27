import { PREVIEW, type PreviewWords } from '@filmes/finder/preview-words'
import {
  type QueryKey,
  skipToken,
  useQuery,
  type UseQueryOptions,
} from '@tanstack/react-query'
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { useInSight } from './ds/near-end'
import { Sheet } from './ds/sheet'
import { Skeleton } from './ds/skeleton'
import { ReadBody, takeFocus } from './film-fold-read'
import { usePageClient } from './page-client'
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

/** The plain card's (`TextCard`). */
const TEXT_CARD: CardSize = { width: 'w-44', height: 'h-28' }

const Size = createContext<CardSize>({ width: '', height: '' })

/** How far from the screen a section asks for its list. */
const NEAR = '600px'

/** Skeletons enough for the widest column. */
const WAITING = [0, 1, 2, 3, 4, 5]

export function PreviewSection<
  T extends readonly unknown[],
  K extends QueryKey,
>({
  id,
  words,
  query,
  known,
  card = TEXT_CARD,
  start,
  rail,
  sheet,
  above,
  below,
  children,
}: {
  /** The section's address, one of `SECTION_IDS`. */
  id: string
  words: PreviewWords
  /** With `initialData` alone nothing is asked for; `enabled: false` holds the ask,
   * for a list that a crawler must not spend. */
  query: UseQueryOptions<T, Error, T, K>
  /** How the list starts, when the page has that already: those cards are
   * there at once, and stay if the read fails. */
  known?: T
  /** The plain card's, unless it says another. */
  card?: CardSize
  /** The card the rail opens at, and which rail it is: another one in its
   * place, by a chip, opens at its own. */
  start?: number
  rail?: string
  /** The whole list, in the sheet of "Ver tudo"; without it, no button. */
  sheet?: (list: T) => ReactNode
  /** Over the rail and under it: chips, a warning, what a card opens in
   * place. Drawn before the list too, so that it can hold its own room. */
  above?: (list: T | undefined) => ReactNode
  below?: (list: T | undefined) => ReactNode
  /** The rail: a `PreviewCard` each. */
  children: (list: T) => ReactNode
}) {
  const heading = useId()
  const [near, setNear] = useState(false)
  const [open, setOpen] = useState(false)
  const place = useInSight(near ? undefined : () => setNear(true), NEAR)
  const read = useQuery(
    {
      staleTime: Infinity,
      queryFn: skipToken,
      ...query,
      enabled: near && query.enabled !== false,
    },
    usePageClient(),
  )
  const { data } = read
  if (data?.length === 0) return null
  const first = known?.length ? known : undefined
  if (read.isError && !first && words.failed === undefined) return null
  const cards = (list: T, rest?: ReactNode) => (
    <CarouselContent key={rail} variant="shelf" aria-labelledby={heading}>
      {children(list)}
      {rest}
    </CarouselContent>
  )
  return (
    <section
      ref={place}
      id={id}
      aria-labelledby={heading}
      aria-busy={read.isFetching || undefined}
      className="flex min-w-0 flex-col gap-group"
    >
      <Carousel deferDrag start={start}>
        <div className="flex flex-col gap-group">
          <div className="flex items-center justify-between gap-3">
            <h2 id={heading} className="text-title-m">
              {words.title}
            </h2>
            {/* 44px targets over the title's 24px, there from the start: the
                title breaks in the same place before the list and after. */}
            <div
              className="-my-2.5 flex shrink-0 items-center gap-1"
              style={data ? undefined : { visibility: 'hidden' }}
            >
              {sheet && (
                <Button
                  variant="quiet"
                  aria-label={PREVIEW.allOf(words.title)}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(true)}
                >
                  {PREVIEW.all}
                </Button>
              )}
              <CarouselPrevious />
              <CarouselNext />
            </div>
          </div>
          {above?.(data)}
          <Size value={card}>
            <div className="grid grid-cols-[minmax(0,1fr)] *:col-start-1 *:row-start-1">
              <span aria-hidden className={card.height} />
              {first ? (
                <Started came={!!data}>
                  {(handleAgain) =>
                    cards(
                      data ?? first,
                      !data && (
                        <PreviewCard>
                          <ReadBody
                            onAgain={handleAgain}
                            failed={words.failed ?? ''}
                            read={read}
                            waiting={
                              <Skeleton shape="md" className="size-full" />
                            }
                          >
                            {() => null}
                          </ReadBody>
                        </PreviewCard>
                      ),
                    )
                  }
                </Started>
              ) : (
                <ReadBody
                  failed={words.failed ?? ''}
                  read={read}
                  waiting={<Waiting asked={near} />}
                >
                  {(list) => cards(list)}
                </ReadBody>
              )}
            </div>
          </Size>
        </div>
      </Carousel>
      {below?.(data)}
      {data && sheet && (
        <Sheet
          open={open}
          onClose={() => setOpen(false)}
          title={words.title}
          size="tall"
        >
          {sheet(data)}
        </Sheet>
      )}
    </section>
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
  const place = useRef<HTMLDivElement>(null)
  const [asked, setAsked] = useState(false)
  useLayoutEffect(() => {
    if (came && asked) takeFocus(place.current)
  }, [came, asked])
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

/** The plain card: a name over a line about it. */
export function TextCard({
  name,
  lang,
  detail,
}: {
  name: string
  lang?: string
  detail: string
}) {
  return (
    <span className="flex h-full flex-col justify-between gap-1 rounded-md border border-line bg-raised p-3">
      {/* `bdi`: a title in Arabic reads from the right, and starts where the
          others do. */}
      <bdi lang={lang} className="line-clamp-2 text-title-s break-words">
        {name}
      </bdi>
      <span className="line-clamp-2 text-caption text-fg-2">{detail}</span>
    </span>
  )
}
