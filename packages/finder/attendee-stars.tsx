// Who was there and, once told, what each gave: Início's last Sessão and
// every row of the Sessões list, as the site's `attendee-stars.tsx`.
import { View } from 'react-native'
import { LAST_SESSION, type HomeAttendee } from './home-sessions'
import { Stars } from './star-scale'
import { Text } from './ui/text'

export function Attendees({ people }: { people: readonly HomeAttendee[] }) {
  return (
    <View className="flex-row flex-wrap gap-x-4 gap-y-1">
      {people.map((person) => (
        <View key={person.person} className="flex-row items-center gap-1">
          <Text className="text-body-m text-fg">{person.name}</Text>
          {person.rating !== undefined ? (
            <Stars rating={person.rating} />
          ) : (
            !!person.level && (
              <Text className="text-body-m text-fg-2">
                {LAST_SESSION.level(person)}
              </Text>
            )
          )}
        </View>
      ))}
    </View>
  )
}
