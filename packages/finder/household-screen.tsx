// The Casa on the phone and the TV (#2988): who is in it and what it has,
// for anyone on the device, as the site's page opens. What changes it asks a
// Dono's code, one tap further (`manage.tsx`), and Ajustes técnicos, under
// it, says what is on and never what is saved.
import { Children, isValidElement, type ReactNode } from 'react'
import { View } from 'react-native'
import { ProfileAvatar } from './access'
import { HOUSEHOLDS } from './administration'
import { HouseholdEnter } from './household-enter'
import type { EnterSource } from './household-enter-source'
import {
  ENTER_WORDS,
  HOUSEHOLD_PAGE,
  householdLines,
  isDebridTitle,
  managersLine,
  technicalLine,
  technicalRows,
  type HouseholdFilm,
  type HouseholdHome,
} from './household-page'
import {
  BackLink,
  ListRow,
  PageTitle,
  RowGroup,
  SectionTitle,
} from './page-parts'
import { Artwork } from './cinema'
import { Text } from './ui/text'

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

/** Ajustes técnicos in the order of the site (#3206): Entrar na Casa, the
 * services and the devices. */
export function HouseholdTechnicalPage({
  home,
  viewer,
  back,
  edit,
  focus,
  enter,
  share,
}: PageProps & {
  /** The profile on the device; it reads as "você". */
  viewer?: string
  /** On the phone of a Dono with her own Conta: the password and the link. */
  enter?: EnterSource
  /** On the TV, in a Dono's profile: the QR of the link. */
  share?: () => void
}) {
  const rows = technicalRows(home.technical)
  const known = [ENTER_WORDS.share, ...rows.map(({ title }) => title)]
  // The debrid's row is named by the services in use, which may have changed.
  const debrid = rows.find(({ id }) => id === 'debrid')!.title
  const asked = focus && isDebridTitle(focus) ? debrid : focus
  const landing = asked && known.includes(asked) ? asked : rows[0]!.title
  const row = ({ id, title, detail }: (typeof rows)[number]) => (
    <ListRow
      key={id}
      title={title}
      detail={detail}
      preferred={title === landing}
      onPress={() => edit(title)}
    />
  )
  const [access, ...rest] = rows
  const entrance = (
    <RowGroup>
      {row(access!)}
      {share && home.technical.access && (
        <ListRow
          title={ENTER_WORDS.share}
          detail={ENTER_WORDS.shareOnTv}
          preferred={landing === ENTER_WORDS.share}
          onPress={share}
        />
      )}
    </RowGroup>
  )
  return (
    <>
      <BackLink label={home.name} preferred={false} onPress={back} />
      <PageTitle>{HOUSEHOLD_PAGE.technical}</PageTitle>
      {/* Over the rows: the code asks one of them, and the TV's remote
          never stops on words under the last row. */}
      <Text className="text-body-m text-fg-2">
        {managersLine(home.members, viewer)}
      </Text>
      {enter ? (
        <HouseholdEnter
          source={enter}
          name={home.name}
          change={() => edit(HOUSEHOLD_PAGE.access)}
          otherwise={entrance}
        />
      ) : (
        entrance
      )}
      <SectionTitle>{HOUSEHOLD_PAGE.services}</SectionTitle>
      <RowGroup>{rest.slice(0, -1).map(row)}</RowGroup>
      <RowGroup>{row(rest.at(-1)!)}</RowGroup>
    </>
  )
}
