import {
  Fragment,
  startTransition,
  use,
  useMemo,
  useState,
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
  useEffectEvent,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Image } from './image'
import { asset } from './asset'
import { cn } from './cn'
import { useColors } from './palette'
import { light, theme } from './theme'
import {
  useWindowDimensions,
  Pressable,
  ScrollView,
  Text,
  Platform,
  TVFocusGuideView,
  View,
  DeviceEventEmitter,
  findNodeHandle,
  type PressableProps,
} from 'react-native'
import type { FocusGuide, ScrollNode, ViewNode } from './native-refs'
import { focusOn as remoteOn } from './question'
import { useInsets, useViewport } from './viewport-root'
import {
  openCard,
  RAIL_WIDTH,
  resumeCardWidth,
  shelfCardWidth,
} from './viewport'
import {
  cardsKept,
  cardsNear,
  oneTowards,
  opensWithCards,
  SEEN,
  shelfNear,
  WHOLE,
} from './shelf-window'
import { Separator } from './ui/separator'
import { PosterArt, CinemaRow } from './posters'
import type { Film } from './screens'
import type { HomeSessions } from './home-sessions'
import { AskFilm, LastSession } from './last-session'
import type { ShelfData } from './client'
import type { Filters } from './discovery'
import {
  cardActions,
  cardInfo,
  cardLabel,
  homeLink,
  heroRow,
  listOf,
  CONTINUE_ALL,
  SEE_ALL,
  UPCOMING,
  behindHero,
  homeFeature,
  openCheck,
  homeLanding,
  shelfRows,
  START_TASTE,
  type HomeRow,
} from './home'
import type { HomePlace } from './home-place'
import { restWork, type RestWork } from './home-rest'
import { RING } from './focus-ring'
import { menuFocus, startsFocus } from './tv-focus'
import { HoldHintContext } from './use-hold-hint'
import { SessionCard } from './session-card'
import { useHomeFocus } from './use-home-focus'
import { PageFrameContext, useLanding } from './use-landing'
import { pageFrame, type PageFrame } from './page-frame'
import type { CardMarks } from './card-marks'
import { CardMenu, DotsBeside, type Hold } from './card-menu'
import { Stars } from './star-scale'
import { AT_TMDB } from './release-list'
import {
  airingText,
  newSeasonText,
  type CardRelease,
  type SeenMark,
} from './title-card'
import { nearestHalf, STAR_SCALE } from './stars'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { SectionTitle } from './page-parts'
import { Hero } from './home-hero'
import { timeLeft } from './title-facts'
import { CardNames, fetchAhead, WideCard, WideWords } from './wide-card'
import { SLIDE_CURVE, SLIDE_MS } from './shelf-slide'
import { useStill } from './use-still'
import { CardTrailer } from './card-trailer'
import { trailerSwitch, type TrailerSwitch } from './hero-trailer'

// The design system's dark room (theme.ts, #1949): the same tokens as the
// web. The shared text styles are the site's Tailwind classes, which uniwind
// draws on the phone and the TV (#2150): one change reaches all three.
const { color } = theme
export const ink = 'font-strong text-fg'
export const muted = 'font-regular text-fg-2'
export const accent = color.brandInk
export const heading = 'text-title-l text-fg'
export const body = 'text-body-l text-fg-2'
/** A failure or a notice in the running text. */
export const alert = 'text-body-l text-brand-ink'
/** The pairing code, read across a room: spaced out by its own `style`. */
export const codeStyle = 'text-display text-brand-ink'
export const surface = color.sunken
export const canvas = color.canvas

/** The wordmark the APK carries, in the theme's ink. */
const logoIn = (colors: ReturnType<typeof useColors>) =>
  asset(colors === light ? 'finder-light' : 'finder')

/** The logo at the top of the TV's menu (#3263), over the centred column:
 * the F is drawn 27px down, at the safe area's edge, on every page. It starts
 * where the icons do and the rest of the name where the names do. Closed, the menu shows
 * the same picture cut after the F, so nothing moves as it opens. */
function MenuLogo({ open }: { open: boolean }) {
  const colors = useColors()
  return (
    <View
      className="absolute top-5 left-[50px] h-[52px] overflow-hidden"
      style={{ width: open ? 149 : 37 }}
    >
      <Image
        accessibilityLabel="Finder"
        accessible={false}
        source={logoIn(colors)}
        style={{ width: 149, height: 52 }}
      />
    </View>
  )
}

export function Brand({ onHome }: { onHome?: () => void }) {
  const colors = useColors()
  const logo = (
    <Image
      accessibilityLabel="Finder"
      accessible={false}
      source={logoIn(colors)}
      style={{ width: 100, height: 35 }}
    />
  )
  if (!onHome) return logo
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={homeLink.label}
      onPress={onHome}
      focusable
      className="min-h-12 justify-center self-start rounded-sm border-2 border-transparent px-1 focus:border-brand-ink active:opacity-70 tv:focus:border-transparent"
    >
      {logo}
    </Pressable>
  )
}
type Destination = {
  id?: string
  icon: string
  name: string
  go: () => void
  /** In the icon's place: the face of whoever is watching (#3686). */
  picture?: ReactNode
  /** Something waits for her there (#3425). */
  waits?: boolean
}
/** What the TV's menu gives an item that is not a destination: her face. */
export type RailItem = Pick<
  PressableProps,
  | 'nextFocusUp'
  | 'nextFocusDown'
  | 'testID'
  | 'focusable'
  | 'onFocus'
  | 'onBlur'
  | 'className'
> & {
  attach: (node: ViewNode | null) => void
  /** The menu is open, with names. */
  named: boolean
  focused: boolean
}
/** The mark of a destination where something waits: a sign, not a colour
 * alone. The item's name says it. */
function WaitsMark() {
  return (
    <View
      testID="waits"
      className="absolute -top-1.5 -right-1.5 size-4 items-center justify-center rounded-full bg-fg"
    >
      <Text className="text-overline text-canvas">!</Text>
    </View>
  )
}

/** A tab of the phone's bar, highlighted while the finger is on it.
 * `Pressable` keeps its own highlight for 130 ms at least, over the tab
 * already lit (#4816). */
function PhoneTab({ className, onPress, ...props }: PressableProps) {
  const [held, hold] = useState(false)
  return (
    <Pressable
      {...props}
      disabled={props.focusable === false && !Platform.isTV}
      className={cn(className, held && 'bg-brand')}
      onPressIn={() => hold(true)}
      onPressOut={() => hold(false)}
      onPress={(event) => {
        hold(false)
        onPress?.(event)
      }}
    />
  )
}

