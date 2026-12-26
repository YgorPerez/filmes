import { reportFailure } from '@filmes/finder/failure-report'
import {
  reading,
  type OutsideReviewView,
  type PlacedBlock,
  type ReviewRunView,
} from '@filmes/finder/outside-reviews'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import { useRef, useState, type ReactNode } from 'react'
import { readOutsideReviews } from '#/content/outside-reviews'
import { AppLink, PendingLine } from './ds/button'
import { FoldRow } from './ds/fold-row'

// The reviews from Trakt (#3833, spec #3810), below the Finder's Resenhas on the page of a film and of a series: a
// closed section that asks for them when it opens. Strangers wrote them, so the text comes from the server as marked
// runs, never as HTML, and what is closed is not in the page at all.

const WORDS = TITLE_PAGE.outside

/** The title's reviews; null when they did not come. */
export type LoadOutsideReviews = (
  id: string,
) => Promise<readonly OutsideReviewView[] | null>

const read: LoadOutsideReviews = (id) => readOutsideReviews({ data: id })

const ACTION =
  'inline-flex min-h-11 items-center text-control-s text-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

type Loaded = readonly OutsideReviewView[] | 'idle' | 'loading' | 'failed'

export function OutsideReviews({
  id,
  load = read,
}: {
  /** The title's. */
  id: string
  load?: LoadOutsideReviews
}) {
  const [loaded, setLoaded] = useState<Loaded>('idle')
  // One that failed is asked again when she opens it again.
  const open = () => {
    if (loaded !== 'idle' && loaded !== 'failed') return
    setLoaded('loading')
    load(id).then(
      (reviews) => setLoaded(reviews ?? 'failed'),
      (error: unknown) => {
        reportFailure({ operation: 'page', error })
        setLoaded('failed')
      },
    )
  }
  return (
    <FoldRow
      summary={<h2 className="text-title-m">{WORDS.title}</h2>}
      onOpen={open}
    >
      {typeof loaded === 'object' && loaded.length > 0 ? (
        <ul className="flex flex-col">
          {loaded.map((review) => (
            <Review key={review.id} review={review} />
          ))}
        </ul>
      ) : (
        <p role="status" className="text-caption text-fg-2">
          {typeof loaded === 'object' ? (
            WORDS.none
          ) : loaded === 'failed' ? (
            WORDS.failed
          ) : (
            <PendingLine label={WORDS.loading} />
          )}
        </p>
      )}
    </FoldRow>
  )
}

function Review({ review }: { review: OutsideReviewView }) {
  const [taken, setTaken] = useState(0)
  const { next, dir, blocks } = reading(review, taken)
  // The button may go with its press: the focus goes on to what it opened.
  const text = useRef<HTMLDivElement>(null)
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-1">
      <p className="text-caption text-fg-2">
        <span className="text-control-m text-fg">
          <bdi>{review.author}</bdi>
        </span>{' '}
        <span className="tabular-nums">{WORDS.when(review)}</span>
      </p>
      <div
        ref={text}
        tabIndex={-1}
        lang={review.language}
        dir={dir}
        className="flex max-w-[65ch] flex-col gap-2 text-body-m text-pretty break-words whitespace-pre-line outline-none"
      >
        {blocks.map((block) => (
          <Block key={block.at} block={block} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4">
        {next && (
          <button
            type="button"
            aria-label={WORDS.of(WORDS.step[next], review.author)}
            className={ACTION}
            onClick={() => {
              setTaken(taken + 1)
              text.current?.focus()
            }}
          >
            {WORDS.step[next]}
          </button>
        )}
        <Outside
          href={review.url}
          label={WORDS.of(WORDS.open, review.author)}
          className={ACTION}
        >
          {WORDS.open}
        </Outside>
      </div>
    </li>
  )
}

const LOOKS = {
  text: '',
  heading: 'text-title-s',
  quote: 'border-s border-line-strong ps-3 text-fg-2',
  item: 'list-item ms-5 list-disc',
} as const

/** A heading of hers is a line in bold: the page's outline is not hers. */
const Block = ({ block }: { block: PlacedBlock }) => (
  <p className={LOOKS[block.kind]}>
    {block.runs.map((run) => (
      <Run key={run.at} run={run} />
    ))}
  </p>
)

function Run({ run }: { run: ReviewRunView }) {
  let words = <>{run.text}</>
  if (run.em) words = <em>{words}</em>
  if (run.strong) words = <strong>{words}</strong>
  return run.href ? (
    <Outside href={run.href} className="underline underline-offset-3">
      {words}
    </Outside>
  ) : (
    words
  )
}

/** A link a stranger wrote, or to where she wrote it. */
const Outside = ({
  label,
  ...link
}: {
  href: string
  label?: string
  className: string
  children: ReactNode
}) => (
  <AppLink
    {...link}
    aria-label={label}
    target="_blank"
    rel="noopener noreferrer nofollow ugc"
  />
)
