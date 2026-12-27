// The top of the Ficha técnica (#4524) on the phone and the TV: who directed,
// wrote and scored the title as portraits, the studios as their logos and the
// countries as their flags, each a way to its page. The site's is
// `frontend/src/ui/ficha-pictures.tsx`.
import { use, useState, type ReactNode } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { Choice, link } from './access'
import { CountryFlag } from './country-flag'
import { Credits } from './credits'
import type { Facet } from './facet-page.ts'
import type { FichaPerson, fichaParts, FichaTiles } from './ficha.ts'
import { ReadingRow } from './page-parts'
import { PersonPortrait } from './person-portrait'
import { StudioLogo } from './studio-logo'
import { moreNames } from './title-page.ts'

type Parts = Pick<
  ReturnType<typeof fichaParts>,
  'people' | 'studios' | 'countries'
>

/** The room between two cards, and a card's: three on a phone, as in "Toda a
 * equipe", and fewer with a large font. */
const GAP = 4
function useCardWidth(television: boolean) {
  const { fontScale } = useWindowDimensions()
  return television ? 124 : fontScale < 1.3 ? 109 : 168
}

/** A line of cards, which wraps. A card's focus ring goes out of the margin. */
const Cards = ({ children }: { children: ReactNode }) => (
  <View className="mx-[-6px] flex-row flex-wrap" style={{ gap: GAP }}>
    {children}
  </View>
)

export function FichaPictures({
  people,
  studios,
  countries,
  television,
  all,
  show,
  open,
}: Parts & {
  television: boolean
  /** Everyone, not the first three of each role. */
  all: boolean
  show: () => void
  open?: (facet: Facet, name: string, role: string) => void
}) {
  if (!people.few.length && !studios && !countries) return null
  const tiles = { television, open }
  return (
    <View className="gap-4">
      {people.few.length > 0 && (
        <People {...people} television={television} all={all} show={show} />
      )}
      {studios && (
        <Tiles {...tiles} row={studios}>
          {({ name, logo }, links) => (
            <StudioLogo name={name} logo={logo} links={links} />
          )}
        </Tiles>
      )}
      {countries && (
        <Tiles {...tiles} row={countries}>
          {({ name, code }, links) => (
            <View className="gap-1.5">
              {code && <CountryFlag code={code} size="tile" />}
              <Text
                className={
                  links
                    ? 'text-control-s text-brand-ink'
                    : 'text-control-s text-fg'
                }
              >
                {name}
              </Text>
            </View>
          )}
        </Tiles>
      )}
    </View>
  )
}

function People({
  few,
  more,
  television,
  all,
  show,
}: Parts['people'] & {
  television: boolean
  all: boolean
  show: () => void
}) {
  const nav = use(Credits)
  const width = useCardWidth(television)
  const [asked, setAsked] = useState(false)
  const back = nav?.returned
  /** Whether the TV is back from her page. */
  const returned = ({ id, roles }: FichaPerson) =>
    id !== undefined &&
    back?.id === id &&
    !!back.role &&
    roles.includes(back.role)
  const folded = more.length > 0 && !all && !more.some(returned)
  return (
    <View>
      <Cards>
        {(folded ? few : [...few, ...more]).map((person) => {
          const { key, id, name, photo, roles } = person
          return (
            <PersonPortrait
              key={key}
              name={name}
              detail={roles.join(', ')}
              photo={photo}
              width={width}
              television={television}
              // The remote was on the button, which is gone.
              preferred={
                television &&
                (returned(person) || (asked && person === more[0]))
              }
              onPress={
                id && nav
                  ? () => nav.choose({ id, name, photo, role: roles[0]! })
                  : undefined
              }
            />
          )
        })}
      </Cards>
      {folded && (
        <View className="flex-row">
          <Choice
            quiet
            accessibilityLabel={'Equipe principal: ' + moreNames(more.length)}
            onPress={() => {
              setAsked(true)
              show()
            }}
          >
            <Text className={link}>{moreNames(more.length)}</Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

type Item = FichaTiles['links'][number]

/** The studios or the countries, under what they are. */
function Tiles({
  row: { label: role, links },
  television,
  open,
  children,
}: {
  row: FichaTiles
  television: boolean
  open?: (facet: Facet, name: string, role: string) => void
  /** What each is drawn as, and whether it opens a page. */
  children: (item: Item, links: boolean) => ReactNode
}) {
  const back = use(Credits)?.returned
  const width = useCardWidth(television)
  return (
    <View className="gap-1">
      <Text className="text-caption text-fg-2">{role}</Text>
      <Cards>
        {links.map((item) => {
          const { name, facet } = item
          const spoken = role + ': ' + name
          const inner = (
            <View style={{ width: width - 12 }}>
              {children(item, !!(facet && open))}
            </View>
          )
          return (
            <View key={facet?.id ?? name} style={{ width }}>
              {facet && open ? (
                <Choice
                  card
                  width={width}
                  preferred={
                    television && back?.role === role && back.id === facet.id
                  }
                  accessibilityLabel={spoken}
                  accessibilityHint="Abrir a página"
                  onPress={() => open(facet, name, role)}
                >
                  {inner}
                </Choice>
              ) : (
                <ReadingRow
                  television={television}
                  accessibilityLabel={spoken}
                  className="p-[3px]"
                >
                  {inner}
                </ReadingRow>
              )}
            </View>
          )
        })}
      </Cards>
    </View>
  )
}
