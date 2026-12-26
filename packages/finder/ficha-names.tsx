// A row of the Ficha técnica whose names have a page of their own on the phone (#3818): the countries, the languages
// and the studios, as the site's. One only TMDB knows has none and stays words. The TV keeps the whole row as words.
import { View } from 'react-native'
import { Choice, link } from './access'
import type { Facet } from './facet-page.ts'
import type { FichaRow } from './title-page.ts'
import { Text } from './ui/text'

export function FichaNames({
  role,
  links,
  open,
}: {
  role: string
  links: NonNullable<FichaRow['links']>
  open: (facet: Facet, name: string) => void
}) {
  return (
    <View className="flex-row gap-4 border-b border-line">
      <Text className="w-28 pt-3.5 text-caption text-fg-2">{role}</Text>
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-4">
        {links.map(({ name, facet }) =>
          facet ? (
            <Choice
              key={name}
              quiet
              accessibilityLabel={`${role}: ${name}`}
              onPress={() => open(facet, name)}
            >
              <Text className={link}>{name}</Text>
            </Choice>
          ) : (
            <Text key={name} className="py-3 text-body-m">
              {name}
            </Text>
          ),
        )}
      </View>
    </View>
  )
}
