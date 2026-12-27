// The Lançamentos in their sections (#4086), as the site's page lays them out.
import { Fragment, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { label } from './access'
import { SectionTitle } from './page-parts'
import type { sectionsOf } from './release-list'
import { Shelf, type Film } from './screens'

export type DrawnSection = Omit<
  ReturnType<typeof sectionsOf<Film>>[number],
  'films'
> & { readonly films: readonly Film[] }

/** Lines of posters the sections take: the last one of each may be short. */
export const linesOf = (sections: readonly DrawnSection[], columns: number) =>
  sections.reduce(
    (sum, { films }) => sum + Math.ceil(films.length / columns),
    0,
  )

export function ReleaseSections({
  sections,
  card,
}: {
  sections: readonly DrawnSection[]
  card: (film: Film) => ReactNode
}) {
  return (
    <View className="gap-section">
      {sections.map(({ key, title, count, empty, films }) => (
        <View key={key} className="gap-group">
          <View className="flex-row flex-wrap items-baseline gap-x-2">
            <SectionTitle>{title}</SectionTitle>
            {!!count && (
              <Text className="text-caption text-fg-2 tabular-nums">
                {count}
              </Text>
            )}
          </View>
          {films.length === 0 ? (
            <Text className={label}>{empty}</Text>
          ) : (
            <Shelf
              films={films}
              grid={(items, render) =>
                items.map((item, at) => (
                  <Fragment key={item.id + '/' + (item.newSeason ?? '')}>
                    {render(item, at)}
                  </Fragment>
                ))
              }
              card={card}
            />
          )}
        </View>
      ))}
    </View>
  )
}
