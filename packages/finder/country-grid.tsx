// "Ver tudo" by country (#4522) on the phone and the TV: a grid of flags with
// a search over it. A country opens under its row, one at a time. The order is
// the caller's. The site's is `frontend/src/ui/country-grid.tsx`. React Native
// has no grid: it counts its own columns.
import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, FillsCell } from './access'
import { cn } from './cn'
import { CountryFlag } from './country-flag'
import {
  COUNTRY_SEARCH,
  countriesFound,
  type CountryTile,
} from './country-search'
import { ReadingRow } from './page-parts'
import { TextField } from './text-field'

/** The least a tile is wide, in dp. */
const TILE = 112

export function CountryGrid<T extends CountryTile>({
  countries,
  television,
  children,
}: {
  countries: readonly T[]
  television: boolean
  /** What a country opens: words, one stop of the remote. */
  children: (country: T) => ReactNode
}) {
  const [typed, type] = useState('')
  const [open, setOpen] = useState<string>()
  // A sheet's, until the grid says how wide it is.
  const [columns, setColumns] = useState(television ? 7 : 3)
  const found = countriesFound(countries, typed)
  const rows = Array.from(
    { length: Math.ceil(found.length / columns) },
    (_, n) => found.slice(n * columns, (n + 1) * columns),
  )
  return (
    <>
      <TextField
        label={COUNTRY_SEARCH.label}
        television={television}
        returnKeyType="search"
        autoCorrect={false}
        value={typed}
        onChangeText={type}
      />
      {/* The focus ring's room around each tile is the space between them. */}
      <View
        className="-mx-1.5"
        onLayout={({ nativeEvent: { layout } }) =>
          setColumns(Math.max(1, Math.floor(layout.width / TILE)))
        }
      >
        <View accessibilityLiveRegion="polite">
          {found.length === 0 && (
            <Text className="px-1.5 text-body-m text-fg-2">
              {COUNTRY_SEARCH.none(typed)}
            </Text>
          )}
        </View>
        <FillsCell value>
          {rows.map((row) => {
            const shown = row.find(({ code }) => code === open)
            return (
              <View key={row[0]!.code}>
                <View className="flex-row">
                  {row.map(({ code, name, detail }) => (
                    <View key={code} style={{ width: `${100 / columns}%` }}>
                      <Choice
                        card
                        expanded={open === code}
                        accessibilityLabel={`${name}, ${detail}`}
                        onPress={() =>
                          setOpen(open === code ? undefined : code)
                        }
                      >
                        <View
                          className={cn(
                            'grow items-center gap-1 rounded-md border p-2 pt-3',
                            open === code
                              ? 'border-brand bg-brand-tint'
                              : 'border-line bg-raised',
                          )}
                        >
                          <CountryFlag code={code} size="tile" />
                          <Text className="text-center text-control-s text-fg">
                            {name}
                          </Text>
                          <Text className="text-center text-caption text-fg-2">
                            {detail}
                          </Text>
                        </View>
                      </Choice>
                    </View>
                  ))}
                </View>
                {shown && (
                  <ReadingRow
                    television={television}
                    className="mx-1.5 my-[3px] gap-1 bg-sunken p-3"
                  >
                    {children(shown)}
                  </ReadingRow>
                )}
              </View>
            )
          })}
        </FillsCell>
      </View>
    </>
  )
}
