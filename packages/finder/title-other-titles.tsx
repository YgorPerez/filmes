// "Outros títulos" on the phone (#3815), as the site's: closed, each name the
// title has in other countries over the countries that use it. The TV has none.
import { useCallback } from 'react'
import { Text, View } from 'react-native'
import { countriesLine, OTHER_TITLES, type OtherTitle } from './other-titles'
import { FoldRead } from './title-fold-read'

export type OtherTitlesClient = {
  otherTitles(person: string, film: string): Promise<readonly OtherTitle[]>
}

export function OtherTitles({
  client,
  person,
  film,
  open,
  turn,
}: {
  client: OtherTitlesClient
  person: string
  film: string
  open: boolean
  /** Opens it, or closes it. */
  turn: () => void
}) {
  const read = useCallback(
    () => client.otherTitles(person, film),
    [client, person, film],
  )
  return (
    <FoldRead
      title={OTHER_TITLES.title}
      failed={OTHER_TITLES.failed}
      open={open}
      turn={turn}
      read={read}
    >
      {(titles) => (
        <View>
          {titles.map((other) => (
            <View
              key={other.title}
              accessible
              // Each as wide as its words: a title in Arabic reads from the
              // right, and starts where the others do.
              className="items-start border-b border-line py-2"
            >
              {/* React Native has no way to tell TalkBack its language. */}
              <Text className="text-body-m text-fg">{other.title}</Text>
              <Text className="text-caption text-fg-2">
                {countriesLine(other)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </FoldRead>
  )
}
