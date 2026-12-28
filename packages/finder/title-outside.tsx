// The reviews from Trakt (#3833, spec #3810), below the Finder's Resenhas on a title's page, as the site has them
// (frontend/src/ui/outside-reviews.tsx): a rail of cards (#4536), asked for once as it comes near the screen, and each
// opens whole in a sheet. The TV reads them alone: it opens no page of another site. One in another
// language is translated in place where the device does it, and the translation goes with the sheet. Only a phone offers
// what opens outside the app, the site in Chrome (#4360) and Google Tradutor (#3847), where the device does not.

import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, link } from './access'
import { cn } from './cn'
import {
  reading,
  type OutsideReviewView,
  type PlacedBlock,
  type ReviewRunView,
} from './outside-reviews'
import { openOutside } from './open-outside'
import { READING, ReadingRow } from './page-parts'
import { phoneTranslator, type PhoneTranslator } from './phone-translator'
import { PreviewSection, PreviewSheet } from './preview-section'
import { outsideCard } from './review-card'
import { isForeign, textToSend } from './review-translation'
import {
  ReviewCard,
  ReviewText,
  StrangerFace,
  useReviewCard,
} from './review-view'
import { StarRow } from './star-scale'
import { APP_TITLE_PAGE, TITLE_PAGE } from './title-page'
import { useTranslation } from './use-translation'

const small = 'text-caption text-fg-2'
const WORDS = TITLE_PAGE.outside

export type OutsideClient = {
  outsideReviews(
    person: string,
    film: string,
  ): Promise<readonly OutsideReviewView[]>
}

export function OutsideReviews({
  client,
  person,
  film,
  show = false,
  names = [],
  television,
  translator = phoneTranslator,
}: {
  client: OutsideClient
  person: string
  film: string
  /** The title is a series. */
  show?: boolean
  /** The title's and its people's: a translation leaves them. */
  names?: readonly string[]
  television: boolean
  translator?: PhoneTranslator
}) {
  // The one of the sheet stays while the sheet closes.
  const [review, choose] = useState<OutsideReviewView>()
  const [open, setOpen] = useState(false)
  return (
    <PreviewSection
      name={`outside ${film}`}
      words={{ title: WORDS.title }}
      read={() => client.outsideReviews(person, film)}
      card={useReviewCard()}
      television={television}
      below={() =>
        review && (
          <PreviewSheet
            title={TITLE_PAGE.writeups.by(review.author)}
            open={open}
            close={() => setOpen(false)}
            television={television}
          >
            <Review
              key={review.id}
              review={review}
              names={names}
              inChrome={() => translator.browser?.open(film, show)}
              television={television}
              translator={translator}
            />
          </PreviewSheet>
        )
      }
    >
      {(reviews) =>
        reviews.map((one) => (
          <ReviewCard
            key={one.id}
            review={outsideCard(one)}
            face={<StrangerFace name={one.author} />}
            onPress={() => {
              choose(one)
              setOpen(true)
            }}
          />
        ))
      }
    </PreviewSection>
  )
}

const visit = (url: string) => openOutside(url, APP_TITLE_PAGE.notOpened.link)

const never = async () => false

/** Which of the phone's other apps translate `review`; on the TV, none. */
function useOtherApps(
  review: OutsideReviewView,
  television: boolean,
  { browser, available }: PhoneTranslator,
) {
  const [chrome, setChrome] = useState(false)
  const [google, setGoogle] = useState(false)
  const asks = !television && isForeign(review)
  const inChrome = browser?.available ?? never
  useEffect(() => {
    if (!asks) return
    let here = true
    void inChrome().then((can) => {
      if (here) setChrome(can)
    })
    void available().then((can) => {
      if (here) setGoogle(can)
    })
    return () => {
      here = false
    }
  }, [asks, inChrome, available])
  return { chrome, google }
}

const Action = ({
  children,
  onPress,
}: {
  children: string
  onPress: () => void
}) => (
  <Choice quiet onPress={onPress}>
    <Text className={link}>{children}</Text>
  </Choice>
)

/** A whole one, in the sheet. On the TV each part of the text is a stop, so
 * that the remote scrolls it. */
