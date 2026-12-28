// The reviews from Trakt (#3833, spec #3810), below the Finder's Resenhas on a title's page, as the site has them
// (frontend/src/ui/outside-reviews.tsx): a closed section that asks for them when she opens it. The TV reads them
// in place, including a local translation. Only a phone may open a fallback outside the app (#4360).
import { useTranslation } from './use-translation'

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
import { ListRow, READING, ReadingRow } from './page-parts'
import { phoneTranslator, type PhoneTranslator } from './phone-translator'
import { isForeign, textToSend } from './review-translation'
import { Busy, Failed } from './social-parts'
import { TITLE_PAGE } from './title-page'

const small = 'text-caption text-fg-2'
const WORDS = TITLE_PAGE.outside

export type OutsideClient = {
  outsideReviews(
    person: string,
    film: string,
  ): Promise<readonly OutsideReviewView[]>
}

/** The section's state, which the page keeps: Sobre may go while another
 * tab is open (#3471). */
export function useOutsideReviews(
  client: OutsideClient,
  person: string,
  film: string,
) {
  const [open, setOpen] = useState(false)
  const [reviews, setReviews] = useState<
    readonly OutsideReviewView[] | 'busy' | 'failed'
  >()
  const [taken, setTaken] = useState<Readonly<Record<number, number>>>({})
  const turn = () => {
    setOpen(!open)
    // One that failed is asked again when she opens it again.
    if (open || (reviews && reviews !== 'failed')) return
    setReviews('busy')
    client.outsideReviews(person, film).then(setReviews, () =>
      // The request reports why; here she opens it again.
      setReviews('failed'),
    )
  }
  return {
    film,
    open,
    turn,
    reviews,
    takenOf: (id: number) => taken[id] ?? 0,
    take: (id: number) =>
      setTaken((now) => ({ ...now, [id]: (now[id] ?? 0) + 1 })),
  }
}

export function OutsideReviews({
  show = false,
  read: { film, open, turn, reviews, takenOf, take },
  television,
  translator = phoneTranslator,
  names = [],
}: {
  show?: boolean
  read: ReturnType<typeof useOutsideReviews>
  television: boolean
  names?: readonly string[]
  translator?: PhoneTranslator
}) {
  const [chrome, setChrome] = useState(false)
  const [translates, setTranslates] = useState(false)
  useEffect(() => {
    if (!open || television) return
    let here = true
    void translator.browser?.available().then((can) => {
      if (here) setChrome(can)
    })
    void translator.available().then((can) => {
      if (here) setTranslates(can)
    })
    return () => {
      here = false
    }
  }, [open, television, translator])
  return (
    <View className="gap-2">
      <ListRow title={WORDS.title} expanded={open} onPress={turn} />
      {open && reviews === 'busy' && <Busy />}
      {open && reviews === 'failed' && <Failed>{WORDS.failed}</Failed>}
      {open && typeof reviews === 'object' && (
        <>
          {reviews.length === 0 && <Text className={small}>{WORDS.none}</Text>}
          {reviews.map((review) => (
            <Review
              key={review.id}
              review={review}
              taken={takenOf(review.id)}
              take={() => take(review.id)}
              television={television}
              browser={
                !television && chrome
                  ? () => translator.browser?.open(film, show)
                  : undefined
              }
              names={names}
              translator={translator}
              translate={translates ? translator.open : undefined}
            />
          ))}
        </>
      )}
    </View>
  )
}

/** A phone with nothing to open it stays on the page, as with every link of
 * the title. */
const visit = (url: string) => void Linking.openURL(url).catch(() => undefined)

function Review({
  review,
  taken,
  take,
  television,
  translate,
  browser,
  names,
  translator,
}: {
  names: readonly string[]
  browser: (() => void) | undefined
  translator: PhoneTranslator
  review: OutsideReviewView
  taken: number
  take: () => void
  television: boolean
  /** Opens a text in the phone's translator, when it has one. */
  translate: ((text: string) => void) | undefined
}) {
  const {
    shown,
    said,
    turn,
    press: translateHere,
  } = useTranslation(review, names, translator.inline ?? null)
  const { next, dir, blocks } = reading(shown, taken)
  const fallback =
    !television &&
    (!turn || said === 'failed') &&
    isForeign(review) &&
    blocks.length > 0
  // Its button may go with the press: the remote stands on what it opened.
  const [pressed, press] = useState(false)
  return (
    <View className="gap-1">
      <ReadingRow
        television={television}
        preferred={pressed}
        // The phone's screen reader stops at each link of the text.
        accessible={false}
        className={cn('mx-[-3px] gap-0.5', READING)}
      >
        <Text className="text-title-s text-fg">{review.author}</Text>
        <Text className={small}>{WORDS.when(review)}</Text>
        {said && (
          <Text accessibilityLiveRegion="polite" className={small}>
            {WORDS.translation[said]}
          </Text>
        )}
        {blocks.map((block) => (
          <Block
            key={block.at}
            block={block}
            language={shown.language}
            fromRight={dir === 'rtl'}
            television={television}
          />
        ))}
        {television && (
          <Text className={small}>{review.url.replace('https://', '')}</Text>
        )}
      </ReadingRow>
      <View className="flex-row flex-wrap gap-3">
        {next && (
          <Choice
            quiet
            accessibilityLabel={WORDS.of(WORDS.step[next], review.author)}
            onPress={() => {
              press(true)
              take()
            }}
          >
            <Text className={link}>{WORDS.step[next]}</Text>
          </Choice>
        )}
        {turn && blocks.length > 0 && (
          <Choice
            quiet
            accessibilityLabel={WORDS.of(
              WORDS.translation[turn],
              review.author,
            )}
            onPress={translateHere}
          >
            <Text className={link}>{WORDS.translation[turn]}</Text>
          </Choice>
        )}
        {fallback && browser && (
          <Choice
            quiet
            accessibilityLabel={WORDS.of(
              WORDS.translation.chrome,
              review.author,
            )}
            onPress={browser}
          >
            <Text className={link}>{WORDS.translation.chrome}</Text>
          </Choice>
        )}
        {fallback && translate && (
          <Choice
            quiet
            accessibilityLabel={WORDS.of(
              WORDS.translation.elsewhere,
              review.author,
            )}
            onPress={() => translate(textToSend(review, taken))}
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
    </View>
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
/** Android takes the direction from the first letter, which may be of the
 * film's name in English: this mark, which nobody sees or hears, is one from
 * the right. */
const RIGHT_MARK = '\u200f'

const Block = ({
  block: { kind, runs },
  language,
  fromRight,
  television,
}: {
  block: PlacedBlock
  language: string
  fromRight: boolean
  television: boolean
}) => (
  <Text
    accessibilityLanguage={language}
    className={cn(LOOKS[kind], fromRight && FROM_RIGHT[kind])}
    style={fromRight && { textAlign: 'right', writingDirection: 'rtl' }}
  >
    {fromRight && RIGHT_MARK}
    {kind === 'item' && '• '}
    {runs.map((run) => (
      <Run key={run.at} run={run} television={television} />
    ))}
  </Text>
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
