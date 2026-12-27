// "Ver toda a equipe" on the phone (#3814), as the site's: under the Ficha
// técnica, a sheet with everyone who worked on the title, by department, read
// when it opens. The list draws the rows near what she sees: a big film has
// hundreds. The TV has the Ficha's ten roles alone.
import { use, useCallback, useRef, useState } from 'react'
import { SectionList, Text, View } from 'react-native'
import { Choice, label } from './access'
import { FULL_CREW, type CrewPerson, type CrewSection } from './full-crew'
import { Image } from './image'
import type { CreditVisit } from './title-page'
import { PageSeen } from './page-seen'
import { ReadBody } from './title-fold-read'
import { Dialog, DialogContent } from './ui/dialog'
import { initialsOf } from './words'

export type CrewReader = {
  client: {
    fullCrew(person: string, film: string): Promise<readonly CrewSection[]>
  }
  person: string
  film: string
  open: boolean
  setOpen: (open: boolean) => void
  choose: (visit: CreditVisit) => void
  /** How far down the list she was, and that she is now at `y`. */
  scrolled: () => number
  scroll: (y: number) => void
}

/** The sheet over the title: the page of someone it names (#4518) opens with
 * it closed, and it is open again, where she left it, when she is back. */
export function useCrewSheet(
  openName: (visit: CreditVisit) => void,
): Pick<CrewReader, 'open' | 'setOpen' | 'choose' | 'scrolled' | 'scroll'> {
  const seen = use(PageSeen)
  const [open, setOpen] = useState(false)
  const [away, setAway] = useState(false)
  const at = useRef(0)
  const [was, setWas] = useState(seen)
  if (was !== seen) {
    setWas(seen)
    if (seen) setAway(false)
  }
  return {
    open: open && !away,
    scrolled: () => at.current,
    scroll: (y) => {
      at.current = y
    },
    setOpen: (next) => {
      at.current = 0
      setOpen(next)
    },
    choose: (visit) => {
      setAway(true)
      openName(visit)
    },
  }
}

export function FullCrew({
  client,
  person,
  film,
  open,
  setOpen,
  choose,
  scrolled,
  scroll,
}: CrewReader) {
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
              {(sections) => (
                <Crew
                  sections={sections}
                  choose={choose}
                  scrolled={scrolled}
                  scroll={scroll}
                />
              )}
            </ReadBody>
          </View>
        </DialogContent>
      </Dialog>
    </View>
  )
}

/** A row with a photo, in points; a larger font only makes it taller. */
const ROW = 72

function Crew({
  sections,
  choose,
  scrolled,
  scroll,
}: { sections: readonly CrewSection[] } & Pick<
  CrewReader,
  'choose' | 'scrolled' | 'scroll'
>) {
  const list = useRef<SectionList<CrewPerson>>(null)
  const [back] = useState(scrolled)
  const placed = useRef(back === 0)
  if (sections.length === 0)
    return <Text className="text-body-m text-fg-2">{FULL_CREW.none}</Text>
  return (
    <SectionList
      ref={list}
      className="grow-0"
      // Every row down to where she was, for the list to be that long.
      initialNumToRender={10 + Math.ceil(back / ROW)}
      // The rows under it come in batches: it goes on until it is there, or
      // until she scrolls.
      onContentSizeChange={() => {
        if (!placed.current)
          list.current
            ?.getScrollResponder()
            ?.scrollTo({ y: back, animated: false })
      }}
      onScrollBeginDrag={() => {
        placed.current = true
      }}
      onScroll={({ nativeEvent }) => {
        const { y } = nativeEvent.contentOffset
        if (y >= back - 1) placed.current = true
        if (placed.current) scroll(y)
      }}
      scrollEventThrottle={100}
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
      renderItem={({ item }) => <Row person={item} choose={choose} />}
    />
  )
}

function Row({
  person,
  choose,
}: { person: CrewPerson } & Pick<CrewReader, 'choose'>) {
  const { id, name, photo, jobs } = person
  const visit = id && { id, name, photo }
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
        <Text className={`text-body-m text-fg ${visit ? 'underline' : ''}`}>
          {name}
        </Text>
        <Text className="text-caption text-fg-2">{jobs}</Text>
      </View>
    </View>
  )
  return (
    <View className="border-b border-line">
      {visit ? (
        // The card's own padding goes outside, so every photo is on one line.
        <View className="-mx-1.5">
          <Choice
            card
            accessibilityLabel={`${name}, ${jobs}`}
            onPress={() => choose(visit)}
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
