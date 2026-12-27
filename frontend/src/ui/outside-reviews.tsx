import {
  reading,
  type OutsideReviewView,
  type PlacedBlock,
  type ReviewRunView,
} from '@filmes/finder/outside-reviews'
import { outsideCard } from '@filmes/finder/review-card'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  browserTranslator,
  useTranslation,
  type BrowserTranslator,
} from './browser-translator'
import { AppLink } from './ds/button'
import { Sheet } from './ds/sheet'
import { StarRow } from './ds/star-row'
import { SECTION_IDS } from './film-sections'
import {
  outsideReviewsQuery,
  type LoadOutsideReviews,
} from './outside-reviews-query'
import { PreviewCard, PreviewSection } from './preview-section'
import { REVIEW_CARD, ReviewCard, StrangerFace } from './review-card'

// The reviews from Trakt (#3833, spec #3810), below the Finder's Resenhas on the page of a film and of a series: a rail
// of cards (#4536), asked for once as it comes near the screen, and each opens whole in a sheet. Strangers wrote them,
// so the text comes from the server as marked runs, never as HTML, and what is closed is not in the page at all. One in
// another language has Traduzir where her browser translates by itself (#3847): the text never leaves her device, and
// the translation goes with the sheet.

const WORDS = TITLE_PAGE.outside

const ACTION =
  'inline-flex min-h-11 items-center text-control-s underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
const READY = `${ACTION} text-fg hover:underline`

export function OutsideReviews({
  id,
  names,
  load,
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
  // The one of the sheet stays while the sheet closes.
  const [review, choose] = useState<OutsideReviewView>()
  const [open, setOpen] = useState(false)
  return (
    <PreviewSection
      id={SECTION_IDS.outside}
      words={{ title: WORDS.title }}
      query={outsideReviewsQuery(id, load)}
      card={REVIEW_CARD}
      below={() =>
        review && (
          <Sheet
            open={open}
            onClose={() => setOpen(false)}
            title={TITLE_PAGE.writeups.by(review.author)}
            size="tall"
          >
            <Review
              key={review.id}
              review={review}
              names={names}
              translator={translator}
            />
          </Sheet>
        )
      }
    >
      {(reviews) =>
        reviews.map((one) => (
          <PreviewCard key={one.id}>
            <ReviewCard
              review={outsideCard(one)}
              face={<StrangerFace name={one.author} />}
              onOpen={() => {
                choose(one)
                setOpen(true)
              }}
            />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}

/** A whole one, in the sheet. */
function Review({
  review,
  names,
  translator,
}: {
  review: OutsideReviewView
  names: readonly string[]
  translator: BrowserTranslator | null
}) {
  const [opened, setOpened] = useState(false)
  const { shown, said, turn, press } = useTranslation(review, names, translator)
  const { locked, dir, blocks } = reading(shown, opened)
  // The button goes with its press: the focus goes on to what it opened.
  const text = useRef<HTMLDivElement>(null)
  return (
    <div className="flex flex-col gap-3 pb-6">
      {review.rating !== null && <StarRow rating={review.rating} />}
      <p className="text-caption text-fg-2">
        <span className="tabular-nums">{outsideCard(review).day}</span>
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
      <div className="flex flex-wrap items-center gap-x-4">
        {locked && (
          <button
            type="button"
            className={READY}
            onClick={() => {
              setOpened(true)
              text.current?.focus()
            }}
          >
            {WORDS.spoilers}
          </button>
        )}
        {turn && (
          <button
            type="button"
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
    </div>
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
