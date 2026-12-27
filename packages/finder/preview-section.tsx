// The frame of a long section of a title's page on the phone and the TV
// (#4517, spec #4515): its title, a rail of cards that rolls sideways, "Ver
// tudo" and the sheet it opens. The list is asked for once, when the section
// comes near the screen. The rail's height is known before the list is, so the
// page stays still whether it loads, comes or fails. The section takes the
// width it is given and knows nothing of what is beside it. The site's is
// `frontend/src/ui/preview-section.tsx`.
//
// By the remote: the rail holds Right on its last card, Up from any card goes
// to "Ver tudo", which is over the end of the row, and Down leaves for the next
// section. While the list is on its way the rail is one stop, so Down never
// jumps over the section, and the first card takes the remote from it.
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import {
  ScrollView,
  Text,
  TVFocusGuideView,
  useWindowDimensions,
  View,
} from 'react-native'
import { Choice, FillsCell, label, link } from './access'
import { readFailed } from './failure-report'
import { PartNotOpened } from './not-opened'
import type { FocusGuide, ScrollNode, ViewNode } from './native-refs'
import { ReadingRow, SectionTitle } from './page-parts'
import { PREVIEW, type PreviewWords } from './preview-words'
import { Dialog, DialogContent } from './ui/dialog'
import { pageFrame } from './page-frame'
import { PageSeen } from './page-seen'
import { Skeleton } from './ui/skeleton'
import { PageFrameContext } from './use-landing'
import { useNearEnd } from './use-near-end'
import { useViewport } from './viewport-root'

/** The size of the section's cards, focus ring and all, in dp. A card's words
 * must fit in it at any font size (`useTextCard`). */
type CardSize = { readonly width: number; readonly height: number }

type Kept = {
  readonly asked: Promise<readonly unknown[]>
  list?: readonly unknown[]
}

/** The lists the page read, by section: the parts of a tab leave the page
 * while another is open (#3471), and come back with what they had. */
export const PreviewReads = createContext<Map<string, Kept>>(new Map())

/** Between two cards, in dp. */
const GAP = 12

const Card = createContext<{
  size: CardSize
  television: boolean
  /** The remote was on the section while it had no card. */
  lands: boolean
  /** Whether it is near enough to the part of the rail in sight. */
  drawn: boolean
  /** The rail opens at it. */
  spot?: Ref<ViewNode>
  testID?: string
}>({
  size: { width: 0, height: 0 },
  television: false,
  lands: false,
  drawn: true,
})

/** The section's list, asked for once it is near; one the page has already is
 * not asked for. */
function useList<T extends readonly unknown[]>(
  name: string,
  read: T | (() => Promise<T>),
  near: boolean,
) {
  const reads = use(PreviewReads)
  // What the last try brought: no list, and it failed.
  const [came, setCame] = useState<{ name: string; try: number; list?: T }>()
  const [attempt, retry] = useState(0)
  const asks = typeof read === 'function'
  const ask = useEffectEvent((): Kept => {
    const asked = reads.get(name) ?? {
      asked: (read as () => Promise<T>)().catch(readFailed),
    }
    reads.set(name, asked)
    return asked
  })
  useEffect(() => {
    if (!near || !asks) return
    let active = true
    const kept = ask()
    kept.asked.then(
      (list) => {
        kept.list = list
        if (active) setCame({ name, try: attempt, list: list as T })
      },
      // `readFailed` said why.
      () => {
        if (reads.get(name) === kept) reads.delete(name)
        if (active) setCame({ name, try: attempt })
      },
    )
    return () => {
      active = false
    }
  }, [near, asks, attempt, name, reads])
  const now = came?.name === name ? came : undefined
  return {
    list: asks ? (now?.list ?? (reads.get(name)?.list as T | undefined)) : read,
    failed: now?.try === attempt && !now.list,
    /** It failed, and may be on its way again. */
    hasFailed: !!now && !now.list,
    again: () => retry((n) => n + 1),
  }
}