export function Navigation({
  items,
  current,
  vertical = false,
  still = false,
  face,
}: {
  items: Destination[]
  current: string
  /** The TV's menu: it names each destination while it holds the focus. */
  vertical?: boolean
  /** The remote does not stop on it. */
  still?: boolean
  /** Draws her face over the TV's destinations (#3673). */
  face?: (item: RailItem) => ReactNode
}) {
  const color = useColors()
  const { bottom } = useInsets()
  const [active, setActive] = useState('')
  // The TV's rail is a column Up and Down walk through: expanded over the
  // first cards, it would otherwise lose Down to a card (#2103).
  const [handles, setHandles] = useState<number[]>([])
  const chain = (index: number) => (node: ViewNode | null) => {
    const handle = node && findNodeHandle(node)
    if (handle)
      setHandles((list) =>
        list[index] === handle
          ? list
          : Object.assign([...list], { [index]: handle }),
      )
  }
  const rail = useMemo(
    () =>
      menuFocus(
        vertical && Platform.OS === 'android' && Platform.isTV,
        setActive,
      ),
    [vertical],
  )
  useLayoutEffect(() => {
    if (!vertical) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', rail.moved)
    return () => sub.remove()
  }, [vertical, rail])
  // On the TV, Left into the rail lands on the tab she is on, as on Netflix
  // (#2103), not on whichever item sits beside the focused card.
  const Frame = vertical ? TVFocusGuideView : View
  const Item = vertical ? Pressable : PhoneTab
  const named = !vertical || active !== ''
  const first = face ? 1 : 0
  const here =
    handles[
      first +
        Math.max(
          0,
          items.findIndex((i) => (i.id ?? i.icon) === current),
        )
    ]
  /** The item at `index` of the column, the face included. */
  const item = (index: number, key: string) => ({
    nextFocusUp: vertical ? (handles[index - 1] ?? handles[index]) : undefined,
    nextFocusDown: vertical
      ? (handles[index + 1] ?? handles[index])
      : undefined,
    testID: 'menu/' + key,
    focusable: !still,
    ...rail.item(key),
    className: cn(
      'min-h-[52px] items-center rounded-sm',
      vertical
        ? 'flex-row gap-3.5 px-[13px] active:bg-brand'
        : 'flex-1 justify-center gap-[3px]',
      active === key && 'bg-brand',
    ),
  })
  const bar = (
    <Frame
      {...(vertical && here ? { destinations: [here] } : {})}
      className={
        vertical ? 'justify-center gap-1.5 px-2' : 'flex-row bg-raised pt-[5px]'
      }
      style={vertical ? undefined : { paddingBottom: 5 + bottom }}
    >
      {face?.({
        ...item(0, 'face'),
        attach: chain(0),
        named,
        focused: active === 'face',
      })}
      {items.map(({ name, go, icon, picture, id, waits }, index) => {
        const here = current === (id ?? icon)
        const focus = active === icon
        const tint = focus ? color.fg : here ? color.brandInk : color.fg2
        const { className, ...rest } = item(first + index, icon)
        return (
          <Item
            key={icon}
            {...rest}
            ref={vertical ? chain(first + index) : undefined}
            accessibilityRole="tab"
            accessibilityLabel={waits ? name + ', com algo esperando' : name}
            accessibilityState={{ selected: here }}
            onPress={go}
            className={cn(vertical && here && !focus && 'bg-sunken', className)}
          >
            {here && !vertical && (
              <View
                className="absolute top-[-5px] h-[3px] w-8"
                style={{ backgroundColor: accent }}
              />
            )}
            <View>
              {picture ?? (
                <Image
                  source={asset(icon)}
                  tintColor={tint}
                  className="size-6"
                />
              )}
              {waits && <WaitsMark />}
            </View>
            {named && (
              <Text
                numberOfLines={1}
                className={ink}
                // Only the size: a text class would bring its line height.
                style={{
                  color: tint,
                  fontSize: vertical
                    ? theme.text.titleS.fontSize
                    : theme.text.caption.fontSize,
                }}
              >
                {name}
              </Text>
            )}
          </Item>
        )
      })}
    </Frame>
  )
  // The phone's bar sits under a rule: React Native Reusables' Separator
  // (#2748), in `line`.
  if (vertical)
    return (
      <View
        testID="menu"
        // Over the page and what covers it, which stay where they are as it
        // opens (#3552).
        className={
          // Between the logo and the safe area's foot: seven items fit. Her
          // face, the widest in the column, starts 48 in (#4147).
          'absolute inset-y-0 left-0 z-20 justify-center pt-[72px] pb-[27px] pl-[39px] ' +
          (named ? 'w-[279px] bg-canvas' : '')
        }
        style={named ? undefined : { width: RAIL_WIDTH }}
      >
        <MenuLogo open={named} />
        {bar}
      </View>
    )
  return (
    <View>
      <Separator />
      {bar}
    </View>
  )
}

export function Artwork({
  film,
  wide = false,
  lettering = false,
  square = false,
  fills = false,
  onNoPicture,
  children,
}: {
  film: Film
  wide?: boolean
  /** Writes the title where there is no poster; `small`, on one 50 or 60
   * wide, outlined on whatever it stands on. */
  lettering?: boolean | 'small'
  /** Without its own corners, inside a card that has them. */
  square?: boolean
  /** As tall as what holds it, whatever that cuts from the sides. */
  fills?: boolean
  /** Its picture did not come. */
  onNoPicture?: () => void
  children?: ReactNode
}) {
  const url = wide ? film.backdrop || film.poster : film.poster
  const small = lettering === 'small'
  return (
    <View
      // A wide one runs from edge to edge of the phone.
      className={
        'w-full justify-start overflow-hidden ' +
        (fills ? 'h-full' : wide ? 'aspect-[16/9]' : 'aspect-[2/3]') +
        (wide || square ? '' : ' rounded-sm')
      }
      // The dark room's, in the light theme too. Her finger lands on what holds
      // it: a picture that failed under it left the page, and took with it the
      // tap that had started there (#4872).
      style={{ backgroundColor: surface, pointerEvents: 'none' }}
    >
      <PosterArt
        src={url}
        title={film.title}
        image={(uri, onError) => (
          <Image
            source={{ uri }}
            onError={() => {
              onError()
              onNoPicture?.()
            }}
            className="size-full"
          />
        )}
        // Leave the corners free for the menu, episode and seen mark.
        lettering={(title) =>
          lettering ? (
            <View
              className={
                small
                  ? 'flex-1 rounded-sm border border-line p-1'
                  : 'flex-1 justify-center px-2.5'
              }
            >
              <Text
                accessible={false}
                className={small ? 'text-caption' : 'text-poster-title'}
                // On the dark room's surface, in the light theme too (#2709).
                style={{
                  color: color.fg,
                  ...(small && { fontSize: 11, lineHeight: 13 }),
                }}
                numberOfLines={small ? 5 : 3}
                maxFontSizeMultiplier={1.2}
              >
                {title}
              </Text>
            </View>
          ) : (
            <Image
              accessible={false}
              source={asset('cover')}
              className="absolute right-0 bottom-0 h-[55%] w-4/5 opacity-50"
              style={{
                tintColor: color.brand,
              }}
            />
          )
        }
      />
      {children}
    </View>
  )
}

