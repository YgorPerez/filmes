// The posters of a page of titles, a studio's (#3818) or a person's (#4518), which reads on as she scrolls.
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { HeldGrid } from './held-grid'
import type { Film } from './screens'
import { Busy, Failed } from './social-parts'
import { useNearEnd } from './use-near-end'

export function TitlesGrid({
  films,
  columns,
  card,
  read: { more, reading, stopped },
}: {
  films: readonly Film[]
  columns: number
  card: (film: Film, index: number) => ReactNode
  read: {
    /** Reads the next titles; none at the end. */
    more?: () => void
    reading: boolean
    /** The next ones did not come. */
    stopped: boolean
  }
}) {
  const end = useNearEnd(reading || stopped ? undefined : more)
  return (
    <>
      <HeldGrid columns={columns} count={films.length}>
        <View className="flex-row flex-wrap gap-3">{films.map(card)}</View>
      </HeldGrid>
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
