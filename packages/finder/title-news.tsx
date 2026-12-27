// Notícias (#3850, spec #3810), on a film's page in the app, as the site's has them (frontend/src/ui/title-news.tsx):
// the Guardian's headlines about the film, read when she opens the section, with the spoiler warning over them. A tap
// opens the article in her browser. The TV offers its QR on demand.

import { useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { Choice } from './access'
import { shortDate } from './dates'
import { GUARDIAN_LOGO } from './guardian-logo'
import { Image } from './image'
import { ListRow } from './page-parts'
import { Skeleton } from './ui/skeleton'
import { PhoneLink } from './phone-link'
import { TITLE_NEWS, tvHeadlines, type NewsHeadline } from './news-headlines.ts'
import type { Unfolded } from './use-unfolded'

const quiet = 'text-body-m text-fg-2'

export type NewsClient = {
  titleNews(person: string, film: string): Promise<readonly NewsHeadline[]>
}

type Asked = {
  television: boolean
  client: NewsClient
  person: string
  film: string
}

/** The section, closed until she opens it; the page keeps it open while she
 * goes to another tab and back. */
export function TitleNews({
  unfolded,
  ...asked
}: Asked & { unfolded: Unfolded }) {
  const open = unfolded.has('news')
  return (
    <View className="gap-2">
      <ListRow
        title={TITLE_NEWS.title}
        expanded={open}
        onPress={() => unfolded.turn('news')}
      />
      {open && <Headlines {...asked} />}
    </View>
  )
}

function Headlines({ client, person, film, television }: Asked) {
  const [news, setNews] = useState<readonly NewsHeadline[] | 'failed'>()
  useEffect(() => {
    let active = true
    client.titleNews(person, film).then(
      (read) => active && setNews(television ? tvHeadlines(read) : read),
      // The request reports why; closing and opening asks again.
      () => active && setNews('failed'),
    )
    return () => {
      active = false
    }
  }, [client, person, film, television])
  if (!news)
    return (
      <View
        accessible
        accessibilityLabel="Carregando notícias"
        accessibilityState={{ busy: true }}
        className="gap-3"
      >
        {[0, 1, 2].map((i) => (
          <View key={i} className="gap-1">
            <Skeleton className="h-5 w-5/6" />
            <Skeleton className="h-4 w-1/3" />
          </View>
        ))}
      </View>
    )
  if (news === 'failed' || news.length === 0)
    return (
      <Text accessibilityLiveRegion="polite" className={quiet}>
        {news === 'failed' ? TITLE_NEWS.failed : TITLE_NEWS.none}
      </Text>
    )
  return (
    <View className="gap-3">
      <Text className={quiet}>
        {TITLE_NEWS.warning} {TITLE_NEWS.language}
      </Text>
      {news.map((article) => (
        <Article television={television} key={article.url} {...article} />
      ))}
      <Image
        source={{ uri: GUARDIAN_LOGO }}
        accessibilityLabel={TITLE_NEWS.logo}
        accessible
        style={{ width: 140, height: 45 }}
      />
    </View>
  )
}

function Article({
  headline,
  byline,
  date,
  url,
  television,
}: NewsHeadline & { television: boolean }) {
  const details = [byline, shortDate(date)].filter(Boolean).join(' · ')
  const content = (
    <View className="gap-0.5">
      <Text accessibilityLanguage="en" className="text-body-l text-fg">
        {headline}
      </Text>
      <Text className="text-caption text-fg-2">{details}</Text>
      {television && (
        <Text className="text-caption text-brand-ink">Ler no celular</Text>
      )}
    </View>
  )
  if (television)
    return (
      <PhoneLink
        path={url}
        title={headline}
        action={headline + ', ' + details + ', ler no celular'}
        detail="Leia o QR com a câmera do celular para abrir a matéria no The Guardian."
      >
        {content}
      </PhoneLink>
    )
  return (
    <Choice
      card
      accessibilityLabel={headline + ', ' + details}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
    >
      {content}
    </Choice>
  )
}
