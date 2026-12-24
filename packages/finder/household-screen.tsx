// The Casa on the phone and the TV (#2988): who is in it and what it has,
// for anyone on the device, as the site's page opens. What changes it asks a
// Dono's code, one tap further (`manage.tsx`), and Ajustes técnicos, under
// it, says what is on and never what is saved.
import { Children, isValidElement, type ReactNode } from 'react'
import { View } from 'react-native'
import { ProfileAvatar } from './access'
import { HOUSEHOLDS } from './administration'
import { FinderDevice } from './device'
import type { Screen } from './app-screens'
import {
  HOUSEHOLD_PAGE,
  householdLines,
  managersLine,
  technicalLine,
  technicalRows,
  type HouseholdFilm,
  type HouseholdHome,
} from './household-page'
import { BackLink, ListRow, PageTitle, RowGroup } from './page-parts'
import { Artwork } from './cinema'
import { Text } from './ui/text'
import type { App } from './use-app'

type PageProps = {
  home: HouseholdHome
  back: () => void
  /** Asks a Dono's code, then opens the part by that name. */
  edit: (part: string) => void
  /** The row she came back from. */
  focus?: string
}

/** A row and, under it in the same box, the faces or the posters of what it
 * opens. */
function Part({ row, children }: { row: ReactNode; children?: ReactNode }) {
  const pictures = Children.toArray(children).filter(isValidElement)
  return (
    <View className="overflow-hidden rounded-md border border-line bg-raised p-[3px]">
      {row}
      {pictures.length > 0 && (
        <View className="flex-row flex-wrap gap-3 px-4 pt-1.5 pb-4">
          {pictures}
        </View>
      )}
    </View>
  )
}

/** The first posters of `films`. */
const covers = (films: readonly HouseholdFilm[] | null, count: number) =>
  films?.slice(0, count).map(({ film, title, poster }) => (
    <View key={film} className="w-16">
      <Artwork lettering film={{ id: film, title, poster }} />
    </View>
  ))

export function HouseholdFirstPage({
  home,
  origin,
  posters,
  back,
  edit,
  technical,
  focus = HOUSEHOLD_PAGE.members,
}: PageProps & {
  /** The app's address, where the Avatars are. */
  origin: string
  /** How many posters a part shows; none for a child's profile. */
  posters: number
  technical: () => void
}) {
  const lines = householdLines(home)
  const row = (title: string, detail: string, open?: () => void) => (
    <ListRow
      title={title}
      detail={detail}
      preferred={focus === title}
      onPress={open ?? (() => edit(title))}
    />
  )
  return (
    <>
      <BackLink label="Você" preferred={false} onPress={back} />
      <PageTitle>{home.name}</PageTitle>
      <View className="gap-3">
        <Part row={row(HOUSEHOLD_PAGE.members, lines.members)}>
          {home.members.map((member) => (
            <ProfileAvatar
              key={member.person}
              profile={member}
              size={40}
              origin={origin}
            />
          ))}
        </Part>
        <Part row={row(HOUSEHOLD_PAGE.services, lines.services)} />
        <Part row={row(HOUSEHOLD_PAGE.collection, lines.collection)}>
          {covers(home.collection, posters)}
        </Part>
        <Part row={row(HOUSEHOLD_PAGE.wanted, lines.wanted)}>
          {covers(home.wanted, posters)}
        </Part>
        <RowGroup>
          {row(HOUSEHOLDS.page.rename, 'O nome da Casa')}
          {row(
            HOUSEHOLD_PAGE.technical,
            technicalLine(home.technical),
            technical,
          )}
        </RowGroup>
      </View>
    </>
  )
}

export function HouseholdTechnicalPage({
  home,
  viewer,
  back,
  edit,
  focus,
}: PageProps & {
  /** The profile on the device; it reads as "você". */
  viewer?: string
}) {
  const rows = technicalRows(home.technical)
  return (
    <>
      <BackLink label={home.name} preferred={false} onPress={back} />
      <PageTitle>{HOUSEHOLD_PAGE.technical}</PageTitle>
      {/* Over the rows: the code asks one of them, and the TV's remote
          never stops on words under the last row. */}
      <Text className="text-body-m text-fg-2">
        {managersLine(home.members, viewer)}
      </Text>
      <RowGroup>
        {rows.map(({ id, title, detail }) => (
          <ListRow
            key={id}
            title={title}
            detail={detail}
            preferred={title === (focus ?? rows[0]!.title)}
            onPress={() => edit(title)}
          />
        ))}
      </RowGroup>
    </>
  )
}

/** The Casa's first page, or its Ajustes técnicos. */
export function householdPage(
  app: App,
  screen: Extract<Screen, { kind: 'household' }>,
) {
  const { administer, back, setScreen } = app
  const { id, home, menu, technical, focus } = screen
  const chooser = menu.back?.chooser
  const shared = {
    home,
    back,
    focus,
    edit: (section: string) =>
      administer(id, {
        household: { from: { ...screen, focus: section }, section },
      }),
  }
  if (technical)
    return <HouseholdTechnicalPage {...shared} viewer={chooser?.person} />
  return (
    <HouseholdFirstPage
      {...shared}
      origin={FinderDevice.origin}
      posters={chooser?.child ? 0 : FinderDevice.television ? 8 : 4}
      technical={() =>
        setScreen({ ...screen, technical: true, focus: undefined })
      }
    />
  )
}
