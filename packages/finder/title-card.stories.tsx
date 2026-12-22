import { View } from 'react-native'
import { TitleCard } from './cinema'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'

// The Finder's title card (#1973, #2151) on the phone and on the TV: a
// poster with a previsto, one she started, one she saw with her Nota, and a
// series without a poster on its next episode.

export default { title: 'Screens/TitleCard', decorators: [framed] }

function Cards({ width, onTv }: { width: number; onTv: boolean }) {
  return (
    <View className="flex-row flex-wrap gap-3 p-4">
      {FILMS.map((film) => (
        <View key={film.id} style={{ width }} className="gap-1">
          <TitleCard film={film} tv={onTv} />
        </View>
      ))}
    </View>
  )
}

export const Phone = {
  ...phone,
  render: () => <Cards width={144} onTv={false} />,
}

export const TV = { ...tv, render: () => <Cards width={180} onTv /> }
