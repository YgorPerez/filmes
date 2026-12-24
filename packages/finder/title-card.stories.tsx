import { View } from 'react-native'
import { TitleCard } from './cinema'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'
import { shelfCardWidth } from './viewport'

// The Finder's title card (#1973, #2151) on the phone and on the TV, beside
// the web's FinderCard it matches in `frontend/src/ui/title-card.stories.tsx`,
// the Web story of this same entry (#2771): a poster with a previsto
// under the Escolha do app seal, one she started, one she saw with her
// Nota, and a series without a poster on its next episode. Each at the
// width its shelf gives it.

export default { title: 'Screens/TitleCard' }

const SEAL = 'Escolha do app'

function Cards({ width }: { width: number }) {
  return (
    <View className="flex-row flex-wrap gap-3 p-4">
      {FILMS.map((film, index) => (
        <View key={film.id} style={{ width }}>
          <TitleCard film={film} seal={index ? undefined : SEAL} />
        </View>
      ))}
    </View>
  )
}

export const Phone = {
  ...phone,
  decorators: [framed],
  render: () => <Cards width={shelfCardWidth(412, false)} />,
}

export const TV = {
  ...tv,
  decorators: [framed],
  render: () => <Cards width={shelfCardWidth(960, true)} />,
}
