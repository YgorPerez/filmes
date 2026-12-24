// The shared vote on the whole screen (#3313), as the site's deck
// (`frontend/src/ui/session-votes.tsx`): the header and where she is at the
// top, the four answers at the foot, and between them the card, as large as
// the room left. On the TV the answers stand beside the poster. What an answer
// or a gesture records is session-view.ts's; here is only how it looks.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  Animated,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from 'react-native'
import { Icon, IconButton, type AppIcon } from './app-icon'
import { Artwork } from './cinema'
import { cn } from './cn'
import { dark, large } from './home-hero'
import { useColors } from './palette'
import { PersonMark } from './person-mark'
import type { Film } from './screens'
import {
  cardNotes,
  reactionOptions,
  sharedQuestion,
  sharedSides,
  sharedVoting,
  voteLabel,
  type SessionCard,
  type SessionMember,
  type SharedChoice,
  type SharedStage,
} from './session-view'
import { theme } from './theme'
import { titleFacts } from './title-facts'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { pagePadding, type Size } from './viewport'
import { useInsets, useViewport } from './viewport-root'

/** The margin of what stands on the stage: the TV's page has its own. */
export const margin = (tv: boolean) => (tv ? '' : 'px-gutter')

export type Side = keyof (typeof sharedSides)['vote']

/** The four sides of the swipe (DESIGN.md), written out for Tailwind. */
const SIDES = {
  left: { fill: 'bg-swipe-no', on: 'text-on-swipe-no', ink: 'onSwipeNo' },
  down: {
    fill: 'bg-swipe-dislike',
    on: 'text-on-swipe-dislike',
    ink: 'onSwipeDislike',
  },
  up: { fill: 'bg-swipe-like', on: 'text-on-swipe-like', ink: 'onSwipeLike' },
  right: { fill: 'bg-swipe-yes', on: 'text-on-swipe-yes', ink: 'onSwipeYes' },
} as const

/** The answers in the site's order, each with its icon. */
const ANSWERS: readonly { side: Side; icon: AppIcon }[] = [
  { side: 'left', icon: 'close' },
  { side: 'down', icon: 'eyeCheck' },
  { side: 'up', icon: 'heart' },
  { side: 'right', icon: 'check' },
]

/** Which way a card goes, and how near it is to its end, from 0 to 1. */
type Cue = {
  side?: Side
  near: Animated.Value
  /** Letting go here answers. */
  answers: boolean
  /** The phone asks for no motion: only the colours answer. */
  still: boolean
}

/** The whole screen, the system's bars included: the colour of the side the
 * card goes to lies under everything. */
export function Stage({
  tv,
  cue,
  children,
}: {
  tv: boolean
  cue?: Cue
  children: ReactNode
}) {
  const insets = useInsets()
  return (
    <View
      className="flex-1"
      style={tv ? undefined : pagePadding(insets, false)}
    >
      {cue?.side && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              pointerEvents: 'none',
              opacity: cue.near.interpolate({
                inputRange: [0, 1],
                outputRange: [0, TINT],
              }),
            },
          ]}
        >
          <View className={cn('flex-1', SIDES[cue.side].fill)} />
        </Animated.View>
      )}
      {children}
    </View>
  )
}

/** How strong the screen's colour gets, as on the site. */
const TINT = 0.42

export function StageHeader({
  tv,
  back,
  backLabel,
  person,
  title,
  more,
  help,
}: {
  tv: boolean
  back?: () => void
  backLabel: string
  person?: Pick<SessionMember, 'initial' | 'color'>
  title?: string
  more?: { label: string; open: () => void }
  help?: { label: string; expanded?: boolean; open: () => void }
}) {
  return (
    <View
      className={cn('min-h-control flex-row items-center gap-2', margin(tv))}
    >
      {back && <IconButton icon="back" label={backLabel} onPress={back} />}
      {person && <PersonMark person={person} size="header" />}
      <View className="flex-1">
        {!!title && (
          <Text
            role="heading"
            numberOfLines={1}
            maxFontSizeMultiplier={1.6}
            className={tv ? 'text-title-l' : 'text-title-s'}
          >
            {title}
          </Text>
        )}
      </View>
      {more && (
        <IconButton
          icon="more"
          label={more.label}
          atEdge={!help}
          onPress={more.open}
        />
      )}
      {help && (
        <IconButton
          icon="help"
          label={help.label}
          atEdge
          expanded={help.expanded}
          onPress={help.open}
        />
      )}
    </View>
  )
}

