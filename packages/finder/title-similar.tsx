// Parecidos, the last part of a title's page on the phone and the TV (#2978, map
// #2937 D25), as the site's: what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it.
import { useEffect, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { BlockList } from './block-list'
import { blocksOf } from './blocks'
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
  kind,
  television,
  ask,
  open,
}: {
  titles: readonly TitleCard[]
  /** What the title they are like is. */
  kind: keyof typeof TITLE_PAGE.similar
  television: boolean
  /** Opens O que assistir? with the title as its Parecido. */
  ask: () => void
  open: (card: TitleCard) => void
}) {
  return (
    <View className="gap-3">
      <View className="flex-row">
        <Choice onPress={ask}>
          <Text className={label}>{TITLE_PAGE.similar[kind]}</Text>
        </Choice>
      </View>
      {television ? (
        <TvSimilar titles={titles} open={open} />
      ) : (
        <View className="mx-[-6px] flex-row flex-wrap gap-y-4">
          {titles.map((card) => (
            <SimilarCard key={card.id} card={card} width="w-1/3" open={open} />
          ))}
        </View>
      )}
    </View>
  )
}

function SimilarCard({
  card,
  width,
  open,
}: {
  card: TitleCard
  width: string
  open: (card: TitleCard) => void
}) {
  return (
    <View className={width + ' px-0.75'}>
      <Choice card onPress={() => open(card)}>
        <Poster film={card} />
      </Choice>
    </View>
  )
}

/** The height of a line of cards, before one is drawn. */
const lineRoom = () => 270

/** Four in a line, and only the lines near what she sees are drawn (#3966). */
function TvSimilar({
  titles,
  open,
}: {
  titles: readonly TitleCard[]
  open: (card: TitleCard) => void
}) {
  const lines = useMemo(() => blocksOf(titles, 4), [titles])
  return (
    <BlockList
      blocks={lines}
      roomOf={lineRoom}
      draw={({ items }) => (
        <View className="mx-[-6px] flex-row pb-4">
          {items.map((card) => (
            <SimilarCard key={card.id} card={card} width="w-1/4" open={open} />
          ))}
        </View>
      )}
    />
  )
}
