import {
  reading,
  type OutsideReviewView,
  type PlacedBlock,
  type ReviewRunView,
} from '@filmes/finder/outside-reviews'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { readOutsideReviews } from '#/content/outside-reviews'
import { browserTranslator, type BrowserTranslator } from './browser-translator'
import { useTranslation } from '@filmes/finder/use-translation'
import { AppLink } from './ds/button'
import { AskedFold } from './film-fold-read'

// The reviews from Trakt (#3833, spec #3810), below the Finder's Resenhas on the page of a film and of a series: a
// closed section that asks for them when it opens. Strangers wrote them, so the text comes from the server as marked
// runs, never as HTML, and what is closed is not in the page at all. One in another language has Traduzir where her
// browser translates by itself (#3847): the text never leaves her device, and the translation goes with the page.

const WORDS = TITLE_PAGE.outside

/** The title's reviews; null when they did not come. */
export type LoadOutsideReviews = (
  id: string,
) => Promise<readonly OutsideReviewView[] | null>

const read: LoadOutsideReviews = (id) => readOutsideReviews({ data: id })

const ACTION =
  'inline-flex min-h-11 items-center text-control-s underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
const READY = `${ACTION} text-fg hover:underline`

export function OutsideReviews({
  id,
  names,
  load = read,
  translator = browserTranslator(),
}: {
  /** The title's. */
  id: string
  /** The title's and its people's: a translation leaves them. */
  names: readonly string[]
  load?: LoadOutsideReviews
  /** None where the browser has none. */
  translator?: BrowserTranslator | null
}) {
  useEffect(() => {
    if (location.hash !== '#resenhas-trakt') return
    const section = document.getElementById('resenhas-trakt')
    if (section instanceof HTMLDetailsElement) section.open = true
  }, [])
  return (
    <AskedFold
      id="resenhas-trakt"
      words={WORDS}
      ask={() => load(id)}
      note="text-caption"
    >
      {(reviews) => (
        <ul className="-mt-2 flex flex-col">
          {reviews.map((review) => (
            <Review
              key={review.id}
              review={review}
              names={names}
              translator={translator}
            />
          ))}
        </ul>
      )}
    </AskedFold>
  )
}

function Review({
  review,
  names,
  translator,
}: {
  review: OutsideReviewView
  names: readonly string[]
  translator: BrowserTranslator | null
}) {
  const [taken, setTaken] = useState(0)
  const { shown, said, turn, press, download } = useTranslation(
    review,
    names,
    translator,
  )
  const { next, dir, blocks } = reading(shown, taken)
  // The button may go with its press: the focus goes on to what it opened.
  const text = useRef<HTMLDivElement>(null)
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0">
      <p className="text-caption text-fg-2">
        <span className="text-control-m text-fg">
          <bdi>{review.author}</bdi>
        </span>{' '}
        <span className="tabular-nums">{WORDS.when(review)}</span>
        <span role="status">{said && ` · ${WORDS.translation[said]}`}</span>
      </p>
      <div
        ref={text}
        tabIndex={-1}
        lang={shown.language}
        dir={dir}
        className="flex max-w-[65ch] flex-col gap-2 text-body-m text-pretty break-words whitespace-pre-line outline-none"
      >
        {blocks.map((block) => (
          <Block key={block.at} block={block} />
        ))}
      </div>
      {download && blocks.length > 0 && !said && (
        <p className="text-caption text-fg-2">{WORDS.translation.download}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        {next && (
          <button
            type="button"
            aria-label={WORDS.of(WORDS.step[next], review.author)}
            className={READY}
            onClick={() => {
              setTaken(taken + 1)
              text.current?.focus()
            }}
          >
            {WORDS.step[next]}
          </button>
        )}
        {/* One closed whole has nothing to translate in sight. */}
        {turn && blocks.length > 0 && (
          <button
            type="button"
            aria-label={WORDS.of(WORDS.translation[turn], review.author)}
            aria-disabled={said === 'making'}
            className={said === 'making' ? `${ACTION} text-fg-2` : READY}
            onClick={press}
          >
            {WORDS.translation[turn]}
          </button>
        )}
        <Outside
          href={review.url}
          label={WORDS.of(WORDS.open, review.author)}
          className={READY}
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
  quote: 'text-fg-2',
  item: 'list-disc',
} as const

/** What stands at the line's start, on the right in Arabic: styles, since no other screen has these rules. */
const STARTS: Partial<Record<PlacedBlock['kind'], CSSProperties>> = {
  quote: {
    borderInlineStart: '1px solid var(--color-line-strong)',
    paddingInlineStart: 12,
  },
  item: { display: 'list-item', marginInlineStart: 20 },
}

/** A heading of hers is a line in bold: the page's outline is not hers. */
const Block = ({ block }: { block: PlacedBlock }) => (
  <p className={LOOKS[block.kind]} style={STARTS[block.kind]}>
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