/** Where she is in her turn, and what she may do about it at the right, the
 * pass always last (#2885). */
export function StageProgress({
  tv,
  at,
  total,
  undo,
  pass,
}: {
  tv: boolean
  /** From 1. */
  at: number
  total: number
  undo?: () => void
  pass?: { label: string; go: () => void }
}) {
  return (
    <View
      className={cn(
        'min-h-control flex-row flex-wrap content-center items-center gap-x-2',
        margin(tv),
      )}
    >
      <Text variant="small" className="tabular-nums">
        {sharedVoting.of(at, total)}
      </Text>
      <View
        accessible={false}
        className="h-1 min-w-8 flex-1 overflow-hidden rounded-full bg-sunken"
      >
        <View
          className="h-full rounded-full bg-brand"
          style={{ width: `${(at / total) * 100}%` }}
        />
      </View>
      {(undo || pass) && (
        <View className="ml-auto flex-row items-center">
          {undo && (
            <Button
              variant="quiet"
              focusable
              onPress={undo}
              className={cn(
                'ml-0 flex-row items-center gap-1',
                !pass && 'mr-[-9px]',
              )}
            >
              <Icon name="undo" className="size-5" />
              <Text className="text-control-s" maxFontSizeMultiplier={1.6}>
                Desfazer
              </Text>
            </Button>
          )}
          {pass && (
            <Button
              variant="quiet"
              focusable
              onPress={pass.go}
              className="mr-[-9px] ml-0"
            >
              <Text
                className="text-control-s text-brand-ink"
                maxFontSizeMultiplier={1.6}
              >
                {pass.label}
              </Text>
            </Button>
          )}
        </View>
      )}
    </View>
  )
}

/** Draws `children` once it knows the room they have. */
function Room({
  className,
  children,
}: {
  className?: string
  children: (room: Size) => ReactNode
}) {
  const [room, measure] = useState<Size>()
  return (
    <View
      className={cn('min-h-0 flex-1', className)}
      onLayout={({ nativeEvent: { layout } }) =>
        measure((was) =>
          was?.width === layout.width && was.height === layout.height
            ? was
            : { width: layout.width, height: layout.height },
        )
      }
    >
      {room && children(room)}
    </View>
  )
}

/** How tall a poster gets for its width: as it is, and on a tall phone up to
 * a little more, which cuts under 6% of each side and leaves no empty band. */
const WHOLE = 1.5
const TALLEST = 1.7

/** The largest poster in the room. */
function posterIn(room: Size, tallest: number): Size {
  const width = Math.max(
    0,
    Math.floor(Math.min(room.width, room.height / WHOLE)),
  )
  return {
    width,
    height: Math.floor(Math.min(room.height, width * tallest)),
  }
}

/** The poster in the middle of the room, or, `beside`, at the left of what
 * goes with it. */
export function PosterRoom({
  tv,
  beside,
  poster,
  children,
}: {
  tv: boolean
  beside: boolean
  poster: (size: Size) => ReactNode
  children?: ReactNode
}) {
  return (
    <Room className={cn('my-2', margin(tv))}>
      {({ width, height }) => {
        const inner = width - (tv ? 0 : 2 * theme.spacing.gutter)
        const size = posterIn(
          { width: beside ? inner * 0.44 : inner, height },
          beside ? WHOLE : TALLEST,
        )
        return beside ? (
          <View className="flex-1 flex-row items-center gap-section">
            {poster(size)}
            <View className="flex-1 gap-group">{children}</View>
          </View>
        ) : (
          <View className="flex-1 items-center justify-center">
            {poster(size)}
          </View>
        )
      }}
    </Room>
  )
}

/** The answers stand beside the poster on the TV and on a phone on its
 * side. */
export function useBeside(tv: boolean) {
  const { width, height } = useViewport()
  return tv || width > height
}

/** The title whole: a long one in the smaller of the two display sizes. */
function StageTitle({ children }: { children: string }) {
  return (
    <Text
      role="heading"
      className={children.length > 36 ? 'text-title-l' : 'text-display'}
      maxFontSizeMultiplier={1.3}
    >
      {children}
    </Text>
  )
}

