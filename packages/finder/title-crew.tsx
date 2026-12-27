// "Ver toda a equipe" (#3814, #4525) on the phone and the TV: under the Ficha
// técnica, a sheet with everyone who worked on the title, read when it opens.
// The departments are chips over the list: one leads to its department, and the
// list marks the one she is at. Each department has its portraits, then the
// names of whoever has no photo. A big film has hundreds of people, so only the
// lines near what she sees are drawn (`crew-list.ts` says where each one is).
//
// By the remote: OK on a chip lands on the first person of the department, and
// Back from the list goes to the chips, then out.
import {
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from 'react'
import {
  FlatList,
  ScrollView,
  Text,
  TVFocusGuideView,
  useWindowDimensions,
  View,
} from 'react-native'
import { Choice, label } from './access'
import {
  crewGrid,
  crewLines,
  departmentAt,
  GAP,
  lineAt,
  lineOf,
  type CrewLine,
} from './crew-list'
import { FULL_CREW, type CrewPerson, type CrewSection } from './full-crew'
import type { ScrollNode, ViewNode } from './native-refs'
import { PageSeen } from './page-seen'
import { PersonName, PersonPortrait } from './person-portrait'
import { ReadBody } from './read-body'
import type { CreditVisit } from './title-page'
import { Dialog, DialogContent } from './ui/dialog'
import { PageFrameContext } from './use-landing'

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
  /** Whose page the TV is back from, by its id. */
  returned?: string
}

/** The sheet over the title: the page of someone it names (#4518) opens with
 * it closed, and it is open again, where she left it, when she is back. The TV
 * mounts the title again, and `back` says whose page she comes from. */
export function useCrewSheet(
  openName: (visit: CreditVisit) => void,
  back?: CreditVisit,
): Omit<CrewReader, 'client' | 'person' | 'film'> {
  const seen = use(PageSeen)
  const from = back?.role === FULL_CREW.title ? back.id : undefined
  const [returned, setReturned] = useState(from)
  const [open, setOpen] = useState(from !== undefined)
  const [away, setAway] = useState(false)
  const at = useRef(0)
  const [was, setWas] = useState(seen)
  if (was !== seen) {
    setWas(seen)
    if (seen) setAway(false)
  }
  return {
    open: open && !away,
    returned,
    scrolled: () => at.current,
    scroll: (y) => {
      at.current = y
    },
    setOpen: (next) => {
      at.current = 0
      if (next) setReturned(undefined)
      setOpen(next)
    },
    choose: (visit) => {
      setAway(true)
      openName({ ...visit, role: FULL_CREW.title })
    },
  }
}

/** What the sheet asks of its list: to take the remote to the chips, which
 * says whether it did. */
type Chips = { reach: () => boolean }

export function FullCrew({
  client,
  person,
  film,
  television,
  open,
  setOpen,
  returned,
  ...list
}: CrewReader & { television: boolean }) {
  const read = useCallback(
    () => client.fullCrew(person, film),
    [client, person, film],
  )
  const chips = useRef<Chips>(null)
  const [cameBack] = useState(returned !== undefined)
  return (
    <View className="flex-row pt-4">
      <Choice
        // Under the sheet the TV comes back to: where closing it leaves her.
        preferred={television && cameBack}
        onPress={() => setOpen(true)}
      >
        <Text className={label}>{FULL_CREW.open}</Text>
      </Choice>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          side={television ? 'center' : 'bottom'}
          className={television ? 'max-w-4xl' : undefined}
          back={
            television
              ? () => {
                  if (!chips.current?.reach()) setOpen(false)
                }
              : undefined
          }
        >
          <PageFrameContext value={null}>
            <View className="flex-row items-center justify-between gap-4 px-4 pt-4 pb-2">
              <Text
                accessibilityRole="header"
                className="shrink text-title-m text-fg"
              >
                {FULL_CREW.title}
              </Text>
              <Choice
                quiet
                preferred={television}
                onPress={() => setOpen(false)}
              >
                <Text className={label}>{FULL_CREW.close}</Text>
              </Choice>
            </View>
            <View className="shrink px-4 pb-4">
              <ReadBody failed={FULL_CREW.failed} read={read}>
                {(sections) =>
                  sections.length === 0 ? (
                    <Text className="text-body-m text-fg-2">
                      {FULL_CREW.none}
                    </Text>
                  ) : (
                    <Crew
                      {...list}
                      ref={chips}
                      sections={sections}
                      returned={returned}
                      television={television}
                    />
                  )
                }
              </ReadBody>
            </View>
          </PageFrameContext>
        </DialogContent>
      </Dialog>
    </View>
  )
}

