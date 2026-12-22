import { useMemo, useRef, useState, useEffect, type ReactNode } from 'react'
import { useColors } from './palette'
import { theme } from './theme'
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
  START_TASTE,
} from './home'
import { seenRating, type SeenMark } from './title-card'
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
  const logo = (
    <Image
      accessibilityLabel="Finder"
      accessible={false}
      source={asset('finder')}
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
                style={{ height: 24, width: 24, tintColor: tint }}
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
        borderRadius: theme.radius.sm,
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
                className={`${ink} text-[15px] font-bold`}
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

/** What she saw of a title, along the bottom edge of its poster. */
function ProgressBar({ percent }: { percent: number }) {
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 4,
        backgroundColor: color.canvas,
      }}
    >
      <View
        style={{
          width: (percent + '%') as `${number}%`,
          height: 4,
          backgroundColor: color.brand,
        }}
      />
    </View>
  )
}

/** Her Já vi on a poster (#2151), as Explorar on the web stamps it: a
 * check, and her Nota when she gave one. The card's label says it. */
function SeenSeal({ mark }: { mark: SeenMark }) {
  return (
    <Text
      importantForAccessibility="no"
      accessibilityElementsHidden
      maxFontSizeMultiplier={1.2}
      className={`${ink} absolute top-[6px] left-[6px] overflow-hidden rounded-xs bg-canvas px-[6px] text-[13px] tabular-nums`}
    >
      {mark === 'seen' ? '✓' : '✓ ' + seenRating(mark)}
    </Text>
  )
}

/** The Finder's one title card (#1973): the poster, a thin progress bar
 * along its bottom edge when she started it, the episode tag of a series,
 * the title and the year with the previsto. */
export function TitleCard({
  film,
  tv = false,
  caption = true,
}: {
  film: Film
  tv?: boolean
  caption?: boolean
}) {
  const { fontScale } = useWindowDimensions()
  const { detail, percent } = cardInfo(film, fontScale)
  return (
    <>
      <Artwork film={film} lettering={caption}>
        {film.episode && (
          <Text
            className={ink}
            style={{
              position: 'absolute',
              bottom: 10,
              left: 6,
              paddingHorizontal: 6,
              borderRadius: theme.radius.xs,
              overflow: 'hidden',
              backgroundColor: color.canvas,
              fontVariant: ['tabular-nums'],
            }}
          >
            {film.episode.code}
          </Text>
        )}
        {film.seen != null && <SeenSeal mark={film.seen} />}
        {(percent > 0 || film.episode) && <ProgressBar percent={percent} />}
      </Artwork>
      {caption && (
        <Text
          numberOfLines={fontScale >= 1.2 ? undefined : 2}
          ellipsizeMode="tail"
          className={ink}
          style={{ fontSize: tv ? 17 : 16 }}
        >
          {film.title}
        </Text>
      )}
      {caption && !!detail && (
        <Text className={muted} style={{ fontSize: tv ? 14 : 12.5 }}>
          {detail}
        </Text>
      )}
    </>
  )
}

function Preview({ film }: { film: Film }) {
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
        {film.synopsis && (
          <Text numberOfLines={3} className={body}>
            {film.synopsis}
          </Text>
        )}
      </View>
    </View>
  )
}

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
    <View style={{ gap: 10 }}>
      <Artwork film={film} wide />
      <View style={{ paddingHorizontal: 18, gap: 6 }}>
        <Text className="text-caption text-brand-ink">{title}</Text>
        <Text accessibilityRole="header" className="text-display text-fg">
          {film.title}
        </Text>
        {!!facts && <Text className={muted}>{facts}</Text>}
        {film.synopsis && (
          <Text numberOfLines={3} className={body}>
            {film.synopsis}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label + ': ' + film.title}
          onPress={action.playsAtOnce ? resume : open}
          style={({ pressed }) => ({
            alignSelf: 'flex-start',
            minHeight: 48,
            paddingHorizontal: 22,
            justifyContent: 'center',
            borderRadius: theme.radius.md,
            backgroundColor: actionColor,
            opacity: pressed ? 0.8 : 1,
            marginTop: 6,
          })}
        >
          <PlayLabel>{action.label}</PlayLabel>
        </Pressable>
      </View>
    </View>
  )
}