/** The title, then the year, the length and the rest the card has. */
function CardWords({ film }: { film: VotedCard }) {
  const facts = titleFacts(film)
  return (
    <View className="gap-1">
      <StageTitle>{film.title}</StageTitle>
      {!!facts && <Text maxFontSizeMultiplier={1.5}>{facts}</Text>}
      {cardNotes(film).map((note) => (
        <Text key={note} variant="small" maxFontSizeMultiplier={1.5}>
          {note}
        </Text>
      ))}
    </View>
  )
}

export type VotedCard = Pick<
  SessionCard,
  | 'id'
  | 'title'
  | 'poster'
  | 'year'
  | 'runtimeMinutes'
  | 'seasonCount'
  | 'imdbRating'
  | 'kind'
  | 'anime'
  | 'nomination'
  | 'outsideRequest'
>

/** The poster over all the room it has, or the film's sign where there is
 * none. */
export function Poster({
  film,
  children,
}: {
  film: Pick<Film, 'id' | 'title' | 'poster'>
  children?: ReactNode
}) {
  return (
    <View className="h-full overflow-hidden rounded-md bg-sunken">
      {film.poster ? (
        <Artwork film={{ ...film, poster: large(film.poster) }} square fills>
          {children}
        </Artwork>
      ) : (
        <>
          <View className="flex-1 items-center justify-center">
            <Icon name="film" className="size-16 opacity-60" />
          </View>
          {children}
        </>
      )}
    </View>
  )
}

/** The dark room rising over the poster's foot, under the words. */
const SHADE = `linear-gradient(to bottom, ${dark(0)} 0%, ${dark(0.92)} 40%, ${dark(1)} 100%)`

/** The words over the poster's foot, on the phone held up. */
export function PosterWords({ children }: { children: ReactNode }) {
  return (
    <View
      className="absolute inset-x-0 bottom-0 px-4 pt-28 pb-4"
      style={{ backgroundImage: SHADE }}
    >
      {children}
    </View>
  )
}

/** The answer the card goes toward, written on it: the colour never says it
 * alone. */
export function Stamp({ side, children }: { side: Side; children: ReactNode }) {
  return (
    <View
      className={cn(
        'absolute top-4 rounded-sm px-3 py-1.5',
        STAMP_PLACE[side],
        SIDES[side].fill,
      )}
    >
      <Text
        maxFontSizeMultiplier={1.3}
        className={cn('text-title-l', SIDES[side].on)}
      >
        {children}
      </Text>
    </View>
  )
}

/** Away from the edge the card leaves by, as on the site. */
const STAMP_PLACE: Record<Side, string> = {
  right: 'left-4',
  left: 'right-4',
  up: 'top-1/3 self-center',
  down: 'self-center',
}

/** Whether the phone asks for no motion. */
export function useStill() {
  const [still, setStill] = useState(false)
  useEffect(() => {
    let active = true
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (active) setStill(reduced)
    })
    return () => {
      active = false
    }
  }, [])
  return still
}

/** The way a finger went, along the axis it moved most. */
function wayOf(x: number, y: number): Side {
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left'
  return y < 0 ? 'up' : 'down'
}

/** How far a drag goes to answer. */
const LINE = 48

/** How far it goes for the colour to be whole. */
const REACH = 2 * LINE

/** How far a card leaves the screen. */
const AWAY = 720

/** How long it takes to: the next one waits for it. */
export const LEAVES = 260

const OUT: Record<Side, { x: number; y: number }> = {
  left: { x: -AWAY, y: 0 },
  right: { x: AWAY, y: 0 },
  up: { x: 0, y: -AWAY },
  down: { x: 0, y: AWAY },
}

/** The card under her finger: where it is, the answer it goes toward, and
 * the ways out: `leave`, off the screen by its side, and `home`. */
