import { useRef, useState, useEffect } from 'react'
import { theme } from './theme'
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  DeviceEventEmitter,
} from 'react-native'

import { PosterArt, CinemaRow } from './posters'
import { FilmIdentity, type Film } from './screens'
import type { ShelfData } from './client'
import { clockText } from './live'
import { homeHero, homeRows } from './home'

// The design system's dark room (theme.ts, #1949): the same tokens as the web.
const { color } = theme
export const ink = { color: color.fg, fontFamily: theme.font.strong }
export const muted = { fontFamily: theme.font.regular, color: color.fg2 }
export const accent = color.brandInk
export const heading = { ...ink, ...theme.text.titleL }
export const body = {
  ...muted,
  ...theme.text.bodyL,
  fontFamily: theme.font.regular,
}
export const codeStyle = {
  ...heading,
  ...theme.text.display,
  letterSpacing: 3,
  color: accent,
}
export const surface = color.sunken
export const canvas = color.canvas
export const actionColor = color.brand

function asset(icon: string) {
  return { uri: 'asset:/' + icon + '.png' }
}
export function Brand() {
  return (
    <Image
      accessibilityLabel="Finder"
      accessible={false}
      source={asset('finder')}
      style={{ width: 100, height: 35 }}
    />
  )
}
type Destination = { icon: string; name: string; go: () => void }
export function Navigation({
  items,
  current,
  vertical = false,
  onEnter,
  onLeave,
}: {
  items: Destination[]
  current: string
  vertical?: boolean
  onEnter?: () => void
  onLeave?: () => void
}) {
  const [active, setActive] = useState('')
  useEffect(() => {
    if (!vertical) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', (key: string) => {
      setActive(key.startsWith('menu/') ? key.slice(5) : '')
    })
    return () => sub.remove()
  }, [vertical])
  return (
    <View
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
              borderTopWidth: 1,
              borderColor: color.line,
            }
      }
    >
      {items.map(({ name, go, icon }) => {
        const here = current === icon
        const focus = active === icon
        const tint = focus ? color.fg : here ? accent : muted.color
        return (
          <Pressable
            key={icon}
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
            <Image
              source={asset(icon)}
              style={{ height: 24, width: 24, tintColor: tint }}
            />
            {(!vertical || !current || active !== '') && (
              <Text
                numberOfLines={1}
                style={{
                  ...ink,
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
    </View>
  )
}

export function Artwork({
  film,
  wide = false,
}: {
  film: Film
  wide?: boolean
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
        lettering={(title) => (
          <>
            <Image
              accessible={false}
              source={asset('cover')}
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: '80%',
                height: '55%',
                opacity: 0.5,
                tintColor: color.brand,
              }}
            />
            <Text
              accessible={false}
              numberOfLines={3}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              style={{
                ...ink,
                padding: '8%',
                fontFamily: theme.font.title,
                fontSize: 21,
              }}
            >
              {title}
            </Text>
          </>
        )}
      />
    </View>
  )
}

function Preview({ film }: { film: Film }) {
  const { height } = useWindowDimensions()
  const [failed, fail] = useState(false)
  const uri = failed ? null : film.backdrop || film.poster
  return (
    <View
      style={{
        minHeight: Math.max(162, height * 0.36),
        paddingVertical: 10,
        justifyContent: 'center',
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
      <View style={{ width: uri ? '49%' : '74%', gap: 8 }}>
        <FilmIdentity
          heading="h1"
          film={{
            title: film.title,
            facts: [
              film.kind === 'show' ? 'Série' : 'Filme',
              film.year,
              film.runtimeMinutes && film.runtimeMinutes + ' min',
              film.imdbRating && 'IMDb ' + film.imdbRating,
            ]
              .filter(Boolean)
              .join('  ·  '),
          }}
        />
        {film.synopsis && (
          <Text numberOfLines={3} style={body}>
            {film.synopsis}
          </Text>
        )}
      </View>
    </View>
  )
}

/** The phone's hero (#1953): the first of Para você, its still, what it
 * is and Assistir. The TV's is the preview of the focused card. */
function Hero({ film, play }: { film: Film; play: () => void }) {
  const facts = [
    film.kind === 'show' ? 'Série' : null,
    film.year,
    film.runtimeMinutes ? film.runtimeMinutes + ' min' : null,
  ]
    .filter(Boolean)
    .join('  ·  ')
  return (
    <View style={{ gap: 10 }}>
      <Artwork film={film} wide />
      <View style={{ paddingHorizontal: 18, gap: 6 }}>
        <Text style={{ ...muted, ...theme.text.caption, color: accent }}>
          Para você
        </Text>
        <Text
          accessibilityRole="header"
          style={{ ...ink, ...theme.text.display }}
        >
          {film.title}
        </Text>
        {!!facts && <Text style={muted}>{facts}</Text>}
        {film.synopsis && (
          <Text numberOfLines={3} style={body}>
            {film.synopsis}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Assistir ' + film.title}
          onPress={play}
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
          <Text style={{ ...ink, color: color.onBrand, ...theme.text.titleS }}>
            Assistir
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

export function Catalog({
  shelf,
  tv,
  selected,
  select,
  menu,
}: {
  shelf: ShelfData
  tv: boolean
  selected?: string
  select: (item: Film) => void
  menu: Destination[]
}) {
  const { width } = useWindowDimensions()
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
  const rows = shelf.home
    ? homeRows({
        shelves: shelf.home.shelves,
        unfinished: continuing,
        group: shelf.home.group,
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
  const hero = homeHero(rows)
  const initial =
    rows.find((row) => row.films.some((item) => item.id === selected)) ??
    rows[0]
  const start =
    initial?.films.find((f) => f.id === selected) ?? initial?.films[0]
  const [preview, show] = useState<Film>()
  const [expanded, expand] = useState(false)
  const last = useRef<Pick<View, 'requestTVFocus'> | null>(null)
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
  const current = preview ?? start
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
            current={start ? 'today' : ''}
            onEnter={() => expand(true)}
            onLeave={() => expand(false)}
            items={
              start
                ? [{ name: 'Início', icon: 'today', go: restore }, ...menu]
                : menu
            }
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
        {tv && current && <Preview key={current.id} film={current} />}
        {!current && (
          <View style={{ padding: 20, gap: 10 }}>
            <Text accessibilityRole="header" style={heading}>
              Sem títulos por aqui
            </Text>
            <Text style={body}>
              Abra Explorar para buscar filmes e séries ou mude de perfil.
            </Text>
          </View>
        )}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 28, gap: 20, paddingTop: 12 }}
        >
          {!tv && hero && <Hero film={hero} play={() => select(hero)} />}
          {rows.map((row, index) => {
            const continuing = !!row.wide
            return (
              <CinemaRow
                key={row.key}
                title={row.title}
                frame={(content) => <View style={{ gap: 6 }}>{content}</View>}
                heading={(heading, actions) => (
                  <>
                    <Text
                      accessibilityRole="header"
                      style={{
                        ...ink,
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
                {row.films.map((item) => {
                  const resume = continuing
                    ? progress.find((f) => f.id === item.id)
                    : undefined
                  const detail = resume
                    ? [resume.episode?.code, clockText(resume.position)]
                        .filter(Boolean)
                        .join(' · ')
                    : [
                        item.year,
                        item.runtimeMinutes && item.runtimeMinutes + ' min',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                  return (
                    <Pressable
                      key={item.id}
                      testID={'poster/' + index + '/' + item.id}
                      ref={(node) => {
                        if (node && item === (preview ?? start))
                          last.current = node
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={[item.title, detail]
                        .filter(Boolean)
                        .join(', ')}
                      focusable
                      hasTVPreferredFocus={
                        tv && row === initial && item === start && !preview
                      }
                      onFocus={(event) => {
                        last.current = event.currentTarget
                        show(item)
                        expand(false)
                      }}
                      onPress={() => select(item)}
                      style={({ focused, pressed }) => ({
                        width: continuing
                          ? Math.min(width * 0.52, tv ? width * 0.235 : 265)
                          : tv
                            ? Math.min(width * 0.143, 202)
                            : Math.max(132, Math.min(width * 0.31, 152)),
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
                      <Artwork film={item} wide={continuing} />

                      <Text
                        numberOfLines={2}
                        style={{ ...ink, fontSize: tv ? 17 : 15 }}
                      >
                        {item.title}
                      </Text>
                      {!!detail && (
                        <Text
                          numberOfLines={1}
                          style={{ ...muted, fontSize: 14 }}
                        >
                          {detail}
                        </Text>
                      )}
                    </Pressable>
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
