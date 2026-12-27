// Notícias (#3850, #4537), on a film's page in the app, as the site's has them
// (frontend/src/ui/title-news.tsx): a rail of the Guardian's articles about the
// film, asked for as she comes near, with the spoiler warning over them. On the
// phone a card opens the article in her browser; on the TV, its QR.

import { use, useEffect, useState } from 'react'
import { Linking, Text, useWindowDimensions, View } from 'react-native'
import { cn } from './cn'
import { shortDate } from './dates'
import { reportFailure } from './failure-report'
import { GUARDIAN_LOGO } from './guardian-logo'
import { Image } from './image'
import {
  NEWS_HELD_MS,
  TITLE_NEWS,
  tvHeadlines,
  type NewsHeadline,
} from './news-headlines.ts'
import { readNewsPhoto } from './news-photo.ts'
import { PhoneLink } from './phone-link'
import { PreviewCard, PreviewReads, PreviewSection } from './preview-section'
import { toast } from './toast'

export type NewsClient = {
  titleNews(person: string, film: string): Promise<readonly NewsHeadline[]>
}

export function TitleNews({
  client,
  person,
  film,
  television,
}: {
  client: NewsClient
  person: string
  film: string
  television: boolean
}) {
  const name = `news ${film}`
  const reads = use(PreviewReads)
  const [round, setRound] = useState(0)
  const [reading, setReading] = useState<NewsHeadline>()
  const { photo, ...card } = useNewsCard()
  return (
    <>
      <PreviewSection
        key={round}
        name={name}
        words={TITLE_NEWS}
        read={async () => {
          const news = await client.titleNews(person, film)
          // Nobody may keep them for a day, and a page can stay open for one:
          // this one lets go of them, and asks again if she is still there.
          setTimeout(() => {
            reads.delete(name)
            setReading(undefined)
            setRound((n) => n + 1)
          }, NEWS_HELD_MS)
          return television ? tvHeadlines(news) : news
        }}
        card={card}
        television={television}
        above={() => (
          <Text className="text-body-m text-fg-2">
            {TITLE_NEWS.warning} {TITLE_NEWS.language}
          </Text>
        )}
        below={() => (
          <Image
            source={{ uri: GUARDIAN_LOGO }}
            accessibilityLabel={TITLE_NEWS.logo}
            accessible
            style={{ width: 140, height: 45 }}
          />
        )}
      >
        {(news) =>
          news.map((article) => (
            <PreviewCard
              key={article.url}
              accessibilityLabel={
                `${article.headline}, ${creditOf(article)}` +
                (television ? ', ler no celular' : '')
              }
              onPress={() =>
                television ? setReading(article) : openArticle(article)
              }
            >
              <Article article={article} photoHeight={photo} />
            </PreviewCard>
          ))
        }
      </PreviewSection>
      {reading && (
        <PhoneLink
          path={reading.url}
          title={reading.headline}
          detail="Leia o QR com a câmera do celular para abrir a matéria no The Guardian."
          close={() => setReading(undefined)}
        />
      )}
    </>
  )
}

const creditOf = ({ byline, date }: NewsHeadline) =>
  [byline, shortDate(date)].filter(Boolean).join(' · ')

const openArticle = ({ url }: NewsHeadline) =>
  void Linking.openURL(url).catch((error: unknown) => {
    toast('Não foi possível abrir a matéria.')
    reportFailure({ operation: 'action', error })
  })

/** The focus ring's room around a card. */
const RING = 6
/** The photo, 5 by 3, on a card at the usual font size. */
const PHOTO = { width: 276, height: 166 }
/** Between the photo, the headline and the credit. */
const GAPS = 16
/** Five lines of the headline and one of the credit (`text-title-s`,
 * `text-caption`). */
const WORDS = 5 * 20 + 16

/** The cards' size at her font size: larger letters get a wider card. */
function useNewsCard() {
  const { width: screen, fontScale } = useWindowDimensions()
  return {
    width: RING + Math.min(PHOTO.width * Math.max(1, fontScale), screen - 32),
    height: Math.ceil(RING + PHOTO.height + GAPS + WORDS * fontScale),
    photo: PHOTO.height,
  }
}

/** The words take the room they need, and the photo gives way: the Guardian's
 * terms want the headline whole. */
function Article({
  article,
  photoHeight,
}: {
  article: NewsHeadline
  photoHeight: number
}) {
  const { fontScale } = useWindowDimensions()
  const [failed, setFailed] = useState(false)
  const photo = failed ? null : article.photo
  return (
    <View
      className={cn(
        'grow',
        photo
          ? 'gap-2'
          : 'justify-between gap-3 rounded-md border border-line bg-raised p-3',
      )}
      style={{ flexBasis: 0 }}
    >
      {photo && (
        <View
          className="overflow-hidden rounded-md bg-sunken"
          style={{ height: photoHeight, flexShrink: 1 }}
        >
          <Photo key={photo} address={photo} setFailed={setFailed} />
        </View>
      )}
      <Text
        accessibilityLanguage="en"
        className={cn(
          'text-fg',
          photo || fontScale > 1.3 ? 'text-title-s' : 'text-title-m',
        )}
      >
        {article.headline}
      </Text>
      <Text className="text-caption text-fg-2">{creditOf(article)}</Text>
    </View>
  )
}

/** Never cropped: a credit may be in it. */
function Photo({
  address,
  setFailed,
}: {
  address: string
  setFailed: (failed: boolean) => void
}) {
  const [uri, setUri] = useState<string>()
  useEffect(() => {
    const asked = new AbortController()
    readNewsPhoto(address, asked.signal).then(
      (read) => !asked.signal.aborted && setUri(read),
      // The Guardian's picture, not ours: the card reads without it, and
      // nothing is lost that a report would help with.
      () => !asked.signal.aborted && setFailed(true),
    )
    return () => asked.abort()
  }, [address, setFailed])
  return (
    uri && (
      <Image
        source={{ uri }}
        accessible={false}
        resizeMode="contain"
        onError={() => setFailed(true)}
        className="absolute inset-0"
      />
    )
  )
}