export function useSwipe({
  tv,
  answer,
  short,
  onHold,
}: {
  tv: boolean
  answer: (side: Side) => void
  /** Let go before the line. */
  short?: () => void
  onHold?: (held: boolean) => void
}) {
  const [pan] = useState(() => new Animated.ValueXY())
  const [near] = useState(() => new Animated.Value(0))
  const [cue, setCue] = useState<Omit<Cue, 'near' | 'still'>>({
    answers: false,
  })
  const still = useStill()
  const start = useRef({ pageX: 0, pageY: 0 })
  const point = (side: Side | undefined, answers: boolean) =>
    setCue((was) =>
      was.side === side && was.answers === answers ? was : { side, answers },
    )
  const moved = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const x = pageX - start.current.pageX
    const y = pageY - start.current.pageY
    const far = Math.max(Math.abs(x), Math.abs(y))
    return { x, y, far, side: wayOf(x, y) }
  }
  const home = () => {
    point(undefined, false)
    near.setValue(0)
    if (still) return pan.setValue({ x: 0, y: 0 })
    Animated.spring(pan, {
      toValue: { x: 0, y: 0 },
      friction: 7,
      useNativeDriver: true,
    }).start()
  }
  const leave = (side: Side) => {
    point(side, true)
    const ways = [
      Animated.timing(near, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
      ...(still
        ? []
        : [
            Animated.timing(pan, {
              toValue: OUT[side],
              duration: LEAVES,
              useNativeDriver: true,
            }),
          ]),
    ]
    Animated.parallel(ways).start()
  }
  const drop = () => {
    onHold?.(false)
    home()
  }
  return {
    cue: { ...cue, near, still },
    home,
    leave,
    style: {
      transform: [
        ...pan.getTranslateTransform(),
        {
          rotate: pan.x.interpolate({
            inputRange: [-AWAY, AWAY],
            outputRange: ['-24deg', '24deg'],
          }),
        },
      ],
    },
    handlers: {
      onStartShouldSetResponder: () => !tv,
      onResponderTerminationRequest: () => false,
      onResponderGrant: ({ nativeEvent }: GestureResponderEvent) => {
        onHold?.(true)
        start.current = nativeEvent
      },
      onResponderMove: (event: GestureResponderEvent) => {
        const { x, y, far, side } = moved(event)
        const across = side === 'left' || side === 'right'
        near.setValue(Math.min(1, far / REACH))
        if (!still) pan.setValue(across ? { x, y: 0 } : { x: 0, y })
        point(far > 8 ? side : undefined, far >= LINE)
      },
      onResponderTerminate: drop,
      onResponderRelease: (event: GestureResponderEvent) => {
        const { far, side } = moved(event)
        drop()
        if (far >= LINE) answer(side)
        else short?.()
      },
    },
  }
}

type Swipe = ReturnType<typeof useSwipe>

/** The top card, which her finger moves, over the one that comes after it. */
export function SwipeCard({
  swipe,
  size,
  stamp,
  behind,
  children,
}: {
  swipe: Swipe
  size: Size
  stamp: (side: Side) => string
  behind?: ReactNode
  children: ReactNode
}) {
  const { side, answers, near, still } = swipe.cue
  return (
    <View style={size}>
      {behind && (
        <Animated.View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[
            StyleSheet.absoluteFill,
            {
              pointerEvents: 'none',
              transform: still
                ? []
                : [
                    {
                      scale: near.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.94, 1],
                      }),
                    },
                  ],
            },
          ]}
        >
          {behind}
        </Animated.View>
      )}
      <Animated.View style={[{ flex: 1 }, swipe.style]} {...swipe.handlers}>
        {children}
        {side && answers && <Stamp side={side}>{stamp(side)}</Stamp>}
      </Animated.View>
    </View>
  )
}

type AnswersProps = {
  tv: boolean
  /** What each says to a screen reader. */
  name: (side: Side, words: string) => string
  /** The TV's remote starts here. */
  preferred?: Side
  /** The training shows which one it asks for. */
  shown?: Side
  busy?: boolean
  cue?: Cue
  press: (side: Side) => void
}

export const wordsOf = (side: Side) => voteLabel(sharedSides.vote[side], 'vote')

/** The four answers: round buttons in a line at the foot, or, on the TV, one
 * over the other beside the poster. */
