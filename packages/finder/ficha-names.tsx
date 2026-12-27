// A country, language, studio or credit in Ficha técnica. Names without a destination remain text.
import { View } from 'react-native'
import { Choice, link } from './access'
import type { Facet } from './facet-page.ts'
import type { CreditVisit, FichaRow } from './title-page.ts'
import { Text } from './ui/text'

type Props = { role: string } & (
  | {
      links: NonNullable<FichaRow['links']>
      open: (facet: Facet, name: string) => void
    }
  | {
      credits: NonNullable<FichaRow['credits']>
      nav: { choose: (visit: CreditVisit) => void; returned?: CreditVisit }
      television: boolean
    }
)

export function FichaNames(props: Props) {
  const { role } = props
  const items =
    'links' in props
      ? props.links.map(({ name, facet }) => ({
          name,
          key: facet?.id ?? name,
          preferred: false,
          press: facet && (() => props.open(facet, name)),
        }))
      : props.credits.map(({ id, name }) => ({
          name,
          key: id ?? name,
          preferred:
            props.television &&
            props.nav.returned?.role === role &&
            props.nav.returned.id === id,
          press: id
            ? () => props.nav.choose({ id, name, role, offset: 0 })
            : undefined,
        }))
  return (
    <View
      className={
        'links' in props
          ? 'flex-row gap-4 border-b border-line'
          : 'flex-row gap-4'
      }
    >
      <Text className="w-28 pt-3.5 text-caption text-fg-2">{role}</Text>
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-4">
        {items.map(({ name, key, preferred, press }) =>
          press ? (
            <Choice
              key={key}
              quiet
              preferred={preferred}
              accessibilityLabel={role + ': ' + name}
              onPress={press}
            >
              <Text className={link}>{name}</Text>
            </Choice>
          ) : (
            <Text key={key} className="py-3 text-body-m">
              {name}
            </Text>
          ),
        )}
      </View>
    </View>
  )
}
