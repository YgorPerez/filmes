// The posters of Explorar and of a page of titles: a studio's (#3818) or a person's (#4518), which reads on as she
// scrolls.
import type { ReactElement, ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { HeldGrid } from './held-grid'
import { firstPosters, usePieces } from './in-pieces'
import type { Film } from './screens'
import { Busy, Failed } from './social-parts'
import { useNearEnd } from './use-near-end'
import { useViewport } from './viewport-root'

type Posters = { columns: number; cardWidth: number }

type Read = {
  /** Reads the next titles; none at the end. */
  more?: () => void
  reading: boolean
  /** The next ones did not come. */
  stopped: boolean
}

/** The posters, the lines under the fold right after the page (#4875). */
export function PosterGrid({
  cards,
  posters,
  landing,
  after,
}: {
  /** Each with its key. */
  cards: readonly ReactElement[]
  posters: Posters
  /** Where the TV's focus lands. */
  landing?: number
  /** Stands under the last line, and comes with it. */
  after?: ReactNode
}) {
  const { height } = useViewport()
  const drawn = usePieces(cards.length, {
    first: firstPosters(posters, height, landing),
    step: posters.columns,
  })
  return (
    <>
      <HeldGrid columns={posters.columns} count={Math.min(drawn, cards.length)}>
        <View className="flex-row flex-wrap gap-3">
          {cards.slice(0, drawn)}
        </View>
      </HeldGrid>
      {drawn >= cards.length && after}
    </>
  )
}

export function TitlesGrid({
  films,
  posters,
  landing,
  card,
  read,
}: {
  films: readonly Film[]
  posters: Posters
  /** The one the TV's focus lands on. */
  landing?: string
  card: (film: Film, index: number) => ReactElement
  read: Read
}) {
  return (
    <PosterGrid
      cards={films.map(card)}
      posters={posters}
      landing={films.findIndex(({ id }) => id === landing)}
      after={<End {...read} />}
    />
  )
}

/** What reads the next ones as she nears it. */
function End({ more, reading, stopped }: Read) {
  const end = useNearEnd(reading || stopped ? undefined : more)
  return (
    <>
      <View {...end} />
      {reading && <Busy />}
      {stopped && (
        <>
          <Failed>Não deu para trazer mais.</Failed>
          <Choice onPress={more}>
            <Text className={label}>Mais resultados</Text>
          </Choice>
        </>
      )}
    </>
  )
}