export function Answers(props: AnswersProps) {
  const { tv, name, preferred, shown, busy = false, press } = props
  const { brandInk } = useColors()
  const common = (side: Side) => ({
    focusable: true,
    hasTVPreferredFocus: side === preferred,
    accessibilityLabel: name(side, wordsOf(side)),
    accessibilityState: { selected: side === shown, busy },
    onPress: () => press(side),
  })
  if (tv)
    return (
      <View className="gap-2">
        {ANSWERS.map(({ side, icon }) => (
          <Button
            key={side}
            {...common(side)}
            selected={side === shown}
            className="flex-row justify-start gap-3"
          >
            <Icon name={icon} color={side === 'up' ? brandInk : undefined} />
            <Text>{wordsOf(side)}</Text>
          </Button>
        ))}
      </View>
    )
  return (
    <View className="max-w-[420px] flex-row justify-between self-stretch">
      {ANSWERS.map(({ side, icon }) => (
        <Button
          key={side}
          variant="quiet"
          {...common(side)}
          className="m-[-3px] w-[70px] items-center gap-1.5 px-0 py-0 focus:bg-transparent active:bg-transparent active:opacity-82"
        >
          <AnswerFace {...props} side={side} icon={icon} />
          <Text className="text-caption" maxFontSizeMultiplier={1.6}>
            {wordsOf(side)}
          </Text>
        </Button>
      ))}
    </View>
  )
}

/** A round button, which takes its side's colour as the card goes there. */
function AnswerFace({
  side,
  icon,
  shown,
  cue,
}: Pick<AnswersProps, 'shown' | 'cue'> & { side: Side; icon: AppIcon }) {
  const colors = useColors()
  const near = cue?.side === side ? cue.near : undefined
  const lit = shown === side || (!!near && cue?.answers)
  const ink = side === 'up' ? colors.brandInk : colors.fg
  return (
    <Animated.View
      style={
        near &&
        !cue?.still && {
          transform: [
            {
              scale: near.interpolate({
                inputRange: [0, 1],
                outputRange: [1, 1.18],
              }),
            },
          ],
        }
      }
    >
      <View className="size-16 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-raised">
        {(near || shown === side) && (
          <Animated.View
            style={[StyleSheet.absoluteFill, { opacity: near ?? 1 }]}
          >
            <View className={cn('flex-1', SIDES[side].fill)} />
          </Animated.View>
        )}
        <Icon
          name={icon}
          color={lit ? colors[SIDES[side].ink] : ink}
          className="size-8"
        />
      </View>
    </Animated.View>
  )
}

/** The foot, in the thumb's reach. */
export const Foot = ({
  tv,
  children,
}: {
  tv: boolean
  children: ReactNode
}) => <View className={cn('gap-group pt-2 pb-4', margin(tv))}>{children}</View>

/** The card she votes on and its four answers. */
export function VoteDeck({
  tv,
  film,
  next,
  last,
  notice,
  header,
  answer,
}: {
  tv: boolean
  film: VotedCard
  /** The one after it, under it. */
  next?: Pick<VotedCard, 'id' | 'title' | 'poster'>
  last: boolean
  /** What went wrong, over the answers. */
  notice?: ReactNode
  /** Over the card. */
  header: ReactNode
  /** Sends the answer; the card is off the screen until it settles. A
   * question before the Voto (`Já vi`) gives none. */
  answer: (choice: SharedChoice) => Promise<void> | undefined
}) {
  const [busy, wait] = useState(false)
  const beside = useBeside(tv)
  const swipe = useSwipe({ tv, answer: (side) => cast(side) })
  function cast(side: Side) {
    if (busy) return
    const sent = answer(sharedSides.vote[side])
    if (!sent) return
    wait(true)
    if (!tv) swipe.leave(side)
    void sent.finally(() => {
      wait(false)
      if (!tv) swipe.home()
    })
  }
  const answers = (
    <Answers
      tv={tv}
      name={(_, words) => `${words}: ${film.title}`}
      preferred="right"
      busy={busy}
      cue={swipe.cue}
      press={cast}
    />
  )
  return (
    <Stage tv={tv} cue={swipe.cue}>
      {header}
      <PosterRoom
        tv={tv}
        beside={beside}
        poster={(size) => (
          <SwipeCard
            swipe={swipe}
            size={size}
            stamp={wordsOf}
            behind={
              last || tv ? undefined : next ? (
                <Poster film={next} />
              ) : (
                <View className="flex-1 rounded-md bg-sunken" />
              )
            }
          >
            <Poster film={film}>
              {!beside && (
                <PosterWords>
                  <CardWords film={film} />
                </PosterWords>
              )}
            </Poster>
          </SwipeCard>
        )}
      >
        <CardWords film={film} />
        {notice}
        {answers}
      </PosterRoom>
      {!beside && (
        <Foot tv={tv}>
          {notice}
          {answers}
        </Foot>
      )}
    </Stage>
  )
}