type ListProps = Pick<
  CrewReader,
  'choose' | 'scrolled' | 'scroll' | 'returned'
> & {
  ref: Ref<Chips>
  sections: readonly CrewSection[]
  television: boolean
}

/** The list, once its width is known. */
function Crew(props: ListProps) {
  const { fontScale } = useWindowDimensions()
  const [room, setRoom] = useState<number>()
  const { sections, television } = props
  const lines = useMemo(
    () =>
      room === undefined
        ? undefined
        : crewLines(sections, crewGrid({ room, fontScale, television })),
    [sections, room, fontScale, television],
  )
  return (
    <View
      className="shrink"
      // A card's focus ring goes out of the sheet's margin, on both sides.
      onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width + 12)}
    >
      {lines && <Lines {...props} lines={lines} />}
    </View>
  )
}

/** The lines drawn at first, more than any screen shows. */
const FIRST = 10

function Lines({
  ref,
  lines,
  sections,
  television,
  returned,
  choose,
  scrolled,
  scroll,
}: ListProps & { lines: readonly CrewLine[] }) {
  const list = useRef<FlatList<CrewLine>>(null)
  // Where it opens: the line of the one the TV is back from, or as far down as
  // the phone was.
  const [start] = useState(() => {
    const line = returned === undefined ? undefined : lineOf(lines, returned)
    const y = line === undefined ? scrolled() : lines[line]!.top
    return { y, line: lineAt(lines, y) }
  })
  const [current, setCurrent] = useState(lines[start.line]!.at)
  /** Who takes the remote as she is drawn. */
  const [landing, land] = useState<number | undefined>(() =>
    television
      ? (lines[start.line]!.people.find(({ id }) => id === returned)?.key ??
        (sections.length === 1 ? sections[0]!.people[0]?.key : undefined))
      : undefined,
  )
  /** Whether the list got to where it opens: its own first scroll goes to the
   * top of a line, and may come before this one or after it. */
  const placed = useRef(start.y === 0)
  const place = () => {
    if (!placed.current)
      list.current?.scrollToOffset({ offset: start.y, animated: false })
  }
  /** Where the last chip led: its department is the current one there, though
   * the list may end before it reaches the top. */
  const led = useRef<number>(undefined)
  const chips = useRef<ViewNode[]>([])
  const inList = useRef(false)
  useImperativeHandle(
    ref,
    () => ({
      reach: () => {
        const chip = chips.current[current]
        if (!inList.current || !chip) return false
        chip.requestTVFocus()
        return true
      },
    }),
    [current],
  )
  const lead = (at: number) => {
    const line = lines.findIndex((each) => each.at === at)
    const { top } = lines[line]!
    placed.current = true
    led.current = top
    setCurrent(at)
    list.current?.scrollToOffset({ offset: top, animated: false })
    if (television) land(lines[line + 1]?.people[0]?.key)
  }
  return (
    <>
      {sections.length > 1 && (
        <Departments
          sections={sections}
          current={current}
          chips={chips}
          television={television}
          preferred={television && returned === undefined}
          lead={lead}
          focused={() => {
            inList.current = false
          }}
        />
      )}
      <FlatList
        ref={list}
        className="mx-[-6px] shrink grow-0"
        data={lines}
        keyExtractor={({ kind, title, people }) =>
          kind === 'title' ? title : String(people[0]!.key)
        }
        getItemLayout={(_, index) => ({
          index,
          length: lines[index]!.height,
          offset: lines[index]!.top,
        })}
        initialScrollIndex={start.line || undefined}
        initialNumToRender={FIRST}
        // Two screens each way: a photo farther than that is not asked for.
        windowSize={5}
        // Android sends the remote away when the views it could go to leave.
        removeClippedSubviews={!television}
        onContentSizeChange={place}
        onLayout={place}
        onScrollBeginDrag={() => {
          placed.current = true
        }}
        onScroll={({ nativeEvent }) => {
          const { contentOffset, contentSize, layoutMeasurement } = nativeEvent
          // A list that left with the sheet may still say where it is, at the
          // top and with no size: where she was stays as she left it.
          if (layoutMeasurement.height === 0) return
          const { y } = contentOffset
          const end = contentSize.height - layoutMeasurement.height
          if (!placed.current) {
            placed.current = Math.abs(y - Math.min(start.y, end)) <= 1
            if (!placed.current) return place()
          }
          scroll(y)
          // The TV's is the department of whom the remote is on.
          if (television) return
          if (led.current !== undefined) {
            if (Math.abs(y - Math.min(led.current, end)) <= 1) return
            led.current = undefined
          }
          setCurrent(departmentAt(lines, y, layoutMeasurement.height))
        }}
        scrollEventThrottle={32}
        renderItem={({ item }) => (
          <Line
            line={item}
            television={television}
            landing={landing}
            choose={choose}
            focused={() => {
              inList.current = true
              land(undefined)
              if (television) setCurrent(item.at)
            }}
          />
        )}
      />
    </>
  )
}