export function PreviewSection<T extends readonly unknown[]>({
  name,
  words,
  read,
  known,
  card,
  television,
  start = 0,
  rail = '',
  sheet,
  above,
  below,
  children,
}: {
  /** Which section of the page it is, for `PreviewReads`. */
  name: string
  words: PreviewWords
  /** What asks for the list, or the list, when the page has it already. */
  read: T | (() => Promise<T>)
  /** How the list starts, when the page has that already: those cards are
   * there at once, and stay if the read fails. */
  known?: T
  card: CardSize
  television: boolean
  /** The card the rail opens at, all of one width, and which rail it is:
   * another one in its place, by a chip, opens at its own. */
  start?: number
  rail?: string
  /** The whole list, in the sheet of "Ver tudo"; without it, no button. */
  sheet?: (list: T) => ReactNode
  /** Over the rail and under it: chips, a warning, what a card opens in
   * place. Drawn before the list too, so that it can hold its own room. */
  above?: (list: T | undefined) => ReactNode
  below?: (list: T | undefined) => ReactNode
  /** The rail: a `PreviewCard` each. */
  children: (list: T) => readonly ReactNode[]
}) {
  // Off a page that says where it is (a sheet), it is near.
  const [near, setNear] = useState(use(PageFrameContext) === null)
  const place = useNearEnd(near ? undefined : () => setNear(true))
  const { list, failed, hasFailed, again } = useList(
    rail ? `${name} ${rail}` : name,
    read,
    near,
  )
  const [remote, setRemote] = useState(false)
  const [open, setOpen] = useState(false)
  // Under the page a card of the sheet opened, the sheet waits closed.
  const seen = use(PageSeen)
  if (list?.length === 0) return null
  const first = known?.length ? known : undefined
  const cards = list ?? first
  if (failed && !first && words.failed === undefined) return null
  const retry = () => {
    setRemote(true)
    again()
  }
  const failure = (
    <View className="items-start gap-2">
      {failed ? (
        <PartNotOpened again={again}>{words.failed}</PartNotOpened>
      ) : (
        <Text className="text-body-m text-fg-2">{PREVIEW.loading}</Text>
      )}
      <Choice preferred={remote} onPress={retry}>
        <Text className={label}>{PREVIEW.again}</Text>
      </Choice>
    </View>
  )
  return (
    <View {...place} className="gap-3">
      <TVFocusGuideView
        // With no "Ver tudo" to take the remote to, it would stop Down here.
        autoFocus={!!list && !!sheet}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}
      >
        <View className="flex-1">
          <SectionTitle>{words.title}</SectionTitle>
        </View>
        {sheet &&
          (list ? (
            <Choice
              quiet
              accessibilityLabel={PREVIEW.allOf(words.title)}
              onPress={() => setOpen(true)}
            >
              <Text className={link}>{PREVIEW.all}</Text>
            </Choice>
          ) : (
            <AllRoom />
          ))}
      </TVFocusGuideView>
      {above?.(list)}
      <View style={{ minHeight: card.height }}>
        {cards ? (
          <Rail
            key={rail}
            card={card}
            television={television}
            start={start}
            near={near}
            // What was read takes the remote from "Tentar de novo".
            lands={
              remote && list
                ? Math.min(first?.length ?? start, list.length - 1)
                : undefined
            }
            rest={
              list ? undefined : hasFailed ? (
                failure
              ) : (
                <Skeleton className="grow" />
              )
            }
          >
            {children(cards)}
          </Rail>
        ) : failed ? (
          failure
        ) : (
          <View onFocus={() => setRemote(true)} onBlur={() => setRemote(false)}>
            <Waiting
              name={words.title}
              card={card}
              television={television}
              lands={remote}
            />
          </View>
        )}
      </View>
      {below?.(list)}
      {list && sheet && (
        <PreviewSheet
          title={words.title}
          open={open && seen}
          close={() => setOpen(false)}
          television={television}
        >
          {sheet(list)}
        </PreviewSheet>
      )}
    </View>
  )
}

/** The sheet "Ver tudo" opens, or a card of its own. */
export const PreviewSheet = ({
  title,
  open,
  close,
  television,
  children,
}: {
  title: string
  open: boolean
  close: () => void
  television: boolean
  children: ReactNode
}) => (
  <Dialog open={open} onOpenChange={(next) => !next && close()}>
    <DialogContent
      side={television ? 'center' : 'bottom'}
      className={television ? 'max-w-4xl' : undefined}
    >
      <PageFrameContext value={null}>
        <View className="flex-row items-center justify-between gap-4 px-5 pt-4 pb-2">
          <View className="shrink">
            <SectionTitle>{title}</SectionTitle>
          </View>
          <Choice quiet preferred={television} onPress={close}>
            <Text className={label}>{PREVIEW.close}</Text>
          </Choice>
        </View>
        <SheetScroll>{children}</SheetScroll>
      </PageFrameContext>
    </DialogContent>
  </Dialog>
)

/** The sheet's own scroll, for what in it is drawn as she comes near. */
function SheetScroll({ children }: { children: ReactNode }) {
  const [frame] = useState(pageFrame)
  return (
    <ScrollView
      ref={(node) => frame.attach(node)}
      onScroll={frame.scrolled}
      scrollEventThrottle={64}
      className="shrink"
      contentContainerClassName="gap-3 px-5 pb-5"
      keyboardShouldPersistTaps="handled"
    >
      <PageFrameContext value={frame}>{children}</PageFrameContext>
    </ScrollView>
  )
}

/** The room of "Ver tudo" before it is there, as a quiet `Choice` takes it:
 * the title breaks in the same place before the list and after. */
const AllRoom = () => (
  <View
    aria-hidden
    className="my-[-3px] ml-[-9px] min-h-[50px] justify-center border-[3px] border-transparent px-1.5 opacity-0"
  >
    <Text className={link}>{PREVIEW.all}</Text>
  </View>
)

