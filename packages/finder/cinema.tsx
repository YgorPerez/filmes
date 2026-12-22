import {
  Fragment,
  useMemo,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from 'react'
import { useColors } from './palette'
import { light, theme } from './theme'
import {
  Image,
  useWindowDimensions,
  Pressable,
  ScrollView,
  Text,
  TVFocusGuideView,
  View,
  DeviceEventEmitter,
  findNodeHandle,
} from 'react-native'
import type { ViewNode } from './native-refs'
import { useViewport } from './viewport-root'
import { shelfCardWidth } from './viewport'
import { Separator } from './ui/separator'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

import { PosterArt, CinemaRow } from './posters'
import { FilmIdentity, type Film } from './screens'
import type { SessionListed } from './personal'
import type { ShelfData } from './client'
import {
  restoreCard,
  cardActions,
  cardInfo,
  cardLabel,
  homeLink,
  homeFeature,
  homeRows,
  focusRow,
  shownCard,
  START_TASTE,
} from './home'
import { pageFrame } from './page-frame'
import type { CardMarks } from './card-marks'
import { EXPLORE_WORDS } from './explore-words'
import { TITLE_PAGE } from './title-page'
import { seenRating, seenStamp } from './title-card'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { SectionTitle } from './page-parts'
import { heroAction, titleFacts } from './title-facts'
import { PlayLabel } from './play-action'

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
export const actionColor = color.brand

function asset(icon: string) {
  return { uri: 'asset:/' + icon + '.png' }
}
export function Brand({ onHome }: { onHome?: () => void }) {
  const colors = useColors()
  const logo = (
    <Image
      accessibilityLabel="Finder"
      accessible={false}
      source={asset(colors === light ? 'finder-light' : 'finder')}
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
      style={({ focused, pressed }) => ({
        minHeight: 48,
        alignSelf: 'flex-start',
        justifyContent: 'center',
        paddingHorizontal: 4,
        borderWidth: 2,
        borderColor: focused ? accent : 'transparent',
        borderRadius: 8,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {logo}
    </Pressable>
  )
}
/** `image`: her Avatar on the avatar menu's entry (#1951), in the icon's place. */
type Destination = {
  id?: string
  icon: string
  name: string
  go: () => void
  image?: string | null
}
export function Navigation({
  items,
  current,
  vertical = false,
  labels = false,
  onEnter,
  onLeave,
}: {
  items: Destination[]
  current: string
  vertical?: boolean
  /** The TV's rail names each destination while it holds the focus. */
  labels?: boolean
  onEnter?: () => void
  onLeave?: () => void
}) {
  const color = useColors()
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
  useEffect(() => {
    if (!vertical) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', (key: string) => {
      setActive(key.startsWith('menu/') ? key.slice(5) : '')
    })
    return () => sub.remove()
  }, [vertical])
  // On the TV, Left into the rail lands on the tab she is on, as on Netflix
  // (#2103), not on whichever item sits beside the focused card.
  const Frame = vertical ? TVFocusGuideView : View
  const here =
    handles[
      Math.max(
        0,
        items.findIndex((i) => (i.id ?? i.icon) === current),
      )
    ]
  const bar = (
    <Frame
      {...(vertical && here ? { destinations: [here] } : {})}
      style={
        vertical
          ? {
              gap: 6,
              justifyContent: 'center',
              paddingHorizontal: 8,
              backgroundColor: canvas,
            }
          : {
              flexDirection: 'row',
              paddingVertical: 5,
              backgroundColor: color.raised,
            }
      }
    >
      {items.map(({ name, go, icon, image, id }, index) => {
        const here = current === (id ?? icon)
        const focus = active === icon
        const tint = focus ? color.fg : here ? color.brandInk : color.fg2
        return (
          <Pressable
            key={icon}
            ref={vertical ? chain(index) : undefined}
            nextFocusUp={
              vertical ? (handles[index - 1] ?? handles[index]) : undefined
            }
            nextFocusDown={
              vertical ? (handles[index + 1] ?? handles[index]) : undefined
            }
            testID={'menu/' + icon}
            focusable
            accessibilityRole="tab"
            accessibilityLabel={name}
            accessibilityState={{ selected: here }}
            onFocus={() => {
              setActive(icon)
              onEnter?.()
            }}
            onBlur={() => {
              setActive('')
              onLeave?.()
            }}
            onPress={go}
            style={({ pressed }) => ({
              flex: vertical ? undefined : 1,
              minHeight: 52,
              alignItems: 'center',
              justifyContent: vertical ? 'flex-start' : 'center',
              flexDirection: vertical ? 'row' : 'column',
              gap: vertical ? 14 : 3,
              paddingHorizontal: vertical ? 13 : 0,
              borderRadius: theme.radius.sm,
              backgroundColor:
                focus || pressed
                  ? actionColor
                  : vertical && here
                    ? surface
                    : 'transparent',
            })}
          >
            {here && !vertical && (
              <View
                style={{
                  position: 'absolute',
                  top: -5,
                  height: 3,
                  width: 32,
                  backgroundColor: accent,
                }}
              />
            )}
            {image ? (
              <Image
                source={{ uri: image }}
                style={{ height: 24, width: 24, borderRadius: 12 }}
              />
            ) : (
              <Image
                source={asset(icon)}
                tintColor={tint}
                style={{ height: 24, width: 24 }}
              />
            )}
            {(!vertical || labels || !current || active !== '') && (
              <Text
                numberOfLines={1}
                className={ink}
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
          </Pressable>
        )
      })}
    </Frame>
  )
  // The phone's bar sits under a rule: React Native Reusables' Separator
  // (#2748), in `line`.
  if (vertical) return bar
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
  children,
}: {
  film: Film
  wide?: boolean
  lettering?: boolean
  children?: ReactNode
}) {
  const url = wide ? film.backdrop || film.poster : film.poster
  return (
    <View
      style={{
        aspectRatio: wide ? 16 / 9 : 2 / 3,
        width: '100%',
        backgroundColor: color.sunken,
        // A wide one runs from edge to edge of the phone.
        borderRadius: wide ? 0 : theme.radius.sm,
        overflow: 'hidden',
        justifyContent: 'flex-start',
      }}
    >
      <PosterArt
        src={url}
        title={film.title}
        image={(uri, onError) => (
          <Image
            source={{ uri }}
            onError={onError}
            style={{ width: '100%', height: '100%' }}
          />
        )}
        // Leave the corners free for the menu, episode and seen mark.
        lettering={(title) =>
          lettering ? (
            <View className="flex-1 justify-center px-2.5">
              <Text
                accessible={false}
                className="text-poster-title text-fg"
                numberOfLines={3}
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

/** The "more" of a title card: three drawn dots on a disc,
 * inside the 48pt target of the button around it. */
export function More() {
  return (
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: color.canvas,
        flexDirection: 'row',
        gap: 3,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {[0, 1, 2].map((dot) => (
        <View
          key={dot}
          style={{
            width: 4,
            height: 4,
            borderRadius: 2,
            backgroundColor: color.fg,
          }}
        />
      ))}
    </View>
  )
}

/** What she saw of a title, along the bottom edge of its poster: the
 * web's PlaybackBar, a `line` track under the velvet. */
function ProgressBar({ percent }: { percent: number }) {
  return (
    <View className="absolute inset-x-0 bottom-0 h-1 bg-line">
      <View
        className="h-full bg-brand"
        style={{ width: (Math.min(99, percent) + '%') as `${number}%` }}
      />
    </View>
  )
}

/** A Lançamento's caption (#1971): its date where the year goes and the
 * original title under the title. */
type ReleaseCaption = { date: string; originalTitle?: string | null }

/** The facts under a card's title, as the web's FinderCard sets them
 * (#2771): the year and length, the previsto in amber with its
 * confidence, the IMDb rating. A larger font drops them in the order the
 * web's narrower card does. */
function CardFacts({
  film,
  release,
  fontScale,
}: {
  film: Film
  release?: ReleaseCaption
  fontScale: number
}) {
  const { when, prediction, confidence, imdb } = cardInfo(film)
  const first = release ? release.date : fontScale < 1.2 && when
  const shown = (prediction || first || imdb) && (
    <View className="flex-row flex-wrap gap-x-1.5">
      {!!first && <Text className={facts}>{first}</Text>}
      {!!prediction && (
        <Text className={`${facts} font-strong text-mark-ink`}>
          {prediction}
          {fontScale < 1.4 && ' · ' + confidence}
        </Text>
      )}
      {!!imdb && (!prediction || fontScale < 1.75) && (
        <Text className={facts}>{imdb}</Text>
      )}
    </View>
  )
  return shown || null
}

const facts = 'text-caption leading-[17px] text-fg-2 tabular-nums'

/** The Finder's one title card (#1973), as the web's FinderCard draws it
 * (#2718, #2771): the poster with the md radius, a thin bar along its
 * bottom edge for what she saw, the episode tag of a series and her Já vi
 * (#2151) in its lower corner, an optional seal in the upper one, then the
 * title and the facts. */
export function TitleCard({
  film,
  caption = true,
  titleLines,
  release,
  seal,
}: {
  film: Film
  caption?: boolean
  /** Cuts a long title, where a row of cards must not grow with it. */
  titleLines?: number
  release?: ReleaseCaption
  /** Over the poster's upper corner: the one thing the card must not
   * lose (Escolha do app, Novo). */
  seal?: string
}) {
  const { fontScale } = useWindowDimensions()
  const { percent } = cardInfo(film)
  return (
    <View className="gap-1.5">
      <Artwork film={film} lettering={caption}>
        {percent > 0 && <ProgressBar percent={percent} />}
        {!!seal && (
          <Badge
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            className="absolute top-1.5 left-1.5 rounded-xs px-1.5"
          >
            <Words maxFontSizeMultiplier={1.2}>{seal}</Words>
          </Badge>
        )}
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          className="absolute bottom-1.5 left-1.5 items-start gap-1"
        >
          {film.episode && (
            <Text
              maxFontSizeMultiplier={1.2}
              className="overflow-hidden rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums"
            >
              {film.episode.code}
            </Text>
          )}
          {film.seen != null && (
            <Badge variant="seen" className="rounded-xs px-1.5">
              <Words maxFontSizeMultiplier={1.2}>
                {film.seen === 'seen' ? '✓' : '✓ ' + seenRating(film.seen)}
              </Words>
            </Badge>
          )}
        </View>
      </Artwork>
      {caption && (
        <>
          <Text numberOfLines={titleLines} className="text-title-s text-fg">
            {film.title}
          </Text>
          {!!release?.originalTitle && (
            <Text numberOfLines={2} className="text-caption text-fg-2">
              {release.originalTitle}
            </Text>
          )}
          <CardFacts film={film} release={release} fontScale={fontScale} />
        </>
      )}
    </View>
  )
}

/** Where a poster starts on the TV, inside its card's ring: the preview, the
 * titles and the buttons line up with it. */
const TV_EDGE = 6

/** The TV's hero. `cue` says that OK plays the focused card, and from where;
 * it is not a control, and it hides while the focus is off the cards. */
function Preview({
  film,
  cue,
  cueHidden,
}: {
  film: Film
  cue?: string | null
  cueHidden: boolean
}) {
  const { height } = useViewport()
  const [failed, fail] = useState(false)
  const uri = failed ? null : film.backdrop || film.poster
  return (
    <View
      style={{
        // Short enough for the next row to peek below the focused one.
        height: Math.max(160, height * 0.3),
        overflow: 'hidden',
        paddingVertical: 10,
        paddingLeft: TV_EDGE,
        justifyContent: 'flex-start',
      }}
    >
      {uri && (
        <Image
          onError={() => fail(true)}
          key={uri}
          source={{ uri }}
          blurRadius={film.backdrop ? 0 : 5}
          style={{
            position: 'absolute',
            right: 0,
            height: '100%',
            width: '60%',
            opacity: film.backdrop ? 0.85 : 0.52,
            borderRadius: theme.radius.sm,
          }}
        />
      )}
      {uri && (
        <Image
          source={asset('scrim')}
          resizeMode="stretch"
          style={{
            position: 'absolute',
            left: '40%',
            width: '27%',
            height: '100%',
          }}
        />
      )}
      {!uri && (
        <View style={{ position: 'absolute', right: 4, top: 0 }}>
          <Brand />
        </View>
      )}
      <View style={{ width: '49%', gap: 8 }}>
        <FilmIdentity
          heading="h1"
          film={{
            title: film.title,
            facts: titleFacts(film),
          }}
        />
        {cue && (
          <View className={cueHidden ? 'opacity-0' : undefined}>
            <PlayLabel outlined>{cue}</PlayLabel>
          </View>
        )}
        {film.synopsis && (
          <Text numberOfLines={cue ? 2 : 3} className={body}>
            {film.synopsis}
          </Text>
        )}
      </View>
    </View>
  )
}

const pictured = (film: Film) => !!(film.backdrop || film.poster)

/** The phone's hero (#1953): the first of Para você, its still, what it
 * is and Assistir, or Continuar de … where she stopped; both play at once
 * as the Continuar assistindo card does (#2101, #2103). The TV's is the
 * preview of the focused card. */
function Hero({
  title,
  film,
  open,
  resume,
}: {
  title: string
  film: Film
  open: () => void
  resume: () => void
}) {
  const facts = titleFacts(film)
  const action = heroAction(film)
  return (
    <View className="gap-5">
      {/* Never an empty box over the words, as on the site (#2830). */}
      {pictured(film) && <Artwork film={film} wide />}
      <View className="gap-3 px-4">
        {/* The app's opinion: the aisle light (The Two Lights Rule). */}
        <Words variant="overline" className="text-mark-ink">
          {title}
        </Words>
        <Words variant="display">{film.title}</Words>
        {!!facts && <Words className="text-fg-2">{facts}</Words>}
        {film.synopsis && (
          <Words variant="lead" numberOfLines={3}>
            {film.synopsis}
          </Words>
        )}
        <View className="mt-2 self-start">
          <Button
            variant="primary"
            accessibilityLabel={action.label + ': ' + film.title}
            onPress={action.playsAtOnce ? resume : open}
          >
            <PlayLabel>{action.label}</PlayLabel>
          </Button>
        </View>
      </View>
    </View>
  )
}

/** Já vi and Quero ver in a card's menu, as the site's has them (#2806).
 * Quero ver answers in the open menu; Já vi closes it for the scale. */
function CardMarkItems({
  film,
  row,
  marks,
  rate,
}: {
  film: Film
  row: string
  marks: CardMarks
  rate: () => void
}) {
  const [status, tell] = useState<{ busy?: boolean; notice?: string }>({})
  const listed = marks.listed(film, row)
  async function toggle() {
    if (status.busy) return
    tell({ busy: true })
    const notice = await marks
      .list(film, !listed)
      .catch(() => TITLE_PAGE.failed)
    tell({ notice })
  }
  return (
    <>
      <DropdownMenuItem asChild onPress={rate}>
        <Button
          focusable
          selected={film.seen != null}
          accessibilityState={{ selected: film.seen != null }}
        >
          <Words>
            {film.seen == null
              ? EXPLORE_WORDS.seenYes
              : '✓ ' + seenStamp(film.seen)}
          </Words>
        </Button>
      </DropdownMenuItem>
      {/* A title with her Nota is not one to put on the list (#1558). */}
      {(listed || typeof film.seen !== 'number') && (
        <DropdownMenuItem
          asChild
          closeOnPress={false}
          onPress={() => void toggle()}
        >
          <Button
            focusable
            selected={listed}
            accessibilityState={{ selected: listed, busy: status.busy }}
          >
            <Words>{(listed ? '✓ ' : '') + TITLE_PAGE.actions.want}</Words>
          </Button>
        </DropdownMenuItem>
      )}
      {status.notice && (
        <Words role="alert" className="text-center text-fg-2">
          {status.notice}
        </Words>
      )}
    </>
  )
}

export function CardMenu({
  film,
  row,
  tv,
  select,
  resume,
  marks,
}: {
  film: Film
  row: string
  tv: boolean
  select: () => void
  resume: () => void
  /** Já vi and Quero ver; none for a profile that cannot mark. */
  marks?: CardMarks
}) {
  const trigger = useRef<ViewNode>(null)
  const actions = cardActions(film, row)
  /** Back on the ⋯ when the menu closes, as the D-pad and the reader left it. */
  function restore() {
    if (tv) trigger.current?.requestTVFocus()
    else trigger.current?.focus()
  }
  // The menu is React Native Reusables' DropdownMenu (#2748): the ⋯ opens
  // and closes it, and an option, a press outside or Back closes it.
  return (
    <DropdownMenu
      className={tv ? undefined : 'absolute right-1 top-1'}
      onOpenChange={(open) => open || restore()}
    >
      <DropdownMenuTrigger asChild>
        <Pressable
          ref={trigger}
          focusable
          accessibilityRole="button"
          accessibilityLabel={'Opções: ' + film.title}
          className={
            tv
              ? 'min-h-12 min-w-12 items-center justify-center rounded-md border-[3px] border-transparent focus:border-fg'
              : 'size-12 items-center justify-center rounded-full border-[3px] border-transparent focus:border-fg'
          }
        >
          <More />
        </Pressable>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={tv ? 'center' : 'bottom'}>
        <DropdownMenuLabel>{film.title}</DropdownMenuLabel>
        {actions.play && (
          <DropdownMenuItem asChild onPress={resume}>
            <Button variant="primary" focusable hasTVPreferredFocus={tv}>
              <PlayLabel>{actions.play}</PlayLabel>
            </Button>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild onPress={select}>
          <Button focusable hasTVPreferredFocus={tv && !actions.play}>
            <Words>{actions.details}</Words>
          </Button>
        </DropdownMenuItem>
        {marks && (
          <CardMarkItems
            film={film}
            row={row}
            marks={marks}
            rate={() => marks.rate(film)}
          />
        )}
        <DropdownMenuItem asChild>
          <Button variant="quiet" focusable className="items-center">
            <Words>Fechar</Words>
          </Button>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Catalog({
  offset,
  saveOffset,
  personalSessions,
  chooser,
  attendees,
  openSession,
  dismissInvitation,
  recovery,
  retry,
  shelf,
  tv,
  selected,
  selectedRow,
  select,
  resume,
  marks,
  menu,
  notice,
}: {
  /** What stands above the rows: when they were saved, and the way to newer
   * ones. */
  notice?: ReactNode
  offset: { x: number; y: number; index: number }
  saveOffset: (value: { x: number; y: number; index: number }) => void
  /** Her open Sessões: the last answer at once, then read again (#2711). */
  personalSessions?: {
    last(): SessionListed[] | undefined
    read(): Promise<SessionListed[]>
  }
  attendees: string[]
  openSession: (id: string) => void
  chooser: string
  dismissInvitation?: () => void
  recovery?: 'pending' | 'failed'
  retry?: () => void
  shelf: ShelfData
  tv: boolean
  selected?: string
  selectedRow?: string
  resume: (item: Film, row?: string) => void
  select: (item: Film, row?: string) => void
  marks?: CardMarks
  menu: Destination[]
}) {
  const { width } = useViewport()
  const rows = useMemo(() => {
    const films = [
      ...shelf.films,
      ...(shelf.rows ?? []).flatMap((row) => row.films),
      ...(shelf.series ?? []),
    ]
    const progress = shelf.unfinished ?? []
    const continuing = progress.map((f) => ({
      ...films.find((item) => item.id === f.id),
      ...f,
    }))
    // The map's order (#1953): Continuar assistindo, Para você (the group's
    // in a group), the moods, Da sua lista, Lançamentos and Aposta.
    return shelf.home
      ? homeRows({
          shelves: shelf.home.shelves,
          unfinished: continuing,
          group: shelf.home.group,
          chooser,
        })
      : homeRows({
          shelves: [
            { slug: 'para-voce', title: shelf.title, films: shelf.films },
            ...(shelf.rows ?? []),
            {
              slug: 'series',
              title: 'Séries para você',
              films: shelf.series ?? [],
            },
          ],
          unfinished: continuing,
        })
  }, [shelf, chooser])
  const positions = useRef(new Map<string, number>())
  const vertical = useRef(offset.y)
  const [frame] = useState(pageFrame)
  const { attach, scrolled } = frame
  // Her Sessão de hoje comes from the last answer, so Início does not
  // move when the new one comes (#2711).
  const [personal, setPersonal] = useState(() =>
    personalSessions?.last()?.find((s) => s.active),
  )
  useEffect(() => {
    let current = true
    if (personalSessions)
      void personalSessions
        .read()
        .then((sessions) => {
          if (current) setPersonal(sessions.find((s) => s.active))
        })
        .catch(() => {})
    return () => {
      current = false
    }
  }, [personalSessions])
  const own = personalSessions ? personal : undefined
  const session = shelf.session ?? own?.id
  const feature = homeFeature(rows, shelf.session ? attendees : own?.active)
  const active = feature?.kind === 'session' ? feature : undefined
  const request = menu.find((item) => item.id === 'sessions')
  const hero = feature?.kind === 'recommendation' ? feature.film : undefined
  const initial = focusRow(rows, selected, selectedRow)
  const start = restoreCard(
    initial?.films ?? [],
    selected,
    selectedRow ? offset.index : 0,
  )
  const [shown, show] = useState<{ id: string; row: string }>()
  const preview = shownCard(rows, shown)
  // OK plays or opens a card only while the focus is on one.
  const [offCards, leaveCards] = useState(false)
  const [expanded, expand] = useState(false)
  const last = useRef<ViewNode | null>(null)
  function restore() {
    last.current?.requestTVFocus()
  }
  // The rows may have moved since she left this card.
  const returned = tv && !!(selected ?? selectedRow)
  useEffect(() => {
    if (returned && last.current) frame.bring(last.current)
  }, [returned, frame])
  useEffect(() => {
    if (!tv) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', (key: string) => {
      expand(key.startsWith('menu/'))
      const [, index, id] = key.split('/')
      const row = rows[Number(index)]
      const item = row?.films.find((f) => f.id === id)
      if (!row || !item) return
      show({ id: item.id, row: row.key })
      leaveCards(false)
    })
    return () => sub.remove()
  }, [tv, rows])
  // Until the first focus, the card it lands on.
  const current =
    preview ?? (initial && start && { film: start, row: initial.key })
  const cue = current && cardActions(current.film, current.row)
  const edge = tv ? 'px-1.5' : 'px-4'
  const ask = request && (
    <View className={tv ? edge + ' items-start' : edge}>
      <Button focusable onPress={request.go}>
        <Words>Pedir filme</Words>
      </Button>
    </View>
  )
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: canvas }}>
      {tv && (
        <View
          style={{
            position: 'absolute',
            zIndex: 3,
            top: 0,
            bottom: 0,
            left: 0,
            width: expanded || !start ? 240 : 68,
            backgroundColor: canvas,
            justifyContent: 'center',
          }}
        >
          <Navigation
            vertical
            labels={expanded}
            current="today"
            onEnter={() => expand(true)}
            onLeave={() => expand(false)}
            items={menu.map((item) =>
              item.id === 'today' && start ? { ...item, go: restore } : item,
            )}
          />
        </View>
      )}
      <View
        style={{
          flex: 1,
          marginLeft: tv ? (!start ? 254 : 78) : 0,
          paddingRight: tv ? 28 : 0,
          paddingTop: tv ? 22 : 0,
        }}
      >
        {notice && (
          <View className={edge + ' items-start gap-2'}>{notice}</View>
        )}
        {tv && (!active || preview) && current && (
          <Preview
            key={current.film.id}
            film={current.film}
            cue={cue?.primary === 'play' ? cue.play : null}
            cueHidden={offCards || expanded}
          />
        )}
        {!current && !active && (
          <View className={edge + ' gap-2.5 py-4'}>
            <Text accessibilityRole="header" className={heading}>
              {recovery === 'pending'
                ? 'Tentando abrir as prateleiras de novo…'
                : recovery === 'failed'
                  ? 'Prateleiras indisponíveis'
                  : 'Sem títulos por aqui'}
            </Text>
            <Text className={body}>
              Abra Explorar para buscar filmes e séries ou mude de perfil.
            </Text>
            {retry && recovery !== 'pending' && (
              <View className={tv ? 'items-start' : undefined}>
                <Button variant="primary" focusable onPress={retry}>
                  <Words>Tentar novamente</Words>
                </Button>
              </View>
            )}
          </View>
        )}
        <ScrollView
          ref={attach}
          contentOffset={{ x: 0, y: selectedRow ? offset.y : 0 }}
          onScroll={(event) => {
            scrolled(event)
            vertical.current = event.nativeEvent.contentOffset.y
          }}
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingBottom: 28,
            gap: 20,
            // The phone's hero starts at the top edge, as at the sides;
            // with no picture, its words keep the room above.
            paddingTop:
              !tv && hero && pictured(hero) && !dismissInvitation ? 0 : 12,
          }}
        >
          {active && session && (
            <View
              className={
                (tv ? 'mx-1.5' : 'mx-4') + ' gap-2 rounded-md bg-raised p-4'
              }
            >
              <Text accessibilityRole="header" className={heading}>
                {active.title}
              </Text>
              <Text className={body}>{active.attendees}</Text>
              <View className={tv ? 'items-start' : undefined}>
                <Button
                  variant="primary"
                  focusable
                  hasTVPreferredFocus={tv && !selected}
                  onFocus={() => show(undefined)}
                  onPress={() => openSession(session)}
                >
                  <Words>{active.action}</Words>
                </Button>
              </View>
            </View>
          )}
          {dismissInvitation && (
            <View
              className={
                (tv ? 'mx-1.5' : 'mx-4') + ' gap-2 rounded-md bg-raised p-4'
              }
            >
              <Text accessibilityRole="header" className={heading}>
                {START_TASTE.title}
              </Text>
              <Text className={body}>{START_TASTE.text}</Text>
              <View className="items-start">
                <Button variant="quiet" focusable onPress={dismissInvitation}>
                  <Words>{START_TASTE.dismiss}</Words>
                </Button>
              </View>
            </View>
          )}
          {!tv && feature && hero && (
            <Hero
              title={feature.title}
              film={hero}
              open={() => select(hero)}
              resume={() => resume(hero)}
            />
          )}
          {(!tv || !rows.length) && ask}
          {rows.map((row, index) => {
            return (
              <Fragment key={row.key}>
                <CinemaRow
                  title={row.title}
                  frame={(content) => <View style={{ gap: 6 }}>{content}</View>}
                  heading={(heading, actions) => (
                    <>
                      <View className={edge}>
                        <SectionTitle>{heading}</SectionTitle>
                      </View>
                      {actions}
                    </>
                  )}
                  track={(cards) => (
                    <ScrollView
                      horizontal
                      contentOffset={{
                        x: row === initial && selectedRow ? offset.x : 0,
                        y: 0,
                      }}
                      onScroll={(event) => {
                        positions.current.set(
                          row.key,
                          event.nativeEvent.contentOffset.x,
                        )
                      }}
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{
                        // A card's ring and room take 6 of the phone's 16.
                        paddingHorizontal: tv ? 0 : 10,
                        gap: 6,
                      }}
                    >
                      {cards}
                    </ScrollView>
                  )}
                >
                  {row.films.map((item, column) => {
                    const actions = cardActions(item, row.key)
                    const card = marks?.film(item) ?? item
                    // The card the TV's focus lands on, before it says so.
                    const landing =
                      tv &&
                      (!active || !!selected) &&
                      !preview &&
                      row === initial &&
                      item === start
                    const remember = () =>
                      saveOffset({
                        index: column,
                        x:
                          positions.current.get(row.key) ??
                          (row === initial ? offset.x : 0),
                        y: vertical.current,
                      })

                    return (
                      <View key={item.id}>
                        <Pressable
                          testID={'poster/' + index + '/' + item.id}
                          ref={(node) => {
                            if (
                              !tv &&
                              selectedRow &&
                              node &&
                              row === initial &&
                              item === start
                            )
                              node.focus()
                            if (
                              node &&
                              row.key === current?.row &&
                              item.id === current.film.id
                            )
                              last.current = node as ViewNode
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={cardLabel(card)}
                          accessibilityHint={
                            actions.primary === 'play' && actions.play
                              ? actions.play
                              : undefined
                          }
                          focusable
                          hasTVPreferredFocus={landing}
                          onFocus={(event) => {
                            last.current = event.currentTarget as ViewNode
                            show({ id: item.id, row: row.key })
                            leaveCards(false)
                            expand(false)
                          }}
                          onBlur={() => leaveCards(true)}
                          onPress={() => {
                            remember()
                            if (actions.primary === 'play')
                              resume(item, row.key)
                            else select(item, row.key)
                          }}
                          style={({ focused, pressed }) => ({
                            width: shelfCardWidth(width, tv) + 12,
                            // Every card of the TV's row is as tall as the
                            // tallest, so each ⋯ under it is at one height.
                            flexGrow: tv ? 1 : 0,
                            padding: 3,
                            borderRadius: 11,
                            borderWidth: 3,
                            borderColor:
                              focused || (landing && !expanded)
                                ? color.fg
                                : 'transparent',
                            backgroundColor: focused
                              ? color.brandTint
                              : 'transparent',
                            opacity: pressed ? 0.74 : 1,
                            gap: 5,
                          })}
                        >
                          <TitleCard
                            film={card}
                            titleLines={tv ? 2 : undefined}
                          />
                        </Pressable>
                        <CardMenu
                          film={card}
                          marks={marks}
                          row={row.key}
                          tv={tv}
                          select={() => {
                            remember()
                            select(item, row.key)
                          }}
                          resume={() => {
                            remember()
                            resume(item, row.key)
                          }}
                        />
                      </View>
                    )
                  })}
                </CinemaRow>
                {/* Under the first row, so the TV opens on a whole one. */}
                {tv && index === 0 && ask}
              </Fragment>
            )
          })}
        </ScrollView>
      </View>
    </View>
  )
}