function Review({
  review,
  names,
  inChrome,
  television,
  translator,
}: {
  review: OutsideReviewView
  names: readonly string[]
  inChrome: () => void
  television: boolean
  translator: PhoneTranslator
}) {
  const [opened, setOpened] = useState(false)
  const { shown, said, turn, press } = useTranslation(
    review,
    names,
    translator.inline ?? null,
  )
  const { locked, dir, blocks } = reading(shown, opened)
  const others = useOtherApps(review, television, translator)
  const elsewhere = !turn || said === 'failed'
  return (
    <>
      {review.rating !== null && <StarRow rating={review.rating} />}
      <Text className={small}>{outsideCard(review).day}</Text>
      {said && (
        <Text accessibilityLiveRegion="polite" className={small}>
          {WORDS.translation[said]}
        </Text>
      )}
      <Words
        blocks={blocks}
        language={shown.language}
        dir={dir}
        television={television}
        lands={opened}
      />
      {television && (
        <Text className={small}>{review.url.replace('https://', '')}</Text>
      )}
      <View className="flex-row flex-wrap gap-3">
        {locked && (
          <Action onPress={() => setOpened(true)}>{WORDS.spoilers}</Action>
        )}
        {turn && <Action onPress={press}>{WORDS.translation[turn]}</Action>}
        {elsewhere && others.chrome && (
          <Action onPress={inChrome}>{APP_TITLE_PAGE.translateInChrome}</Action>
        )}
        {elsewhere && others.google && (
          <Action onPress={() => translator.open(textToSend(review, opened))}>
            {APP_TITLE_PAGE.translateElsewhere}
          </Action>
        )}
        {!television && (
          <Choice
            quiet
            accessibilityLabel={WORDS.of(WORDS.open, review.author)}
            onPress={() => visit(review.url)}
          >
            <Text className={link}>{WORDS.open}</Text>
          </Choice>
        )}
      </View>
    </>
  )
}

const Words = ({
  blocks,
  lands,
  ...text
}: {
  blocks: readonly PlacedBlock[]
  language: string
  dir: 'ltr' | 'rtl'
  television: boolean
  /** The button of the spoilers goes with its press: the remote stands on
   * what it opened. */
  lands: boolean
}) => (
  <View>
    {blocks.map((block, at) => (
      <ReadingRow
        key={block.at}
        television={text.television}
        preferred={lands && at === 0}
        // The phone's screen reader stops at each link of the text.
        accessible={false}
        className={cn('mx-[-3px]', READING)}
      >
        <Block block={block} {...text} />
      </ReadingRow>
    ))}
  </View>
)

const LOOKS = {
  text: 'text-body-m text-fg',
  heading: 'text-title-s text-fg',
  quote: 'border-l border-line-strong pl-3 text-body-m text-fg-2',
  item: 'pl-3 text-body-m text-fg',
} as const

/** The looks of a text read from the right. */
const FROM_RIGHT = {
  text: '',
  heading: '',
  quote: 'border-l-0 border-r pl-0 pr-3',
  item: 'pl-0 pr-3',
} as const

const Block = ({
  block: { kind, runs },
  language,
  dir,
  television,
}: {
  block: PlacedBlock
  language: string
  dir: 'ltr' | 'rtl'
  television: boolean
}) => (
  <ReviewText
    language={language}
    dir={dir}
    className={cn(LOOKS[kind], dir === 'rtl' && FROM_RIGHT[kind])}
  >
    {kind === 'item' && '• '}
    {runs.map((run) => (
      <Run key={run.at} run={run} television={television} />
    ))}
  </ReviewText>
)

function Run({
  run: { text, strong, em, href },
  television,
}: {
  run: ReviewRunView
  television: boolean
}) {
  const goes = href !== undefined && !television
  return (
    <Text
      className={cn(
        strong && 'font-bold',
        em && 'italic',
        goes && 'text-brand-ink underline',
      )}
      {...(goes && {
        accessibilityRole: 'link' as const,
        onPress: () => visit(href),
      })}
    >
      {text}
    </Text>
  )
}
