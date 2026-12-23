import {
  Fragment,
  useMemo,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from 'react'
import { asset } from './asset'
import { cn } from './cn'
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
import { landFocus } from './tv-focus'
import { useInsets, useViewport } from './viewport-root'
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
import type { Film } from './screens'
import type { SessionListed } from './personal'
import type { ShelfData } from './client'
import {
  restoreCard,
  cardActions,
  cardInfo,
  cardLabel,
  homeLink,
  heroRow,
  homeFeature,
  homeRows,
  focusRow,
  shownCard,
  START_TASTE,
} from './home'
import { pageFrame, type PageFrame } from './page-frame'
import type { CardMarks } from './card-marks'
import { EXPLORE_WORDS } from './explore-words'
import { TITLE_PAGE } from './title-page'
import { seenStamp } from './title-card'
import { Stars } from './star-scale'
import { nearestHalf, STAR_SCALE } from './stars'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { SectionTitle } from './page-parts'
import { Hero } from './home-hero'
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
      className="min-h-12 justify-center self-start rounded-sm border-2 border-transparent px-1 focus:border-brand-ink active:opacity-70"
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
      className={
        vertical ? 'justify-center gap-1.5 px-2' : 'flex-row bg-raised pt-[5px]'
      }
      style={vertical ? undefined : { paddingBottom: 5 + bottom }}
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
            className={cn(
              'min-h-[52px] items-center rounded-sm active:bg-brand',
              vertical
                ? 'flex-row gap-3.5 px-[13px]'
                : 'flex-1 justify-center gap-[3px]',
              vertical && here && 'bg-sunken',
              focus && 'bg-brand',
            )}
          >
            {here && !vertical && (
              <View
                className="absolute top-[-5px] h-[3px] w-8"
                style={{ backgroundColor: accent }}
              />
            )}
            {image ? (
              <Image source={{ uri: image }} className="size-6 rounded-full" />
            ) : (
              <Image source={asset(icon)} tintColor={tint} className="size-6" />
            )}
            {(!vertical || labels || !current || active !== '') && (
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
      // A wide one runs from edge to edge of the phone.
      className={
        'w-full justify-start overflow-hidden ' +
        (wide ? 'aspect-[16/9]' : 'aspect-[2/3] rounded-sm')
      }
      // The dark room's, in the light theme too.
      style={{ backgroundColor: surface }}
    >
      <PosterArt
        src={url}
        title={film.title}
        image={(uri, onError) => (
          <Image source={{ uri }} onError={onError} className="size-full" />
        )}
        // Leave the corners free for the menu, episode and seen mark.
        lettering={(title) =>
          lettering ? (
            <View className="flex-1 justify-center px-2.5">
              <Text
                accessible={false}
                className="text-poster-title"
                // On the dark room's surface, in the light theme too (#2709).
                style={{ color: color.fg }}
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

/** The "more" of a title card, `bare` beside its title, and of a vote, on a
 * disc: three drawn dots inside the target of the button around them. */
export function More({ bare = false }: { bare?: boolean }) {
  const colors = useColors()
  return (
    <View
      className={
        'flex-row items-center justify-center gap-[3px] rounded-full ' +
        (bare ? 'size-5' : 'size-8')
      }
      // Over a poster: the dark room's, in the light theme too.
      style={!bare && { backgroundColor: canvas }}
    >
      {[0, 1, 2].map((dot) => (
        <View
          key={dot}
          className="size-1 rounded-full"
          style={{ backgroundColor: bare ? colors.fg2 : color.fg }}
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

/** The second line of a card's caption, as the web's FinderCard sets it
 * (#2771, #2940): the year and one score, the Nota prevista in amber stars or,
 * with none, the IMDb rating. The line is there with nothing to say, so a
 * shelf keeps one height, and what does not fit it drops off whole, "pra
 * você" first; a large font drops the year. */
function CardFacts({
  film,
  release,
}: {
  film: Film
  release?: ReleaseCaption
}) {
  const { fontScale } = useWindowDimensions()
  const { prediction, imdb } = cardInfo(film)
  const when = release ? release.date : fontScale < 1.3 && film.year
  const half = prediction !== undefined && nearestHalf(prediction) % 2 === 1
  return (
    <View
      className="flex-row flex-wrap gap-x-2 overflow-hidden"
      style={{ height: LINE * fontScale }}
    >
      {!!when && <Text className={facts}>{when}</Text>}
      {prediction !== undefined ? (
        <>
          <Stars
            rating={prediction}
            predicted
            className={`${factsType} font-strong`}
            size={13}
          />
          <Text
            className={`-ml-1 ${factsType} font-strong text-mark-ink`}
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

/** The Finder's one title card (#1973), as the web's FinderCard draws it
 * (#2718, #2771): the poster with the md radius, a thin bar along its
 * bottom edge for what she saw, the episode tag of a series and her Já vi
 * (#2151) in its lower corner, an optional seal in the upper one, then the
 * caption (#2940). */
export function TitleCard({
  film,
  caption = true,
  menu = false,
  release,
  seal,
}: {
  film: Film
  caption?: boolean
  /** A `CardMenu` stands beside the title: leaves it the room. */
  menu?: boolean
  release?: ReleaseCaption
  /** Over the poster's upper corner: the one thing the card must not
   * lose (Escolha do app, Novo). */
  seal?: string
}) {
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
            <View className="min-h-7 justify-center rounded-sm bg-canvas px-2">
              {film.seen === 'seen' ? (
                <Text
                  maxFontSizeMultiplier={1.2}
                  className="text-title-s text-fg"
                >
                  ✓
                </Text>
              ) : (
                <Stars rating={film.seen} maxScale={1.2} />
              )}
            </View>
          )}
        </View>
      </Artwork>
      {caption && (
        <View className="gap-0.5">
          <Text
            numberOfLines={1}
            className={'text-title-s text-fg ' + (menu ? 'pr-6' : '')}
          >
            {film.title}
          </Text>
          <CardFacts film={film} release={release} />
          {!!release?.originalTitle && (
            <Text numberOfLines={1} className="text-caption text-fg-2">
              {release.originalTitle}
            </Text>
          )}
        </View>
      )}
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
  inline = false,
}: {
  film: Film
  row: string
  tv: boolean
  /** In a row of its own beside a result, not over a card. */
  inline?: boolean
  select: () => void
  resume: () => void
  /** Já vi and Quero ver; none for a profile that cannot mark. */
  marks?: CardMarks
}) {
  const trigger = useRef<ViewNode>(null)
  const actions = cardActions(film, row)
  /** Back on the ⋯ when the menu closes, as the D-pad left it. */
  function restore() {
    landFocus(tv, trigger.current)
  }
  // The menu is React Native Reusables' DropdownMenu (#2748): the ⋯ opens
  // and closes it, and an option, a press outside or Back closes it.
  const button = (
    <DropdownMenu
      className={inline ? undefined : 'flex-1 self-end'}
      onOpenChange={(open) => open || restore()}
    >
      <DropdownMenuTrigger asChild>
        <Pressable
          ref={trigger}
          focusable
          accessibilityRole="button"
          accessibilityLabel={'Opções: ' + film.title}
          className={
            'items-center border-[3px] border-transparent focus:border-fg ' +
            (inline
              ? 'min-h-12 min-w-12 justify-center rounded-md'
              : // The dots stand on the title's line and end where the
                // poster does; on the TV the ring keeps off the words.
                'min-h-11 flex-1 rounded-sm pt-[3px] ' +
                (tv ? 'mr-0.5 w-8' : 'w-11 pl-3'))
          }
        >
          <More bare />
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
  if (inline) return button
  // Over the card, a button of its own: the room of the poster, then the ⋯
  // as tall as the caption and clear of the picture. It ends below the card
  // (the caller's padding), which is how the D-pad finds it going down.
  return (
    <View
      className="absolute inset-0 pt-1.5"
      style={{ pointerEvents: 'box-none' }}
    >
      <View className="px-1.5" style={{ pointerEvents: 'none' }}>
        <View className="aspect-[2/3]" />
      </View>
      {button}
    </View>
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
  frame,
  notice,
  saved,
}: {
  /** What stands above the rows: the Notas to settle. */
  notice?: ReactNode
  /** When the TV's kept shelves were saved, and the way to newer ones. */
  saved?: ReactNode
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
  /** The route's scroll, which her lit tab brings to the top (#2885). */
  frame?: PageFrame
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
  const [own] = useState(pageFrame)
  const page = frame ?? own
  const { attach, scrolled } = page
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
  const hers = personalSessions ? personal : undefined
  const session = shelf.session ?? hers?.id
  const feature = homeFeature(rows, shelf.session ? attendees : hers?.active)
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
  // The TV opens on the hero's Assistir, and comes back to the card she left.
  const starts = tv && !!hero && !(selected ?? selectedRow)
  const [onHero, reachHero] = useState(starts)
  const [expanded, expand] = useState(false)
  const last = useRef<ViewNode | null>(null)
  function restore() {
    last.current?.requestTVFocus()
  }
  // The rows may have moved since she left this card.
  const returned = tv && !!(selected ?? selectedRow)
  useEffect(() => {
    if (returned && last.current) page.bring(last.current)
  }, [returned, page])
  useEffect(() => {
    if (!tv) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', (key: string) => {
      expand(key.startsWith('menu/'))
      const [, index, id] = key.split('/')
      const row = rows[Number(index)]
      const item = row?.films.find((f) => f.id === id)
      if (!row || !item) return
      show({ id: item.id, row: row.key })
      reachHero(false)
    })
    return () => sub.remove()
  }, [tv, rows])
  // The TV's hero is the card the remote is on; until the first, the
  // recommendation, or the card she comes back to.
  const lead = hero && heroRow(rows)
  const current =
    preview ??
    (starts && lead
      ? { film: hero, row: lead.key }
      : initial && start && { film: start, row: initial.key })
  const tvHero = tv && (!active || !!preview) && !!current
  const shownHero = current && (marks?.film(current.film) ?? current.film)
  // Back from the hero lands on the title's card.
  function leaveHero() {
    if (!current) return
    const at = rows
      .find(({ key }) => key === current.row)
      ?.films.findIndex(({ id }) => id === current.film.id)
    saveOffset({
      index: Math.max(0, at ?? 0),
      x: positions.current.get(current.row) ?? 0,
      y: vertical.current,
    })
  }
  const edge = tv ? 'px-1.5' : 'px-gutter'
  const ask = request && (
    <View className={tv ? edge + ' items-start' : edge}>
      <Button focusable onPress={request.go}>
        <Words>Pedir filme</Words>
      </Button>
    </View>
  )
  return (
    <View className="flex-1 flex-row bg-canvas">
      {tv && (
        <View
          className={
            'absolute inset-y-0 left-0 z-3 justify-center ' +
            // The hero runs under the narrow rail, to the screen's edge.
            (expanded || !start ? 'w-60 bg-canvas' : 'w-[68px]')
          }
        >
          <Navigation
            vertical
            labels={expanded || !start}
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
        className={cn(
          'flex-1',
          tv && 'pt-[22px] pr-7',
          tv && (start ? 'ml-[78px]' : 'ml-[254px]'),
        )}
      >
        {tvHero && shownHero && (
          <View className="-mt-[22px] -mr-7 -ml-[78px]">
            <Hero
              tv
              title={preview ? undefined : feature?.title}
              film={shownHero}
              row={current.row}
              marks={marks}
              preferred={starts}
              focus={(node) => {
                last.current = node
                reachHero(true)
                expand(false)
              }}
              open={() => {
                leaveHero()
                select(current.film, current.row)
              }}
              resume={() => {
                leaveHero()
                resume(current.film, current.row)
              }}
            />
            {/* At the end of its buttons: a line of its own pushed the first
                shelf's heading out of the page (#2918). */}
            {saved && (
              <View className="absolute right-7 bottom-4 flex-row items-center gap-3 rounded-md bg-canvas p-1.5 pl-3">
                {saved}
              </View>
            )}
          </View>
        )}
        {saved && !tvHero && (
          <View className={edge + ' items-start gap-2'}>{saved}</View>
        )}
        {notice && (
          <View className={edge + ' items-start gap-2'}>{notice}</View>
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
            {retry && (tv || recovery !== 'pending') && (
              <View className={tv ? 'items-start' : undefined}>
                {/* The TV's remote stays here while it tries: with no
                    shelves there is nothing else on the page to stand on. */}
                <Button
                  variant="primary"
                  focusable
                  hasTVPreferredFocus={tv}
                  onPress={recovery === 'pending' ? undefined : retry}
                >
                  <Words>
                    {recovery === 'pending' ? 'Tentando…' : 'Tentar novamente'}
                  </Words>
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
          className="flex-1"
          // The poster keeps the page's margin over it too.
          contentContainerClassName={
            'gap-section pb-section ' + (tv ? 'pt-group' : 'pt-gutter')
          }
        >
          {active && session && (
            <View
              className={
                (tv ? 'mx-1.5' : 'mx-gutter') +
                ' gap-2 rounded-md bg-raised p-4'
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
                (tv ? 'mx-1.5' : 'mx-gutter') +
                ' gap-2 rounded-md bg-raised p-4'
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
              film={marks?.film(hero) ?? hero}
              row={heroRow(rows)!.key}
              marks={marks}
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
                  frame={(content) => (
                    <View className="gap-1.5">{content}</View>
                  )}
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
                      // A card's ring and room take 6 of the phone's 16.
                      contentContainerClassName={tv ? 'gap-1.5' : 'px-2.5'}
                      // Nor is it the shelf's room under the cards.
                      className={tv ? '-mb-1' : '-mb-2.5'}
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
                      !starts &&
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
                      <View key={item.id} className="pb-1">
                        <Pressable
                          testID={'poster/' + index + '/' + item.id}
                          ref={(node) => {
                            if (
                              node &&
                              !onHero &&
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
                            // The title she finished left Continuar
                            // assistindo with its row: the card that took
                            // the focus may be out of sight (#2709).
                            if (landing) page.bring(last.current)
                            show({ id: item.id, row: row.key })
                            reachHero(false)
                            expand(false)
                          }}
                          onPress={() => {
                            remember()
                            if (actions.primary === 'play')
                              resume(item, row.key)
                            else select(item, row.key)
                          }}
                          className={cn(
                            'rounded-[11px] border-[3px] border-transparent p-[3px] focus:border-fg focus:bg-brand-tint active:opacity-74',
                            landing && !expanded && 'border-fg',
                          )}
                          style={{ width: shelfCardWidth(width, tv) + 12 }}
                        >
                          <TitleCard film={card} menu />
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
