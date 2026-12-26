// "Ver toda a equipe" on the phone (#3814), as the site's: under the Ficha
// técnica, a sheet with everyone who worked on the title, by department, read
// when it opens. The list draws the rows near what she sees: a big film has
// hundreds. The TV has the Ficha's ten roles alone.
import { useCallback, useState } from 'react'
import { SectionList, Text, View } from 'react-native'
import { Choice, label } from './access'
import { FULL_CREW, type CrewPerson, type CrewSection } from './full-crew'
import { Image } from './image'
import { ReadBody } from './title-fold-read'
import { Dialog, DialogContent } from './ui/dialog'
import { initialsOf } from './words'

export type CrewReader = {
  client: {
    fullCrew(person: string, film: string): Promise<readonly CrewSection[]>
  }
  person: string
  film: string
  /** Opens a page of the site: hers. */
  openWeb: (path: string) => void
}

export function FullCrew({ client, person, film, openWeb }: CrewReader) {
  const [open, setOpen] = useState(false)
  const read = useCallback(
    () => client.fullCrew(person, film),
    [client, person, film],
  )
  return (
    <View className="flex-row pt-4">
      <Choice onPress={() => setOpen(true)}>
        <Text className={label}>{FULL_CREW.open}</Text>
      </Choice>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="bottom">
          <View className="flex-row items-center justify-between gap-4 px-4 pt-4 pb-2">
            <Text
              accessibilityRole="header"
              className="shrink text-title-m text-fg"
            >
              {FULL_CREW.title}
            </Text>
            <Choice quiet onPress={() => setOpen(false)}>
              <Text className={label}>{FULL_CREW.close}</Text>
            </Choice>
          </View>
          <View className="shrink px-4 pb-4">
            <ReadBody failed={FULL_CREW.failed} read={read}>
              {(sections) => <Crew sections={sections} openWeb={openWeb} />}
            </ReadBody>
          </View>
        </DialogContent>
      </Dialog>
    </View>
  )
}

function Crew({
  sections,
  openWeb,
}: { sections: readonly CrewSection[] } & Pick<CrewReader, 'openWeb'>) {
  if (sections.length === 0)
    return <Text className="text-body-m text-fg-2">{FULL_CREW.none}</Text>
  return (
    <SectionList
      className="grow-0"
      sections={sections.map(({ title, people }) => ({ title, data: people }))}
      keyExtractor={({ key }) => String(key)}
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section: { title } }) => (
        <Text
          accessibilityRole="header"
          className="pt-4 pb-1 text-title-s text-fg"
        >
          {title}
        </Text>
      )}
      renderItem={({ item }) => <Row person={item} openWeb={openWeb} />}
    />
  )
}

function Row({
  person: { id, name, photo, jobs },
  openWeb,
}: { person: CrewPerson } & Pick<CrewReader, 'openWeb'>) {
  const row = (
    <View className="flex-row items-center gap-4 self-stretch py-2">
      {photo ? (
        <Image source={{ uri: photo }} className="size-14 rounded-full" />
      ) : (
        <View className="size-14 items-center justify-center rounded-full border border-line bg-sunken">
          <Text className="text-title-s text-fg-2">{initialsOf(name)}</Text>
        </View>
      )}
      <View className="flex-1">
        <Text className={`text-body-m text-fg ${id ? 'underline' : ''}`}>
          {name}
        </Text>
        <Text className="text-caption text-fg-2">{jobs}</Text>
      </View>
    </View>
  )
  return (
    <View className="border-b border-line">
      {id ? (
        // The card's own padding goes outside, so every photo is on one line.
        <View className="-mx-1.5">
          <Choice
            card
            accessibilityLabel={`${name}, ${jobs}`}
            onPress={() => openWeb('/nome/' + encodeURIComponent(id))}
          >
            {row}
          </Choice>
        </View>
      ) : (
        <View accessible>{row}</View>
      )}
    </View>
  )
}