/** What she saw of a title, along the bottom edge of its poster: the
 * web's PlaybackBar, a `line` track under the velvet. */
export function ProgressBar({ percent }: { percent: number }) {
  return (
    <View className="absolute inset-x-0 bottom-0 h-1 bg-line">
      <View
        className="h-full bg-brand"
        style={{ width: (Math.min(99, percent) + '%') as `${number}%` }}
      />
    </View>
  )
}

/** Its bar, once she saw some of it. */
function SeenSoFar({ film }: { film: Film }) {
  const { percent } = cardInfo(film)
  return percent > 0 && <ProgressBar percent={percent} />
}

/** The second line of a card's caption, as the web's FinderCard sets it
 * (#2771, #2940): the year and one score, the Nota prevista in amber stars or,
 * with none, the IMDb rating. The line is there with nothing to say, so a
 * shelf keeps one height, and what does not fit it drops off whole, "pra
 * você" first; a large font
 * gives the score a line of its own, under the year (#3202). */
function CardFacts({ film, release }: { film: Film; release?: CardRelease }) {
  const { fontScale } = useWindowDimensions()
  const { prediction, imdb } = cardInfo(film)
  const when = film.airing
    ? airingText(film.airing).when
    : (release?.date ?? newSeasonText(film) ?? film.year)
  const half = prediction !== undefined && nearestHalf(prediction) % 2 === 1
  return (
    <View
      className="flex-row flex-wrap gap-x-1 overflow-hidden"
      style={{ height: LINE * fontScale * (fontScale < 1.3 ? 1 : 2) }}
    >
      {!!when && <Text className={`mr-1 ${facts}`}>{when}</Text>}
      {prediction !== undefined ? (
        <>
          <Stars
            rating={prediction}
            predicted
            className={`${factsType} font-strong`}
            size={13}
          />
          <Text
            className={`${factsType} font-strong text-mark-ink`}
            // A whole star counts the ",5" it lacks, so the cards of a shelf
            // all have these words or none has.
            style={{ marginRight: half ? 0 : 10 * fontScale }}
          >
            {STAR_SCALE.forYou}
          </Text>
        </>
      ) : (
        !!imdb && <Text className={facts}>{imdb}</Text>
      )}
    </View>
  )
}

/** The line's height at the phone's own font size. */
const LINE = 17
const factsType = 'text-caption leading-[17px] tabular-nums'
const facts = factsType + ' text-fg-2'

/** Her Já vi over the poster's foot, as the web's SeenSeal: her Nota in
 * stars, or a check for a title she saw without one (#2964). */
export function SeenSeal({ mark }: { mark: SeenMark }) {
  return (
    <View className="min-h-7 justify-center rounded-sm bg-canvas px-2">
      {mark === 'seen' ? (
        <Text maxFontSizeMultiplier={1.2} className="text-title-s text-fg">
          ✓
        </Text>
      ) : (
        <Stars rating={mark} maxScale={1.2} />
      )}
    </View>
  )
}

/** What stands over a title's picture: where an anime's date comes from, the
 * episode she is on or the one that airs, and her Já vi. */
function PictureMarks({ film, className }: { film: Film; className?: string }) {
  const airing = film.airing && airingText(film.airing)
  const { episodeLabel } = cardInfo(film)
  if (!airing?.source && !episodeLabel && film.seen == null) return null
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      className={cn('items-start gap-1', className)}
    >
      {airing?.source && (
        <Text className="rounded-xs bg-canvas px-1.5 text-caption text-fg">
          {airing.source}
        </Text>
      )}
      {episodeLabel && (
        <Text
          maxFontSizeMultiplier={1.2}
          className="overflow-hidden rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums"
        >
          {episodeLabel}
        </Text>
      )}
      {film.seen != null && <SeenSeal mark={film.seen} />}
    </View>
  )
}

/** The Finder's one title card (#1973), as the web's FinderCard draws it
 * (#2718, #2771): the poster with the md radius, a thin bar along its
 * bottom edge for what she saw, the episode tag of a series and her Já vi
 * (#2151) in its lower corner, an optional seal in the upper one, then the
 * caption (#2940). */
export function TitleCard({
  film,
  caption = true,
  lettering = caption,
  release,
  outside,
  seal,
  onNoPicture,
}: {
  film: Film
  caption?: boolean
  /** The title on a cover with no picture: the caption's, or its own where
   * the posters stand alone (#2942). */
  lettering?: boolean
  /** A Lançamento's opening (#1971, #4086): its date where the year goes,
   * then where it opens. */
  release?: CardRelease
  /** It opens at TMDB, and says so. */
  outside?: boolean
  /** Over the poster's upper corner: the one thing the card must not
   * lose (Escolha do app, Novo). */
  seal?: string
  onNoPicture?: () => void
}) {
  /** It leaves them their room. */
  const dots = use(DotsBeside)
  return (
    <View className="gap-1.5">
      <Artwork film={film} lettering={lettering} onNoPicture={onNoPicture}>
        <SeenSoFar film={film} />
        {!!seal && (
          <Badge
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            className="absolute top-1.5 left-1.5 rounded-xs px-1.5"
          >
            <Words maxFontSizeMultiplier={1.2}>{seal}</Words>
          </Badge>
        )}
        <PictureMarks
          film={film}
          className="absolute right-1.5 bottom-1.5 left-1.5"
        />
      </Artwork>
      {caption && (
        <View className="gap-0.5">
          <CardNames film={film} dots={dots} />
          <CardFacts film={film} release={release} />
          {!!release && (
            <Text numberOfLines={1} className="text-caption text-fg-2">
              {release.place}
            </Text>
          )}
          {outside && (
            <Text className="text-caption text-brand-ink underline">
              {AT_TMDB.link}
            </Text>
          )}
        </View>
      )}
    </View>
  )
}

type ShelfProps = {
  place: HomePlace
  page: PageFrame
  tv: boolean
  marks?: CardMarks
  select: (item: Film, row?: string) => void
  resume: (item: Film, row?: string) => void
  /** Remover de Continuar assistindo, from the sheet of its cards. */
  remove?: (item: Film) => void
  trailers?: TrailerSwitch
  /** Whether that card of that row is the open one, on the TV (#3955). */
  isOpen: (row: string, id: string) => boolean
  /** The system's animations are off (#3957). */
  still: boolean
  /** The TV's page draws its shelves with it while the remote rests. */
  rest: RestWork
  /** Opens Explorar on the whole list of a row (`listOf`). */
  seeAll?: (filters: Filters) => void
  openStarted?: () => void
}