export function CardMenu({
  film,
  row,
  tv,
  select,
  resume,
}: {
  film: Film
  row: string
  tv: boolean
  select: () => void
  resume: () => void
}) {
  const trigger = useRef<ViewNode>(null)
  const actions = cardActions(film, row)
  /** Back on the ⋯ when the menu closes, as the D-pad and the reader left it. */
  function restore() {
    if (tv) trigger.current?.requestTVFocus()
    else trigger.current?.focus()
  }
  function option(label: string, choose?: () => void, first = false) {
    return (
      <DropdownMenuItem asChild onPress={choose}>
        <Pressable
          accessibilityRole="button"
          focusable
          hasTVPreferredFocus={tv && first}
          className="min-h-12 justify-center rounded-md border-[3px] border-transparent bg-sunken px-4 focus:border-fg active:bg-brand"
        >
          <Text className="text-title-s text-fg">{label}</Text>
        </Pressable>
      </DropdownMenuItem>
    )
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
        {option(actions.details, select, true)}
        {actions.play && option(actions.play, resume)}
        {option('Fechar')}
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
  menu,
}: {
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
  // Her Sessão em andamento comes from the last answer, so Início does not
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
  const [preview, show] = useState<Film>()
  const [expanded, expand] = useState(false)
  const last = useRef<Pick<ViewNode, 'requestTVFocus'> | null>(null)
  function restore() {
    last.current?.requestTVFocus()
  }
  useEffect(() => {
    if (!tv) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', (key: string) => {
      expand(key.startsWith('menu/'))
      const [, index, id] = key.split('/')
      const item = rows[Number(index)]?.films.find((f) => f.id === id)
      if (item) show(item)
    })
    return () => sub.remove()
  }, [tv, rows])
  const current = preview ?? hero ?? start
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
        {tv && (!active || preview) && current && (
          <Preview key={current.id} film={current} />
        )}
        {!current && !active && (
          <View style={{ padding: 20, gap: 10 }}>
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
              <Pressable
                accessibilityRole="button"
                className="min-h-12 justify-center rounded-md border-[3px] border-transparent bg-brand px-4 focus:border-fg"
                onPress={retry}
              >
                <Text className="text-title-s text-fg">Tentar novamente</Text>
              </Pressable>
            )}
          </View>
        )}
        <ScrollView
          contentOffset={{ x: 0, y: !tv && selectedRow ? offset.y : 0 }}
          onScroll={
            tv
              ? undefined
              : (event) => {
                  vertical.current = event.nativeEvent.contentOffset.y
                }
          }
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 28, gap: 20, paddingTop: 12 }}
        >
          {active && session && (
            <View className="mx-4 gap-2 rounded-md bg-raised p-4">
              <Text accessibilityRole="header" className={heading}>
                {active.title}
              </Text>
              <Text className={body}>{active.attendees}</Text>
              <Pressable
                accessibilityRole="button"
                hasTVPreferredFocus={tv && !selected}
                onFocus={() => show(undefined)}
                onPress={() => openSession(session)}
                className="min-h-12 justify-center rounded-md border-[3px] border-transparent bg-brand px-4 focus:border-fg"
              >
                <Text className={ink}>{active.action}</Text>
              </Pressable>
            </View>
          )}
          {dismissInvitation && (
            <View className="gap-2 rounded-md bg-raised p-4">
              <Text accessibilityRole="header" className={heading}>
                {START_TASTE.title}
              </Text>
              <Text className={body}>{START_TASTE.text}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={dismissInvitation}
                className="min-h-12 justify-center rounded-md border-[3px] border-transparent px-4 focus:border-fg"
              >
                <Text className={ink}>{START_TASTE.dismiss}</Text>
              </Pressable>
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
          {request && (
            <Pressable
              accessibilityRole="button"
              onPress={request.go}
              className="mx-4 min-h-12 justify-center rounded-md border-[3px] border-transparent bg-raised px-4 focus:border-fg"
            >
              <Text className={ink}>Pedir filme</Text>
            </Pressable>
          )}
          {rows.map((row, index) => {
            return (
              <CinemaRow
                key={row.key}
                title={row.title}
                frame={(content) => <View style={{ gap: 6 }}>{content}</View>}
                heading={(heading, actions) => (
                  <>
                    <Text
                      accessibilityRole="header"
                      className={ink}
                      style={{
                        fontSize: tv ? 21 : theme.text.titleM.fontSize,
                        paddingLeft: tv ? 4 : 18,
                      }}
                    >
                      {heading}
                    </Text>
                    {actions}
                  </>
                )}
                track={(cards) => (
                  <ScrollView
                    horizontal
                    contentOffset={{
                      x: !tv && row === initial && selectedRow ? offset.x : 0,
                      y: 0,
                    }}
                    onScroll={
                      tv
                        ? undefined
                        : (event) => {
                            positions.current.set(
                              row.key,
                              event.nativeEvent.contentOffset.x,
                            )
                          }
                    }
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      paddingHorizontal: tv ? 0 : 14,
                      gap: 6,
                    }}
                  >
                    {cards}
                  </ScrollView>
                )}
              >
                {row.films.map((item, column) => {
                  const actions = cardActions(item, row.key)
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
                          if (node && item === (preview ?? start))
                            last.current = node as ViewNode
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={cardLabel(item)}
                        focusable
                        hasTVPreferredFocus={
                          tv &&
                          (!active || !!selected) &&
                          row === initial &&
                          item === start &&
                          !preview
                        }
                        onFocus={(event) => {
                          last.current = event.currentTarget as ViewNode
                          show(item)
                          expand(false)
                        }}
                        onPress={() => {
                          remember()
                          if (actions.primary === 'play') resume(item, row.key)
                          else select(item, row.key)
                        }}
                        style={({ focused, pressed }) => ({
                          width: tv
                            ? Math.min(width * 0.125, 180)
                            : (width < 640 ? 112 : 144) + 12,
                          padding: 3,
                          borderRadius: 11,
                          borderWidth: 3,
                          borderColor:
                            focused ||
                            (tv &&
                              !expanded &&
                              !preview &&
                              row === initial &&
                              item === start)
                              ? color.fg
                              : 'transparent',
                          backgroundColor: focused
                            ? color.brandTint
                            : 'transparent',
                          opacity: pressed ? 0.74 : 1,
                          gap: 5,
                        })}
                      >
                        <TitleCard film={item} tv={tv} />
                      </Pressable>
                      <CardMenu
                        film={item}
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
            )
          })}
        </ScrollView>
      </View>
    </View>
  )
}
