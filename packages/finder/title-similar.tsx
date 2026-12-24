// Parecidos, the last tab of a title's page on the phone and the TV (#2978, map
// #2937 D25), as the site's: what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it.
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { TitleCard as Poster } from './cinema'
import { pageKey, type PageEvent } from './page-cache'
import type { TitleCard } from './title-card.ts'
import { TITLE_PAGE } from './title-page.ts'

export type SimilarClient = {
  similarTitles(person: string, film: string): Promise<readonly TitleCard[]>
}

/** The titles most like the one she opened, once its page is up (`ready`);
 * none while they come, or when they cannot be read. */
export function useSimilarTitles({
  client,
  person,
  film,
  ready,
  listen,
}: {
  client: SimilarClient
  person: string
  film: string
  ready: boolean
  listen: (handler: (event: PageEvent) => void) => () => void
}) {
  const [titles, setTitles] = useState<readonly TitleCard[]>([])
  useEffect(() => {
    if (!ready) return
    let active = true
    const read = () =>
      void client.similarTitles(person, film).then(
        (found) => active && setTitles(found),
        () => undefined,
      )
    const key = pageKey('titulo', { person, film, part: 'similar' })
    const stop = listen((event) => {
      if (event.kind === 'fresh' && event.key === key) read()
    })
    read()
    return () => {
      active = false
      stop()
    }
  }, [client, person, film, ready, listen])
  return titles
}

export function SimilarTitles({
  titles,
  show,
  television,
  ask,
  open,
}: {
  titles: readonly TitleCard[]
  /** They are like a series. */
  show: boolean
  television: boolean
  /** Opens Pedir filme with the title as its Parecido. */
  ask: () => void
  open: (card: TitleCard) => void
}) {
  return (
    <View className="gap-3">
      <View className="flex-row">
        <Choice onPress={ask}>
          <Text className={label}>
            {TITLE_PAGE.similar[show ? 'show' : 'film']}
          </Text>
        </Choice>
      </View>
      <View className="mx-[-6px] flex-row flex-wrap gap-y-4">
        {titles.map((card) => (
          <View
            key={card.id}
            className={television ? 'w-1/5 px-0.75' : 'w-1/3 px-0.75'}
          >
            <Choice card onPress={() => open(card)}>
              <Poster film={card} />
            </Choice>
          </View>
        ))}
      </View>
    </View>
  )
}
