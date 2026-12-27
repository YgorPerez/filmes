// A country, language, studio or credit in Ficha técnica. Names without a destination remain text.
import { View } from 'react-native'
import { Choice, link } from './access'
import type { Facet } from './facet-page.ts'
import type { CreditVisit, FichaRow } from './title-page.ts'
import { Text } from './ui/text'

type Props = {
  role: string
  television: boolean
  /** The name the TV is back from, which takes the focus. */
  returned?: CreditVisit
} & (
  | {
      links: NonNullable<FichaRow['links']>
      open: (facet: Facet, name: string, role: string) => void
    }
  | {
      credits: NonNullable<FichaRow['credits']>
      choose: (visit: CreditVisit) => void
    }
)

export function FichaNames(props: Props) {
  const { role, television, returned } = props
  const landing = (id?: string) =>
    television && returned?.role === role && returned.id === id
  const items =
    'links' in props
      ? props.links.map(({ name, facet }) => ({
          name,
          key: facet?.id ?? name,
          preferred: !!facet && landing(facet.id),
          press: facet && (() => props.open(facet, name, role)),
        }))
      : props.credits.map(({ id, name }) => ({
          name,
          key: id ?? name,
          preferred: landing(id),
          press: id ? () => props.choose({ id, name, role }) : undefined,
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
