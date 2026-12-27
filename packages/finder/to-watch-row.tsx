// Para ver in the phone's Você (#3684): the first posters of the page and the way to it.
import { View } from 'react-native'
import { Choice } from './access'
import { TitleCard } from './cinema'
import { SectionHead } from './profile-top'
import { cardLabel } from './title-card'
import type { ToWatchCard, ToWatchView } from './to-watch'
import { TO_WATCH } from './to-watch-words'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'
import { useWideRow } from './use-wide-row'

export function ToWatchRow({
  view,
  all,
  press,
}: {
  /** `busy` on its way; `failed`, only the way to the page is left. */
  view: ToWatchView | 'busy' | 'failed'
  all: () => void
  press: (film: ToWatchCard) => void
}) {
  const wide = useWideRow()
  const count = wide ? 6 : 3
  const cell = wide ? 'w-1/6' : 'w-1/3'
  return (
    <View className="gap-2">
      <SectionHead
        title={TO_WATCH.title}
        action={TO_WATCH.all}
        label={TO_WATCH.allLabel}
        onPress={all}
      />
      {view === 'busy' && (
        <View className="-mx-1.5 flex-row" accessibilityState={{ busy: true }}>
          {Array.from({ length: count }, (_, i) => (
            <View key={i} className={cell + ' p-1.5'}>
              <Skeleton className="aspect-[2/3] rounded-sm" />
            </View>
          ))}
        </View>
      )}
      {typeof view === 'object' &&
        (view.films.length ? (
          // A card's box holds its focus ring, as in the Diário's grid.
          <View className="-mx-1.5 flex-row">
            {view.films.slice(0, count).map((film) => (
              <View key={film.id} className={cell}>
                <Choice
                  card
                  accessibilityLabel={cardLabel(film)}
                  onPress={() => press(film)}
                >
                  <TitleCard film={film} caption={false} lettering />
                </Choice>
              </View>
            ))}
          </View>
        ) : (
          <Text className="text-body-m text-fg-2">
            {view.aside ? TO_WATCH.onlyAside : TO_WATCH.empty.body}
          </Text>
        ))}
    </View>
  )
}