/** A Já vi's question over the same film (#2391): what she thought of it,
 * then whether she would see it again tonight. */
export function ReactionDeck({
  tv,
  stage,
  film,
  header,
  hint,
  notice,
  shown,
  preferred = sharedSides[stage].right,
  name,
  press,
}: {
  tv: boolean
  stage: Exclude<SharedStage, 'vote'>
  film: Pick<VotedCard, 'id' | 'title' | 'poster'>
  header: ReactNode
  /** The training's words. */
  hint?: string
  notice?: ReactNode
  shown?: SharedChoice
  preferred?: SharedChoice
  name?: (words: string, choice: SharedChoice) => string
  press: (choice: SharedChoice) => void
}) {
  const beside = useBeside(tv)
  const question = (
    <View className="gap-1">
      <Text variant="muted" maxFontSizeMultiplier={1.5}>
        {film.title}
      </Text>
      <Text
        role="heading"
        accessibilityLiveRegion="polite"
        className="text-display"
        maxFontSizeMultiplier={1.3}
      >
        {sharedQuestion(stage)}
      </Text>
      {stage === 'reaction' && (
        <Text variant="small">Sua nota será mantida</Text>
      )}
      {!!hint && <Text accessibilityLiveRegion="polite">{hint}</Text>}
    </View>
  )
  const options = reactionOptions(stage)
  const rows =
    stage === 'rewatch' ? [options] : [options.slice(0, 2), options.slice(2)]
  const choices = (
    <View key={stage} className="gap-2">
      {rows.map((row) => (
        <View key={row[0]?.choice} className="flex-row gap-2">
          {row.map(({ choice, label }) => {
            const [words, stars] = label.split(' · ')
            return (
              <Button
                key={choice}
                focusable
                hasTVPreferredFocus={choice === preferred}
                selected={choice === shown}
                accessibilityLabel={
                  name?.(label, choice) ?? `${label}: ${film.title}`
                }
                accessibilityState={{ selected: choice === shown }}
                onPress={() => press(choice)}
                className="min-h-16 flex-1 gap-0.5 px-1.5"
              >
                <Text className="text-center" maxFontSizeMultiplier={1.4}>
                  {words}
                </Text>
                {!!stars && (
                  <Text
                    className="text-center text-caption text-fg-2"
                    maxFontSizeMultiplier={1.4}
                  >
                    {stars}
                  </Text>
                )}
              </Button>
            )
          })}
        </View>
      ))}
    </View>
  )
  return (
    <Stage tv={tv}>
      {header}
      <PosterRoom
        tv={tv}
        beside={beside}
        poster={(size) => (
          <View style={size}>
            <Poster film={film} />
          </View>
        )}
      >
        {question}
        {notice}
        {choices}
      </PosterRoom>
      {!beside && (
        <Foot tv={tv}>
          {question}
          {notice}
          {choices}
        </Foot>
      )}
    </Stage>
  )
}

/** A step with no card: who starts, whose hand it goes to, or nothing left.
 * What it says stands in the middle, what she does at the foot. */
export function StageNotice({
  tv,
  header,
  mark,
  title,
  lead,
  body,
  children,
}: {
  tv: boolean
  header: ReactNode
  mark?: ReactNode
  title: string
  lead?: string
  body?: ReactNode
  children?: ReactNode
}) {
  return (
    <Stage tv={tv}>
      {header}
      <ScrollView
        className="flex-1"
        contentContainerClassName={cn(
          'grow items-center justify-center gap-group py-2',
          margin(tv),
        )}
      >
        {mark}
        <Text variant="display" className="text-center">
          {title}
        </Text>
        {!!lead && (
          <Text variant="lead" className="text-center text-fg-2">
            {lead}
          </Text>
        )}
        {body}
      </ScrollView>
      {children && (
        <Foot tv={tv}>
          <View className="w-full max-w-[480px] gap-group self-center">
            {children}
          </View>
        </Foot>
      )}
    </Stage>
  )
}