type TrackProps = ShelfProps & {
  row: HomeRow<Film>
  number: number
  films: readonly Film[]
  /** The card the TV's focus lands on as Início opens, and as new rows move
   * the one she is on (#3422). */
  focusFilm?: Film
  /** It lands on Ver todos instead, after that card. */
  focusAll?: boolean
  /** Another each time the focus has to land. */
  aim: number
  /** Up from its cards stays on them: there is nothing over them, and
   * Android would go to the menu beside them (#3421). */
  highest?: boolean
}

/** Nothing of the phone's cards follows the remote. */
const never = () => () => undefined

/** Whether the card is open: the TV's remote is on it, and not on its way past
 * it with the arrow held (#3963). It draws again only as that changes: a step
 * draws two cards, not the shelf, and a held arrow none. */
function useOpen(
  { place, tv, isOpen }: Pick<ShelfProps, 'place' | 'tv' | 'isOpen'>,
  row: string,
  id: string,
) {
  return useSyncExternalStore(
    tv ? place.onOpenChange : never,
    () => tv && !place.passing() && isOpen(row, id),
  )
}

/** A card of a shelf. On the TV the native ring alone marks the one the
 * remote is on (`FocusOutline`), in the frame it gets there (#3327), and it
 * opens: the wide picture in the ring, and its words under it (#3955). */
