// The card of a review in the rails of a title's page on the phone and the TV
// (#4536, spec #4515), as the site's (`frontend/src/ui/review-card.tsx`): large
// stars, up to four lines, who wrote it and the day. It is one button, which
// opens the whole text in a sheet; the text of a spoiler is not in it
// (`review-card.ts`).
import type { ReactNode } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { PreviewCard } from './preview-section'
import { reviewCardLabel, type ReviewCardView } from './review-card'
import { StarRow } from './star-scale'
import { TITLE_PAGE } from './title-page'
import { Avatar, AvatarFallback } from './ui/avatar'

const small = 'text-caption text-fg-2'

/** The side of the author's face, in dp. */
export const FACE = 32

/** The card's size: the stars, four lines, the author and the day, at her
 * phone's font size. */
export function useReviewCard() {
  const { fontScale } = useWindowDimensions()
  return { width: 294, height: 84 + 128 * fontScale }
}

export const ReviewCard = ({
  review,
  face,
  onPress,
}: {
  review: ReviewCardView
  /** Her Avatar or her initial, `FACE` wide. */
  face: ReactNode
  onPress: () => void
}) => {
  const { author, rating, day, text, language, dir, notice } = review
  return (
    <PreviewCard accessibilityLabel={reviewCardLabel(review)} onPress={onPress}>
      <View className="grow gap-2 rounded-md border border-line bg-raised p-4">
        {rating !== null && <StarRow rating={rating} />}
        {notice && (
          <Text numberOfLines={1} className={small}>
            {notice}
          </Text>
        )}
        {text === null ? (
          <View className="gap-1">
            <Text className="text-body-m text-fg-2">{TITLE_PAGE.spoiler}</Text>
            <Text className="text-body-m text-fg underline">
              {TITLE_PAGE.showSpoiler}
            </Text>
          </View>
        ) : (
          <ReviewText language={language} dir={dir} lines={notice ? 3 : 4}>
            {text}
          </ReviewText>
        )}
        <View className="mt-auto flex-row items-center gap-2.5">
          {face}
          <View className="flex-1">
            <Text numberOfLines={1} className="text-title-s text-fg">
              {author}
            </Text>
            <Text numberOfLines={1} className={small}>
              {day}
            </Text>
          </View>
        </View>
      </View>
    </PreviewCard>
  )
}

/** Android takes the direction from the first letter, which may be of the
 * film's name in English: this mark, which nobody sees or hears, is one from
 * the right. */
const RIGHT_MARK = '\u200f'

/** What someone wrote, in its language and from its side. */
export const ReviewText = ({
  language,
  dir,
  lines,
  className = 'text-body-m text-fg',
  children,
}: {
  language?: string
  dir: 'ltr' | 'rtl'
  lines?: number
  className?: string
  children: ReactNode
}) => (
  <Text
    accessibilityLanguage={language}
    numberOfLines={lines}
    className={className}
    style={dir === 'rtl' && { textAlign: 'right', writingDirection: 'rtl' }}
  >
    {dir === 'rtl' && RIGHT_MARK}
    {children}
  </Text>
)

/** The initial of someone who is no Pessoa of the Finder. */
export const StrangerFace = ({ name }: { name: string }) => (
  <Avatar alt={name} accessible={false} style={{ width: FACE, height: FACE }}>
    <AvatarFallback>
      <Text className="text-control-s text-fg-2" maxFontSizeMultiplier={1}>
        {Array.from(name)[0]?.toUpperCase()}
      </Text>
    </AvatarFallback>
  </Avatar>
)