function Rail({
  card,
  television,
  start,
  near,
  lands,
  rest,
  children,
}: {
  card: CardSize
  television: boolean
  start: number
  /** The section is near the screen: before that, no card is drawn. */
  near: boolean
  /** The card that takes the remote as it comes. */
  lands: number | undefined
  /** In place of the cards that did not come yet. */
  rest?: ReactNode
  children: readonly ReactNode[]
}) {
  const step = card.width + GAP
  // The section is no wider than the screen.
  const view = Math.ceil(useViewport().width / step)
  const about = (at: number) => ({ from: at - view, to: at + 2 * view })
  const [drawn, setDrawn] = useState(about(start))
  const scroll = useRef<ScrollNode>(null)
  const guide = useRef<FocusGuide>(null)
  const spot = useRef<ViewNode>(null)
  useEffect(() => {
    if (start === 0) return
    // react-native-web has no `contentOffset`.
    scroll.current?.scrollTo({ x: start * step, animated: false })
    if (television && spot.current)
      guide.current?.setDestinations([spot.current])
  }, [television, start, step])
  return (
    <TVFocusGuideView
      ref={guide}
      autoFocus
      trapFocusRight
      // From here on it comes back to the card it was on.
      onFocus={() => guide.current?.setDestinations([])}
    >
      <ScrollView
        ref={scroll}
        role="list"
        horizontal
        showsHorizontalScrollIndicator={false}
        // A card's ring and its room, so that the first starts at the title.
        className="mx-[-6px]"
        contentContainerStyle={{ gap: GAP }}
        contentOffset={{ x: start * step, y: 0 }}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent }) => {
          const next = about(Math.floor(nativeEvent.contentOffset.x / step))
          setDrawn(({ from, to }) => ({
            from: Math.min(from, next.from),
            to: Math.max(to, next.to),
          }))
        }}
      >
        {children.map((each, at) => (
          <Card
            // The section's own key: each is a `PreviewCard`.
            key={(each as { key?: string }).key ?? at}
            value={{
              size: card,
              television,
              lands: at === lands,
              drawn: near && at >= drawn.from && at <= drawn.to,
              spot: at === start ? spot : undefined,
              testID: `preview-card-${at}`,
            }}
          >
            {each}
          </Card>
        ))}
        {rest && (
          <View className="p-[3px]" style={card}>
            {rest}
          </View>
        )}
      </ScrollView>
    </TVFocusGuideView>
  )
}

/** The rail before its list: the same cards, empty, and one stop. */
function Waiting({
  name,
  card: { width, height },
  television,
  lands,
}: {
  name: string
  card: CardSize
  television: boolean
  lands: boolean
}) {
  return (
    <ReadingRow
      television={television}
      preferred={lands}
      accessibilityLabel={`${name}, ${PREVIEW.loading}`}
      className="mx-[-6px] flex-row gap-3 overflow-hidden"
    >
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <View key={n} className="p-[3px]" style={{ width, height: height - 6 }}>
          <Skeleton className="grow" />
        </View>
      ))}
    </ReadingRow>
  )
}

/** One card of the rail, in the size the section gave: a button, or, with
 * nothing to press, words the remote stops on. What is in it is drawn as it
 * comes near, so that a long rail loads the pictures she gets to. */
export function PreviewCard({
  width,
  accessibilityLabel,
  expanded,
  onPress,
  children,
}: {
  /** For a card wider or narrower than the others. */
  width?: number
  /** All its picture and its words say. */
  accessibilityLabel: string
  /** Whether what it opens under the rail is open. */
  expanded?: boolean
  onPress?: () => void
  children: ReactNode
}) {
  const { size, television, lands, drawn, spot, testID } = use(Card)
  return (
    <View
      role="listitem"
      style={{ width: width ?? size.width, height: size.height }}
    >
      {onPress ? (
        <FillsCell value>
          <Choice
            ref={spot}
            testID={testID}
            card
            expanded={expanded}
            preferred={lands}
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
          >
            {drawn && children}
          </Choice>
        </FillsCell>
      ) : (
        <ReadingRow
          ref={spot}
          television={television}
          preferred={lands}
          accessibilityLabel={accessibilityLabel}
          className="grow p-[3px]"
        >
          {drawn && children}
        </ReadingRow>
      )}
    </View>
  )
}

/** The plain card's look: a name over a line about it. */
export const TextCard = ({
  name,
  detail,
}: {
  name: string
  detail: string
}) => (
  <View className="grow justify-between gap-1 rounded-md border border-line bg-raised p-3">
    <Text numberOfLines={2} className="text-title-s text-fg">
      {name}
    </Text>
    <Text numberOfLines={2} className="text-caption text-fg-2">
      {detail}
    </Text>
  </View>
)

/** Its size, with the two lines of each at her phone's font size. */
export function useTextCard(): CardSize {
  const { fontScale } = useWindowDimensions()
  return { width: 188, height: 40 + 84 * fontScale }
}