function ShelfCard({
  hold,
  film,
  testID,
  compact,
  open,
  index,
  attach,
  opened,
  before,
  still,
  trailer,
  play,
  wantsFocus,
  focused,
  tv,
  width,
  focus,
  press,
}: {
  hold: Hold
  film: Film
  testID: string
  compact: boolean
  open: boolean
  /** Where it is in the shelf. */
  index: number
  /** Takes its node, for the focus to come back to; none as it leaves. */
  attach: (node: ViewNode | null) => void
  /** It opened, or is open in another place of the shelf. */
  opened: (index: number) => void
  /** She stepped to it along the row, and its poster stood in the spot. */
  before: () => boolean
  still: boolean
  /** What plays in it while it is open (#3956). */
  trailer?: ReactNode
  /** Its OK plays it. */
  play?: string | null
  /** The TV's focus has to land on it. */
  wantsFocus: boolean
  /** The focus got to it. */
  focused: () => void
  tv: boolean
  width: number
  focus: (node: ViewNode) => void
  press: () => void
}) {
  // The TV's card is as tall as the shelves' part of the page: with room
  // around it, the page moved each time she came back.
  const [node, bring] = useLanding(wantsFocus, hold.ref, 0)
  const { reachCard } = use(HoldHintContext)
  const { fontScale } = useWindowDimensions()
  const box = openCard(
    compact ? ((width - CARD_EDGE) * 3) / 8 : width - CARD_EDGE,
    fontScale,
  )
  const resumes = tv && !!play
  const across = open ? box.width + CARD_EDGE : width
  const take = useEffectEvent(attach)
  useLayoutEffect(() => {
    take(node.current)
    return () => take(null)
  }, [node])
  const tell = useEffectEvent(opened)
  useLayoutEffect(() => {
    if (open) tell(index)
  }, [open, index])
  const card = (
    <Pressable
      testID={testID}
      onLongPress={hold.onLongPress}
      ref={node}
      accessibilityRole="button"
      accessibilityLabel={[
        cardLabel(film),
        ...(resumes ? [film.episode?.title, timeLeft(film)] : []),
        tv && film.badge?.text,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={
        [play, hold.accessibilityHint].filter(Boolean).join('. ') || undefined
      }
      accessibilityActions={hold.accessibilityActions}
      onAccessibilityAction={hold.onAccessibilityAction}
      focusable
      hasTVPreferredFocus={startsFocus(tv, wantsFocus)}
      onFocus={(event) => {
        // The title she finished left Continuar assistindo with its row: the
        // card that took the focus may be out of sight (#2709).
        if (tv) remoteOn(node.current)
        bring()
        focused()
        reachCard()
        focus(event.currentTarget as ViewNode)
      }}
      onPress={press}
      className={cn(
        'rounded-[11px] p-[3px] focus:bg-brand-tint active:opacity-74 tv:focus:bg-transparent',
        RING,
      )}
      style={{ width: across }}
    >
      {/* It stays under the open card, unseen: to draw it again as she leaves
          was a fifth of an arrow's JavaScript on the Fire TV (#4410). On the TV
          it is always a view of its own, or Android would make its views
          again. */}
      <View
        collapsable={tv ? false : undefined}
        className={open ? 'absolute top-[3px] left-[3px] opacity-0' : undefined}
        style={open && { width: width - CARD_EDGE }}
      >
        {compact ? (
          <View className="gap-1.5">
            <View className="overflow-hidden rounded-md">
              <Artwork wide lettering film={film}>
                <SeenSoFar film={film} />
              </Artwork>
            </View>
            <View className="min-h-11 pr-6">
              <CardNames film={film} />
              {film.episode && (
                <Text numberOfLines={1} className="text-body-m text-fg-2">
                  {cardInfo(film).episodeLabel}
                </Text>
              )}
            </View>
          </View>
        ) : (
          <TitleCard film={film} />
        )}
      </View>
      {open && (
        <WideCard
          film={film}
          box={box}
          before={before}
          still={still}
          // Its words say the Episódio she resumes.
          marks={
            <PictureMarks film={resumes ? { ...film, episode: null } : film} />
          }
          trailer={trailer}
        >
          <SeenSoFar film={film} />
        </WideCard>
      )}
    </Pressable>
  )
  if (!tv) return card
  return (
    // RowSlide.kt moves it: a view of its own.
    <View collapsable={false} style={{ width: across }}>
      {card}
      {open && <WideWords film={film} box={box} resumes={compact} />}
    </View>
  )
}

/** The card, open while the remote is on it. */
function OpenableCard({
  place,
  isOpen,
  trailers,
  row,
  id,
  ...card
}: Omit<ComponentProps<typeof ShelfCard>, 'open' | 'trailer' | 'compact'> &
  Pick<ShelfProps, 'place' | 'isOpen' | 'trailers'> & {
    row: string
    id: string
  }) {
  const open = useOpen({ place, isOpen, tv: card.tv }, row, id)
  const { film } = card
  return (
    <ShelfCard
      {...card}
      open={open}
      compact={row === 'continuar'}
      trailer={
        open && trailers && <CardTrailer {...{ film, place, trailers }} />
      }
    />
  )
}

/** A card's ring and the room in it, on both sides. */
const CARD_EDGE = 12

/** The row's scroll. On the TV it goes to the open card in the frame that
 * opens it: told by `scrollTo`, Android got there some frames later (#3957). */
function ShelfScroll({
  along,
  steps,
  ...scroll
}: ComponentProps<typeof ScrollView> & {
  along: () => number
  steps: HomePlace['onStepOrStop'] | typeof never
}) {
  const x = useSyncExternalStore(steps, along)
  return <ScrollView {...scroll} contentOffset={{ x, y: 0 }} />
}

/** The TV's shelf under its heading: the cards, and the room of the open one's
 * words. */
function trackHeight(poster: number, fontScale: number) {
  const { height, words } = openCard(poster, fontScale)
  return height + CARD_EDGE + words
}

/** The TV's way to the whole list of a row (#4086), after its last card: over
 * the row, it would stand between one row and the next. */
function SeeAllCard({
  title,
  testID,
  width,
  wantsFocus,
  focus,
  press,
}: {
  title: string
  testID: string
  width: number
  wantsFocus: boolean
  focus: (node: ViewNode) => void
  press: () => void
}) {
  const [node, bring] = useLanding(wantsFocus, undefined, 0)
  return (
    <Pressable
      testID={testID}
      ref={node}
      accessibilityRole="button"
      accessibilityLabel={`${SEE_ALL.text}: ${title}`}
      focusable
      hasTVPreferredFocus={startsFocus(true, wantsFocus)}
      onFocus={(event) => {
        remoteOn(node.current)
        bring()
        focus(event.currentTarget as ViewNode)
      }}
      onPress={press}
      className={cn(
        'self-start rounded-[11px] p-[3px] active:opacity-74',
        RING,
      )}
      style={{ width }}
    >
      <View className="aspect-2/3 items-center justify-center rounded-md bg-raised p-3">
        <Text className="text-center text-title-m text-fg">{SEE_ALL.text}</Text>
      </View>
    </Pressable>
  )
}

/** A shelf of Início. Far from what she sees it keeps its place on the page,
 * with no cards (#3416). The TV's gets them while the remote rests, and then
 * keeps them: a held arrow goes past shelves that are there (#4277). */
function Shelf({
  row,
  near: starts,
  follows,
  ...track
}: TrackProps & {
  /** It opens with its cards, before the page has a layout. */
  near: boolean
  /** The next one down as the page opens: it gets its cards as soon as it has
   * its place. In a transition, with the shelf after it, they came 0.8 s later
   * on the Fire Stick (#4874). */
  follows: boolean
}) {
  const { place, page, tv, focusFilm } = track
  const list = listOf(row.key)
  const { height: view, width } = useViewport()
  const { fontScale } = useWindowDimensions()
  // The height it keeps without its cards; none with them.
  const [away, setAway] = useState(() =>
    starts
      ? undefined
      : (place.tall(row.key) ??
        (tv
          ? shelfHeight(width, fontScale)
          : shelfCardWidth(width, tv) * 1.5 + SHELF_WORDS)),
  )
  /** It came while the remote rested, and gets its cards one by one. */
  const [slowly, setSlowly] = useState(false)
  const spot = useRef<{ y: number; height: number }>(undefined)
  const whole = useRef<ViewNode>(null)
  // The card the focus lands on stays: the page is not there yet.
  const shown = away === undefined || !!focusFilm
  const look = (offset: number) => {
    const at = spot.current
    if (!at) return
    const near = shelfNear(at, { offset, view }, away === undefined)
    // Each frame of the page's slide asks every shelf.
    if (near ? away === undefined && !slowly : tv || away !== undefined) return
    const draw = () => {
      setSlowly(false)
      setAway(near ? undefined : at.height)
    }
    // A step opens its card first. With the arrow held she is about to get to
    // this shelf (#4277).
    if (tv && !place.passing() && !follows) startTransition(draw)
    else draw()
  }
  const follow = useEffectEvent(look)
  useEffect(() => page.watch((offset) => follow(offset)), [page])
  const { rest, number } = track
  const waits = tv && !shown
  useEffect(() => {
    if (!waits) return
    return rest.add({
      number,
      next: () => {
        setSlowly(true)
        setAway(undefined)
        return true
      },
    })
  }, [waits, rest, number])
  return (
    <View
      ref={whole}
      // On the TV its top is the page's while the remote is on it (#3955).
      scrollSnapAlign={tv ? 'start' : undefined}
      className="gap-1.5"
      style={!shown && { height: away }}
      onLayout={({ nativeEvent: { layout } }) => {
        spot.current = layout
        if (shown) place.drawn(row.key, layout.height)
        look(place.down())
      }}
    >
      <CinemaRow
        title={row.title}
        frame={(content) => content}
        heading={(heading, actions) => (
          <>
            <View
              className={
                tv
                  ? 'flex-row items-center justify-between px-1.5'
                  : 'flex-row flex-wrap items-center justify-between px-gutter'
              }
            >
              <SectionTitle>{heading}</SectionTitle>
              {row.key === 'continuar' && track.openStarted && (
                <Button variant="quiet" onPress={track.openStarted}>
                  <Words>{CONTINUE_ALL}</Words>
                </Button>
              )}
              {!tv && list && track.seeAll && (
                <Button
                  variant="quiet"
                  accessibilityLabel={`${SEE_ALL.text}: ${row.title}`}
                  onPress={() => track.seeAll?.(list)}
                >
                  <Words>{SEE_ALL.text}</Words>
                </Button>
              )}
            </View>
            {actions}
          </>
        )}
        track={(cards) => cards}
      >
        {shown && (
          <ShelfTrack
            row={row}
            {...track}
            slowly={slowly}
            bring={() => {
              // Android scrolls to it, unless the page had no layout yet as the
              // focus came.
              if (tv && whole.current) page.keep(whole.current, (_, top) => top)
            }}
          />
        )}
      </CinemaRow>
    </View>
  )
}

/** A shelf's words, over and under its posters, until one was drawn. */
const SHELF_WORDS = 90

/** The TV's shelf with its heading, all of one height (#3955). */
const shelfHeight = (width: number, fontScale: number) =>
  theme.text.titleM.lineHeight * fontScale +
  6 +
  trackHeight(shelfCardWidth(width, true), fontScale)

/** The arrows as React Native names them, tapped and held. */
const ARROWS = new Set([
  'up',
  'down',
  'left',
  'right',
  'longUp',
  'longDown',
  'longLeft',
  'longRight',
])

/** Over the TV's Início: the safe area. */
const TV_TOP = 27

/** The cards of a shelf, scrolled to where she left it: those near what she
 * sees, in the room of all of them (#3416). */
function ShelfTrack({
  row,
  number,
  films,
  focusFilm,
  focusAll,
  aim,
  highest,
  place,
  page,
  tv,
  marks,
  select,
  resume,
  remove,
  trailers,
  isOpen,
  still,
  rest,
  slowly,
  seeAll,
  bring,
}: TrackProps & {
  /** Its cards come one by one, while the remote rests. */
  slowly: boolean
  /** Brings the whole shelf onto the page. */
  bring: () => void
}) {
  const { width } = useViewport()
  const { fontScale } = useWindowDimensions()
  // Once the card has had the focus it asks for it no more: a new order of the
  // shelf attaches it again, and so does the way back to it (#3416).
  const [metAim, meetAim] = useState<number>()
  const focusIndex = focusFilm && metAim !== aim ? films.indexOf(focusFilm) : -1
  const poster = shelfCardWidth(width, tv)
  const compact = row.key === 'continuar'
  const card = (compact ? resumeCardWidth(width, tv) : poster) + CARD_EDGE
  // The TV's cards have a gap between them, and the phone's row its margins.
  const step = card + (tv ? 6 : 0)
  const margin = tv ? 0 : 10
  const size = { view: width, step, count: films.length }
  const open = () =>
    tv ? films.findIndex(({ id }) => isOpen(row.key, id)) : -1
  // The TV's shelf starts at the open card.
  const [along] = useState(() => {
    const at = open()
    return at < 0 ? place.along(row.key) : at * step
  })
  /** Where its row is, in cards. */
  const inSpot = () =>
    Math.min(Math.round(place.along(row.key) / step), films.length - 1)
  const [last, setLast] = useState(() =>
    slowly
      ? { from: inSpot(), to: inSpot() + 1 }
      : cardsNear(
          {
            ...size,
            offset: along,
            held: focusIndex,
            opening: tv && !aim && focusIndex >= 0,
          },
          undefined,
          tv && open() < 0 ? SEEN : undefined,
        ),
  )
  // The shelf may have come back with other titles.
  const cards =
    slowly && last.to <= films.length
      ? last
      : cardsKept(last, size, tv ? SEEN : undefined)
  // The card may be far along it now.
  if (focusIndex >= 0 && (focusIndex < cards.from || focusIndex >= cards.to))
    setLast(
      cardsNear({
        ...size,
        offset: place.along(row.key),
        held: focusIndex,
      }),
    )
  const onAll = () =>
    place.onCard({
      id: SEE_ALL.id,
      row: row.key,
      number,
      index: films.length,
    })
  const look = () => {
    if (slowly) return
    const offset = place.along(row.key)
    const room = tv && open() < 0 ? SEEN : undefined
    setLast((was) => cardsNear({ ...size, offset }, was, room))
  }
  /** One card more, or one less, while the remote rests: the shelf she is on
   * gets all of them, and the others keep those she sees. */
  const drawNext = useEffectEvent(() => {
    const near = { ...size, offset: place.along(row.key) }
    const goal =
      open() < 0
        ? cardsNear(near, undefined, SEEN)
        : films.length > WHOLE
          ? cardsNear(near, cards)
          : { from: 0, to: films.length }
    const next = oneTowards(cards, goal)
    if (next === cards) return false
    setLast(next)
    return true
  })
  useEffect(() => {
    if (tv) return rest.add({ number, next: () => drawNext() })
  }, [tv, rest, number])
  // New rows came over the card she is on: it has the focus already, and only
  // that event brings the shelf's heading with it (#3426).
  const landAgain = useEffectEvent(() => {
    if (focusIndex >= 0) bring()
  })
  useEffect(() => {
    if (aim) landAgain()
  }, [aim])
  /** Where the row was as she last stopped. */
  const [rested] = useState(() => new Map<'x', number>())
  const scroll = useRef<ScrollNode>(null)
  const guide = useRef<FocusGuide>(null)
  const nodes = useRef(new Map<string, ViewNode>())
  /** From another shelf the remote comes to the card in the fixed spot, not to
   * the one nearest to where it was. */
  const aimAt = (index: number, titles: readonly Film[]) => {
    const spot = nodes.current.get(
      titles[Math.min(index, titles.length - 1)]!.id,
    )
    if (spot) guide.current?.setDestinations([spot])
  }
  const aimAtSpot = useEffectEvent((titles: readonly Film[]) =>
    aimAt(Math.round(place.along(row.key) / step), titles),
  )
  useEffect(() => {
    if (tv) aimAtSpot(films)
  }, [tv, films])
  // Down or up, she gets to the card in the spot.
  const fetchSpot = useEffectEvent((titles: readonly Film[]) =>
    fetchAhead([titles[inSpot()]]),
  )
  useEffect(() => {
    if (tv) fetchSpot(films)
  }, [tv, films])
  /** The remote got to that card: the row brings it to the fixed spot. */
  const bringToSpot = (index: number) => {
    const x = index * step
    place.scrolledAlong(row.key, x)
    // With the arrow held, RowSlide.kt does.
    if (!Platform.isTV || !place.passing())
      scroll.current?.scrollTo({ x, animated: false })
    aimAt(index, films)
  }
  /** The card she came from, while the row may still move from there. */
  const cameFrom = () => (tv && !still ? place.cameFrom() : undefined)
  const before = () => cameFrom()?.row === row.key
  const list = tv && seeAll ? listOf(row.key) : undefined
  const end = cards.to === films.length
  const line = (
    <ShelfScroll
      ref={scroll}
      testID={tv ? 'shelf-row' : undefined}
      along={() => {
        if (!tv) return along
        // With the arrow held RowSlide.kt moves the row, and a step draws
        // nothing here (#3963).
        if (!Platform.isTV || !place.passing()) {
          const at = open()
          // Where she left it, on the card in the spot.
          rested.set(
            'x',
            (at < 0 ? Math.round(place.along(row.key) / step) : at) * step,
          )
        }
        return rested.get('x') ?? along
      }}
      steps={tv ? place.onStepOrStop : never}
      horizontal
      // An arrow only moves the focus. Without this, Right on the last card
      // scrolled the row into the room after it, away from the ring (#3955).
      snapToAlignment={tv ? 'item' : undefined}
      // The row goes to the open card in one movement: Android jumped to one out
      // of sight at the left first (#3957).
      scrollsChildToFocus={!tv}
      onScroll={(event) => {
        place.scrolledAlong(row.key, event.nativeEvent.contentOffset.x)
        look()
      }}
      // Cards of another width, on a phone she turned, are at another place.
      onContentSizeChange={look}
      showsHorizontalScrollIndicator={false}
      contentContainerClassName={tv ? 'gap-1.5' : undefined}
      contentContainerStyle={{
        // A card's ring and room take 6 of the phone's 16.
        paddingLeft: margin + cards.from * step,
        paddingRight:
          margin +
          (films.length - cards.to + (list && !end ? 1 : 0)) * step +
          // The last card reaches the start of the row too.
          (tv ? width - step : 0),
        minHeight: tv ? trackHeight(poster, fontScale) : undefined,
      }}
      // Nor is it the shelf's room under the cards.
      className={tv ? undefined : '-mb-2.5'}
    >
      {films.slice(cards.from, cards.to).map((item, drawn) => {
        const index = cards.from + drawn
        const actions = cardActions(item, row.key)
        const film = marks?.film(item) ?? item
        const plays = actions.primary === 'play'
        const here = () =>
          place.onCard({ id: item.id, row: row.key, number, index })
        const go = (open: ShelfProps['select']) => () => {
          here()
          open(item, row.key)
        }
        return (
          <CardMenu
            key={item.id}
            film={film}
            marks={marks}
            row={row.key}
            tv={tv}
            trailers={trailers}
            select={go(select)}
            resume={go(resume)}
            remove={
              remove && row.key === 'continuar' ? () => remove(item) : undefined
            }
            asideRow={
              row.key === 'continuar' || row.key === UPCOMING
                ? {
                    back: { requestTVFocus: () => place.land() },
                    // Its card is back: the remote goes to it.
                    undone: here,
                  }
                : undefined
            }
          >
            {(hold) => (
              <OpenableCard
                {...{ place, isOpen, trailers }}
                row={row.key}
                id={item.id}
                index={index}
                attach={(node) => {
                  if (node) nodes.current.set(item.id, node)
                  else nodes.current.delete(item.id)
                }}
                opened={(index) => {
                  bringToSpot(index)
                  // Most steps go on to the right.
                  fetchAhead([
                    films[index + 1],
                    films[index + 2],
                    films[index - 1],
                  ])
                }}
                before={before}
                still={still}
                hold={hold}
                film={film}
                testID={'poster/' + number + '/' + item.id}
                play={plays ? actions.play : undefined}
                wantsFocus={index === focusIndex && !(list && focusAll)}
                // As the page opens, Android may stop on another card before
                // this one. Later, any card she is on will do.
                focused={() => {
                  if (aim || index === focusIndex) meetAim(aim)
                }}
                tv={tv}
                width={card}
                focus={(node) => {
                  page.rest(node)
                  if (index === focusIndex) bring()
                  // Back from Ver todos it is open already (#5024).
                  const wasOpen = isOpen(row.key, item.id)
                  here()
                  // With the arrow held it does not open, to say it (#3963).
                  if (tv && (place.passing() || wasOpen)) bringToSpot(index)
                }}
                press={go(plays ? resume : select)}
              />
            )}
          </CardMenu>
        )
      })}
      {list && end && (
        <SeeAllCard
          title={row.title}
          testID={'poster/' + number + '/' + SEE_ALL.id}
          width={card}
          wantsFocus={!!focusAll && focusIndex >= 0}
          focus={(node) => {
            meetAim(aim)
            page.rest(node)
            bring()
            onAll()
          }}
          press={() => {
            onAll()
            seeAll?.(list)
          }}
        />
      )}
    </ShelfScroll>
  )
  // Right on the last card stays there: it went to a card of another shelf that
  // is further to the side (#3373).
  if (!tv) return line
  return (
    <TVFocusGuideView ref={guide} trapFocusRight trapFocusUp={highest}>
      {line}
    </TVFocusGuideView>
  )
}

export function Catalog({
  place,
  sessions,
  chooser,
  attendees,
  openSession,
  ask,
  repeatSession,
  dismissInvitation,
  shelf,
  tv,
  select,
  resume,
  remove,
  marks,
  trailerOf,
  explore,
  toTell,
  frame,
  notice,
  seeAll,
  openStarted,
}: Pick<ShelfProps, 'seeAll' | 'openStarted'> & {
  /** Where she was on it, which the app keeps while she is elsewhere. */
  place: HomePlace
  /** What stands above the phone's rows: the Notas to settle. */
  notice?: ReactNode
  /** Tonight's Sessão and the last one: the last answer at once, then read
   * again (#2711). A group has none: its own is `shelf.session`. */
  sessions?: {
    last(): HomeSessions | undefined
    read(): Promise<HomeSessions>
  }
  attendees: string[]
  openSession: (id: string) => void
  /** Opens O que assistir?; the TV has it in Sessões alone (#3421). */
  ask?: () => void
  /** Asks again as that Sessão was asked, and opens the new one. */
  repeatSession: (id: string) => Promise<void>
  chooser: string
  dismissInvitation?: () => void
  shelf: ShelfData
  tv: boolean
  resume: (item: Film, row?: string) => void
  select: (item: Film, row?: string) => void
  /** Remover de Continuar assistindo, from the sheet of its cards. */
  remove?: (item: Film) => void
  marks?: CardMarks
  /** The trailer of the TV's open card, once she rests on it (#4004). */
  trailerOf?: (film: string) => Promise<string | undefined>
  explore: () => void
  /** To the Sessões still to tell. */
  toTell?: () => void
  /** The route's scroll, which her lit tab brings to the top (#2885). */
  frame?: PageFrame
}) {
  const rows = useMemo(() => shelfRows(shelf, chooser), [shelf, chooser])
  const [own] = useState(pageFrame)
  const page = frame ?? own
  const { attach, scrolled } = page
  const { lastCard, aim, takesFocus } = useHomeFocus(tv, place, rows)
  const [down] = useState(place.down)
  const { width, height } = useViewport()
  const { fontScale } = useWindowDimensions()
  // Her Sessões come from the last answer, so Início does not move when the
  // new one comes (#2711).
  const [read, setRead] = useState(() => sessions?.last())
  const take = useEffectEvent((came: HomeSessions) => {
    // On the TV the remote is on a card already: what is new is there the next
    // time she comes to Início (#3419).
    if (!tv || !rows.length) setRead(came)
  })
  useEffect(() => {
    let current = true
    if (sessions)
      void sessions
        .read()
        .then((came) => {
          if (current) take(came)
        })
        .catch(() => {})
    return () => {
      current = false
    }
  }, [sessions])
  const hers = sessions ? read : undefined
  const session = shelf.session ?? hers?.tonight?.id
  const feature = homeFeature(
    rows,
    shelf.session ? attendees : hers?.tonight?.people,
  )
  const active = feature?.kind === 'session' ? feature : undefined
  const hero = feature?.kind === 'recommendation' ? feature.film : undefined
  const lead = hero && heroRow(rows)
  const landing = tv
    ? homeLanding(rows, place, lastCard, takesFocus, !!active)
    : undefined
  const focusOn = landing?.focusOn
  const isOpen = openCheck(rows, place.last, landing?.first)
  const scrollsChildToFocus = useSyncExternalStore(
    tv ? place.onStep : never,
    () => landing?.scrollsChildToFocus() ?? true,
  )
  const still = useStill()
  useEffect(() => {
    if (!tv) return
    const arrow = DeviceEventEmitter.addListener('FinderArrow', place.onArrow)
    // React Native tells each key as it comes up.
    const up = DeviceEventEmitter.addListener(
      'onHWKeyEvent',
      ({
        eventType,
        eventKeyAction,
      }: {
        eventType?: string
        eventKeyAction?: number
      }) => {
        if (eventKeyAction === 1 && ARROWS.has(eventType ?? ''))
          place.onArrowUp()
      },
    )
    return () => {
      arrow.remove()
      up.remove()
    }
  }, [tv, place])
  const [rest] = useState(() => restWork(place))
  useEffect(() => (tv ? rest.begin() : undefined), [tv, rest])
  const edge = tv ? 'px-1.5' : 'px-gutter'
  // The shelf she was on, or the first: where the page opens.
  const [from] = useState(() =>
    Math.max(
      0,
      rows.findIndex(
        ({ key }) => key === (landing?.first?.row ?? lastCard?.row),
      ),
    ),
  )
  const [trailers] = useState(() => trailerSwitch(trailerOf))
  // The TV's trailer stops before the player stands over it.
  const watch: typeof resume = (item, row) => {
    trailers.now()?.trailer.leave()
    resume(item, row)
  }
  const tracks = {
    place,
    page,
    tv,
    marks,
    select,
    resume: watch,
    remove,
    trailers,
    isOpen,
    still,
    rest,
    openStarted,
    seeAll,
  }
  const question = ask && !tv && (
    <View className={edge}>
      <AskFilm ask={ask} />
    </View>
  )
  const invited = useRef<ViewNode>(null)
  const invitation = dismissInvitation && (
    <View
      ref={invited}
      className={
        (tv ? 'mx-1.5' : 'mx-gutter') + ' gap-2 rounded-md bg-raised p-4'
      }
    >
      <Text accessibilityRole="header" className={heading}>
        {START_TASTE.title}
      </Text>
      <Text className={body}>{START_TASTE.text}</Text>
      <View className="items-start">
        <Button
          variant="quiet"
          focusable
          onPress={dismissInvitation}
          // With its words: Android brings the button alone (#3426).
          onFocus={() => {
            place.offCards()
            if (tv && invited.current) page.bring(invited.current)
          }}
        >
          <Words>{START_TASTE.dismiss}</Words>
        </Button>
      </View>
    </View>
  )
  return (
    <View
      className={cn(
        'flex-1 bg-canvas',
        // Início starts at the safe area.
        tv && 'pt-[27px] pr-7',
        // Clear of the closed menu, which with no titles is beside the page.
        tv && (rows.length ? 'pl-[105px]' : 'pl-3.5'),
      )}
    >
      {notice && <View className={edge + ' items-start gap-2'}>{notice}</View>}
      {!rows.length && !active && (
        <View className={edge + ' gap-2.5 py-4'}>
          <Text accessibilityRole="header" className={heading}>
            Sem títulos por aqui
          </Text>
          <Text className={body}>
            Abra Explorar para buscar filmes, séries e animes ou mude de perfil.
          </Text>
          <View className={tv ? 'items-start' : undefined}>
            {/* With no shelves there is nothing else on the page for the
                TV's remote to stand on. */}
            <Button
              variant="primary"
              focusable
              hasTVPreferredFocus={tv}
              onPress={explore}
            >
              <Words>Abrir Explorar</Words>
            </Button>
          </View>
        </View>
      )}
      <PageFrameContext value={page}>
        <ScrollView
          ref={(node: ScrollNode | null) => attach(node, down)}
          contentOffset={{ x: 0, y: down }}
          onScroll={(event) => {
            scrolled(event)
            place.scrolledDown(event.nativeEvent.contentOffset.y)
          }}
          // On the TV each shelf slides to the page's top (`scrollSnapAlign`),
          // by Android's own scroll, which its animations turned off turn off.
          // An arrow ends it, and one held skips it (FinderHost.kt, #3957).
          snapToAlignment={tv ? 'item' : undefined}
          scrollsChildToFocus={scrollsChildToFocus}
          scrollAnimationDuration={SLIDE_MS}
          scrollAnimationEasing={SLIDE_CURVE}
          className="flex-1"
          // The poster keeps the page's margin over it too.
          contentContainerClassName={
            'gap-section pb-section' + (tv ? '' : ' pt-gutter')
          }
          contentContainerStyle={
            // The last shelf reaches the top too.
            tv && rows.length > 0 && !hers?.last
              ? {
                  paddingBottom: Math.max(
                    theme.spacing.section,
                    height - TV_TOP - shelfHeight(width, fontScale),
                  ),
                }
              : undefined
          }
        >
          {active && session && (
            <SessionCard
              {...active}
              tv={tv}
              focus={!lastCard}
              reached={place.offCards}
              open={() => openSession(session)}
            />
          )}
          {(!tv || !rows.length) && invitation}
          {!tv && feature && hero && lead && (
            <Hero
              title={feature.title}
              film={marks?.film(hero) ?? hero}
              actions={{
                row: lead.key,
                marks,
                open: () => select(hero),
                resume: () => resume(hero),
              }}
            />
          )}
          {rows[0]?.key !== 'continuar' && question}
          {rows.map((row, number) => (
            <Fragment key={row.key}>
              <Shelf
                {...tracks}
                row={row}
                number={number}
                near={opensWithCards(number, from, tv)}
                follows={tv && number === from + 1}
                films={
                  !tv && row.key !== 'continuar' && row.key === lead?.key
                    ? behindHero(row.films)
                    : row.films
                }
                focusFilm={focusOn?.row === row.key ? focusOn.film : undefined}
                focusAll={
                  lastCard?.id === SEE_ALL.id && lastCard.row === row.key
                }
                aim={aim}
                highest={
                  !number &&
                  !active &&
                  !(row.key === 'continuar' && openStarted)
                }
              />
              {/* Over the first shelf, the TV's page would not open at its
                  top. */}
              {tv && !number && invitation}
              {row.key === 'continuar' && question}
            </Fragment>
          ))}
          {hers?.last && (
            <View className={edge} onFocus={place.offCards}>
              <LastSession
                sessions={hers}
                tv={tv}
                open={openSession}
                again={repeatSession}
                pending={toTell}
              />
            </View>
          )}
        </ScrollView>
      </PageFrameContext>
    </View>
  )
}
