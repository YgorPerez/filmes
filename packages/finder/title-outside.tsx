// The reviews from Trakt (#3833, spec #3810), below the Finder's Resenhas on a title's page, as the site has them
// (frontend/src/ui/outside-reviews.tsx): a rail of cards (#4536), asked for once as it comes near the screen, and each
// opens whole in a sheet. The TV reads them alone: it opens no page of another site. On the phone, one in another
// language opens in Google Tradutor (#3847).

import { useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { Choice, link } from './access'
import { cn } from './cn'
import {
  reading,
  type OutsideReviewView,
  type PlacedBlock,
  type ReviewRunView,
} from './outside-reviews'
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
import { TITLE_PAGE } from './title-page'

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
  television,
  translator = phoneTranslator,
}: {
  client: OutsideClient
  person: string
  film: string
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

/** A phone with nothing to open it stays on the page, as with every link of
 * the title. */
const visit = (url: string) => void Linking.openURL(url).catch(() => undefined)

/** Whether her phone translates `review`; the TV never does. */
function useTranslates(
  review: OutsideReviewView,
  television: boolean,
  translator: PhoneTranslator,
) {
  const [translates, setTranslates] = useState(false)
  const asks = !television && isForeign(review)
  useEffect(() => {
    if (!asks) return
    let here = true
    void translator.available().then((can) => {
      if (here) setTranslates(can)
    })
    return () => {
      here = false
    }
  }, [asks, translator])
  return translates
}

/** A whole one, in the sheet. On the TV each part of the text is a stop, so
 * that the remote scrolls it. */
function Review({
  review,
  television,
  translator,
}: {
  review: OutsideReviewView
  television: boolean
  translator: PhoneTranslator
}) {
  const [opened, setOpened] = useState(false)
  const { locked, dir, blocks } = reading(review, opened)
  const translates = useTranslates(review, television, translator)
  return (
    <>
      {review.rating !== null && <StarRow rating={review.rating} />}
      <Text className={small}>{outsideCard(review).day}</Text>
      <View>
        {blocks.map((block, at) => (
          <ReadingRow
            key={block.at}
            television={television}
            // The button goes with its press: the remote stands on what it
            // opened.
            preferred={opened && at === 0}
            // The phone's screen reader stops at each link of the text.
            accessible={false}
            className={cn('mx-[-3px]', READING)}
          >
            <Block
              block={block}
              language={review.language}
              dir={dir}
              television={television}
            />
          </ReadingRow>
        ))}
      </View>
      {television && (
        <Text className={small}>{review.url.replace('https://', '')}</Text>
      )}
      <View className="flex-row flex-wrap gap-3">
        {locked && (
          <Choice quiet onPress={() => setOpened(true)}>
            <Text className={link}>{WORDS.spoilers}</Text>
          </Choice>
        )}
        {translates && (
          <Choice
            quiet
            onPress={() => translator.open(textToSend(review, opened))}
          >
            <Text className={link}>{WORDS.translation.elsewhere}</Text>
          </Choice>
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
