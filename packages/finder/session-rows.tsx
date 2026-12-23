// The rows of the Sessões list on the phone and the TV (#2981, map #2937
// D30), from the same model as the site's `session-list.tsx`: each leads
// with the poster of the film they saw or, before it is told, with its
// films'.
import { View } from 'react-native'
import { Attendees } from './attendee-stars'
import { Artwork, ProgressBar } from './cinema'
import { LAST_SESSION, type HomeAttendee } from './home-sessions'
import { SESSION_LIST, type SessionRow } from './session-list'
import { starsLabel } from './stars'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** "Você 4,5 estrelas": what she gave, as the row reads it out. */
const said = (person: HomeAttendee) =>
  [
    person.name,
    person.rating === undefined
      ? LAST_SESSION.level(person)
      : starsLabel(person.rating),
  ]
    .filter(Boolean)
    .join(' ')

/** The whole row in words, for the screen reader: it says the titles the
 * posters show. */
const rowLabel = (row: SessionRow, telling: boolean) =>
  [
    SESSION_LIST.headline(row),
    SESSION_LIST.caption(row, telling),
    ...(SESSION_LIST.listsPeople(row) ? row.people.map(said) : []),
    ...(row.chosen ? [] : row.films.map((film) => film.title)),
    row.more && SESSION_LIST.more(row.more),
  ]
    .filter(Boolean)
    .join(', ')

function Row({
  row,
  telling,
  open,
  preferred,
}: {
  row: SessionRow
  telling: boolean
  open: () => void
  preferred: boolean
}) {
  return (
    <Button
      size="row"
      focusable
      hasTVPreferredFocus={preferred}
      accessibilityLabel={rowLabel(row, telling)}
      onPress={open}
    >
      <View className="flex-row items-start gap-3">
        <View className="flex-row gap-1">
          {row.films.map((film) => (
            <View key={film.id} className="w-14">
              <Artwork film={film} lettering>
                {!!film.progress && (
                  <ProgressBar percent={Math.round(film.progress * 100)} />
                )}
              </Artwork>
            </View>
          ))}
          {/* They saw nothing: the slot, so the words line up. */}
          {row.films.length === 0 && (
            <View className="aspect-[2/3] w-14 rounded-sm bg-sunken" />
          )}
        </View>
        <View className="flex-1 gap-1">
          <Text variant="h3">{SESSION_LIST.headline(row)}</Text>
          <Text className="text-caption text-fg-2">
            {SESSION_LIST.caption(row, telling)}
          </Text>
          {SESSION_LIST.listsPeople(row) && <Attendees people={row.people} />}
          {!!row.more && (
            <Text className="text-caption text-fg-2">
              {SESSION_LIST.more(row.more)}
            </Text>
          )}
        </View>
      </View>
    </Button>
  )
}

/** The rows, in one column, or in two on the TV. */
export function SessionRows({
  rows,
  tv,
  open,
  telling = false,
}: {
  rows: readonly SessionRow[]
  tv: boolean
  open: (id: string) => void
  /** The page of the ones to tell, where the TV's focus lands on the first. */
  telling?: boolean
}) {
  return (
    // A row's box holds its focus ring: 3px of the gap on each side.
    <View className={tv ? '-mx-1 flex-row flex-wrap gap-y-2' : 'gap-2'}>
      {rows.map((row, index) => (
        <View key={row.id} className={tv ? 'w-1/2 px-1' : undefined}>
          <Row
            row={row}
            telling={telling}
            open={() => open(row.id)}
            preferred={telling && index === 0}
          />
        </View>
      ))}
    </View>
  )
}
