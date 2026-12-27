import { Text, View } from 'react-native'
import { CountryFlag } from './country-flag'
import { framed, framedLight, phone, tv } from './story-rooms'

// The countries' flags in the app (#4516), as the site's `ds/country-flag`: the picture the APK carries, or the code of
// a country that has none.

export default { title: 'Screens/Bandeiras' }

const COUNTRIES = [
  ['BR', 'Brasil'],
  ['US', 'Estados Unidos'],
  ['JP', 'Japão'],
  ['NP', 'Nepal'],
  ['XWG', 'Alemanha Ocidental'],
  ['SUHH', 'União Soviética'],
  ['XWW', 'Mundial'],
  // No country: its picture does not load.
  ['QQ', 'País sem bandeira'],
] as const

const Flags = () => (
  <View className="gap-6 p-4">
    {(['row', 'tile'] as const).map((size) => (
      <View key={size} className="flex-row flex-wrap gap-4">
        {COUNTRIES.map(([code, name]) => (
          <View
            key={code}
            className={size === 'row' ? 'flex-row items-center gap-2' : 'gap-1'}
          >
            <CountryFlag code={code} size={size} />
            <Text className="text-body-m text-fg">{name}</Text>
          </View>
        ))}
      </View>
    ))}
    <View className="w-60">
      <CountryFlag code="BR" size="card" />
    </View>
  </View>
)

type Play = { canvas: { findAllByText(text: string): Promise<HTMLElement[]> } }

/** The codes stand where there is no flag, one in each size, whole. */
const codes = async ({ canvas }: Play) => {
  for (const code of ['SU', 'XWW', 'QQ']) {
    const marks = await canvas.findAllByText(code)
    if (marks.length !== 2) throw new Error(`${code} is not in both sizes`)
    if (marks.some((mark) => mark.scrollWidth > mark.clientWidth))
      throw new Error(`${code} is cut`)
  }
}

export const Phone = {
  ...phone,
  decorators: [framed],
  render: () => <Flags />,
  play: codes,
}

export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: () => <Flags />,
}

export const TV = {
  ...tv,
  decorators: [framed],
  render: () => <Flags />,
  play: codes,
}
