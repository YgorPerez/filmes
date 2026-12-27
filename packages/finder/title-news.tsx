// Notícias (#3850, spec #3810), on a film's page on the phone, as the site's has them (frontend/src/ui/title-news.tsx):
// the Guardian's headlines about the film, read when she opens the section, with the spoiler warning over them. A tap
// opens the article in her browser. The TV has no such section.

import { useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { Choice } from './access'
import { shortDate } from './dates'
import { GUARDIAN_LOGO } from './guardian-logo'
import { Image } from './image'
import { ListRow } from './page-parts'
import { Busy } from './social-parts'
import { TITLE_NEWS, type NewsHeadline } from './news-headlines.ts'
import type { Unfolded } from './use-unfolded'

const quiet = 'text-body-m text-fg-2'

export type NewsClient = {
  titleNews(person: string, film: string): Promise<readonly NewsHeadline[]>
}

type Asked = { client: NewsClient; person: string; film: string }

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

function Headlines({ client, person, film }: Asked) {
  const [news, setNews] = useState<readonly NewsHeadline[] | 'failed'>()
  useEffect(() => {
    let active = true
    client.titleNews(person, film).then(
      (read) => active && setNews(read),
      // The request reports why; closing and opening asks again.
      () => active && setNews('failed'),
    )
    return () => {
      active = false
    }
  }, [client, person, film])
  if (!news) return <Busy />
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
        <Article key={article.url} {...article} />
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

function Article({ headline, byline, date, url }: NewsHeadline) {
  const details = [byline, shortDate(date)].filter(Boolean).join(' · ')
  return (
    <Choice
      card
      accessibilityLabel={`${headline}, ${details}`}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
    >
      <View className="gap-0.5">
        <Text accessibilityLanguage="en" className="text-body-l text-fg">
          {headline}
        </Text>
        <Text className="text-caption text-fg-2">{details}</Text>
      </View>
    </Choice>
  )
}