/** The departments, one line that scrolls sideways after the current one. */
function Departments({
  sections,
  current,
  chips,
  television,
  preferred,
  lead,
  focused,
}: {
  sections: readonly CrewSection[]
  current: number
  chips: RefObject<ViewNode[]>
  television: boolean
  preferred: boolean
  lead: (at: number) => void
  focused: () => void
}) {
  const row = useRef<ScrollNode>(null)
  const places = useRef<number[]>([])
  useEffect(() => {
    const x = places.current[current]
    if (x !== undefined) row.current?.scrollTo({ x: x - 16, animated: false })
  }, [current])
  const line = (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      className="mx-[-16px]"
      contentContainerClassName="gap-2 px-4 py-[3px]"
    >
      {sections.map(({ title }, at) => (
        <View
          key={title}
          onFocus={focused}
          onLayout={({ nativeEvent }) => {
            places.current[at] = nativeEvent.layout.x
          }}
        >
          <Choice
            ref={(node) => {
              if (node) chips.current[at] = node
            }}
            compact
            selected={at === current}
            preferred={preferred && at === 0}
            accessibilityHint={FULL_CREW.chip}
            onPress={() => lead(at)}
          >
            <Text className={label}>{title}</Text>
          </Choice>
        </View>
      ))}
    </ScrollView>
  )
  return (
    <View className="shrink-0">
      {television ? (
        <TVFocusGuideView trapFocusLeft trapFocusRight>
          {line}
        </TVFocusGuideView>
      ) : (
        line
      )}
    </View>
  )
}

function Line({
  line: { kind, title, people, height, width },
  television,
  landing,
  choose,
  focused,
}: {
  line: CrewLine
  television: boolean
  landing: number | undefined
  choose: CrewReader['choose']
  focused: () => void
}) {
  if (kind === 'title')
    return (
      <View style={{ height }} className="justify-end px-1.5 pb-1">
        <Text accessibilityRole="header" className="text-title-s text-fg">
          {title}
        </Text>
      </View>
    )
  const person = ({ key, id, name, photo, jobs }: CrewPerson) => {
    const shown = {
      name,
      detail: jobs,
      width,
      television,
      preferred: landing === key,
      onPress: id ? () => choose({ id, name, photo }) : undefined,
    }
    return kind === 'faces' ? (
      <PersonPortrait key={key} {...shown} photo={photo} />
    ) : (
      <PersonName key={key} {...shown} />
    )
  }
  return (
    <View
      style={{ height, gap: GAP }}
      className="flex-row items-start"
      onFocus={focused}
    >
      {people.map(person)}
    </View>
  )
}
