import {
  earlierEpisodes,
  hideEarlier,
  seasonLabel,
  synopsisLabel,
} from './title-page'
import { Children, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Image,
  BackHandler,
  Platform,
  ScrollView,
  Text,
  View,
} from 'react-native'
import type { ViewNode, ScrollNode } from './native-refs'
import { Choice, label, link } from './access'
import { episodePlayLabel, episodeStatus, watchedLabel } from './play-labels'
import { useViewport } from './viewport-root'
import type { Episode, Season } from './client'
import { ProgressBar } from './cinema'
import { runtimeText } from './title-card'
import { useColors } from './palette'
import { PlayGlyph } from './play-action'
import { landFocus } from './tv-focus'

export function SeasonSelector({
  seasons,
  chosen,
  select,
  download,
}: {
  seasons: readonly Season[]
  chosen: Season
  select: (number: number) => void
  download: ReactNode
}) {
  const { fontScale } = useViewport()
  const [choosing, open] = useState<boolean>()
  const scroll = useRef<ScrollNode>(null)
  useEffect(() => {
    if (!choosing) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      open(false)
      return true
    })
    return () => back.remove()
  }, [choosing])
  // Its button takes the remote back once the seasons are gone.
  const trigger = useRef<ViewNode>(null)
  useEffect(() => {
    if (choosing === false) landFocus(Platform.isTV, trigger.current)
  }, [choosing])
  return (
    <>
      <View className="flex-row flex-wrap items-center gap-2">
        <View
          className="grow max-w-full"
          style={{ flexBasis: 170 * fontScale }}
        >
          <Choice
            accessibilityLabel={seasonLabel(chosen.number)}
            expanded={!!choosing}
            ref={trigger}
            onPress={() => open(!choosing)}
          >
            <View className="flex-row items-center justify-between gap-2 self-stretch">
              <Text className="shrink text-title-s text-fg">
                Temporada {chosen.number}
              </Text>
              <View className="size-[9px] rotate-45 border-r-2 border-b-2 border-fg-2" />
            </View>
          </Choice>
        </View>
        {download}
      </View>
      {choosing && (
        <View className="gap-2">
          <ScrollView
            horizontal
            ref={scroll}
            className="m-[-3px]"
            contentContainerClassName="gap-2 p-[3px]"
          >
            {seasons.map((row) => (
              <View
                key={row.number}
                onLayout={(event) => {
                  if (row.number === chosen.number)
                    scroll.current?.scrollTo({
                      x: event.nativeEvent.layout.x,
                      animated: false,
                    })
                }}
              >
                <Choice
                  preferred={chosen.number === row.number}
                  selected={chosen.number === row.number}
                  onPress={() => {
                    select(row.number)
                    open(false)
                  }}
                >
                  <Text className={label}>Temporada {row.number}</Text>
                </Choice>
              </View>
            ))}
          </ScrollView>
          <Choice quiet onPress={() => open(false)}>
            <Text className={link + ' text-center'}>Fechar temporadas</Text>
          </Choice>
        </View>
      )}
    </>
  )
}

/** The cards of a season from `start` on, so the one to play is the first in
 * view (#2976), and the ones before it behind a button. Where it starts is
 * settled once, when her place is known (`start` undefined until then): after
 * Vi até aqui, the card with its Desfazer stays. */
export function SeasonCards({
  start,
  children,
}: {
  start: number | undefined
  children: ReactNode
}) {
  const [settled, settle] = useState(start)
  const [open, setOpen] = useState(false)
  if (settled === undefined && start !== undefined) settle(start)
  const from = settled ?? 0
  return (
    <View className="gap-group">
      {from > 0 && (
        <View className="items-start">
          <Choice quiet expanded={open} onPress={() => setOpen(!open)}>
            <Text className={link}>
              {open ? hideEarlier : earlierEpisodes(from)}
            </Text>
          </Choice>
        </View>
      )}
      <View className="gap-section">
        {Children.toArray(children).slice(open ? 0 : from)}
      </View>
    </View>
  )
}

/** The card's picture beside its words, not over them: on the TV and on a
 * phone held sideways, where a picture as wide as the page would leave no
 * room for the words. */
const BESIDE_FROM = 600

/** An episode as a card led by its picture (#2976), as the site's
 * `episode-card.tsx`. Play opens the device's player, full screen. */
export function PhoneEpisode({
  targetRef,
  preferred,
  item,
  seriesImage,
  play,
  download,
  mark,
  menu,
  next,
  watched,
  percent = 0,
  position,
}: {
  targetRef?: React.RefObject<ViewNode | null>
  preferred: boolean
  item: Episode
  seriesImage?: string | null
  play: () => void
  download: ReactNode
  mark: ReactNode
  /** The ⋯, beside the name. */
  menu?: ReactNode
  next: boolean
  watched?: boolean
  /** How much of it she saw, 0 to 100. */
  percent?: number
  position?: number
}) {
  const { width } = useViewport()
  const beside = Platform.isTV || width >= BESIDE_FROM
  const name = (
    <View className="min-w-0 shrink grow basis-0 gap-1">
      <Text className={label}>
        {item.code} · {item.title}
      </Text>
      <Facts {...{ item, position, next, watched }} />
      {beside && item.synopsis && (
        <Text numberOfLines={2} className="text-body-m text-fg-2">
          {item.synopsis}
        </Text>
      )}
    </View>
  )
  const picture = (
    <EpisodePicture
      item={item}
      seriesImage={seriesImage}
      percent={percent}
      small={beside}
    />
  )
  return (
    <View ref={targetRef} collapsable={false} className="gap-1">
      {/* The ring's room is given back, so the picture keeps the margin. */}
      <View className="m-[-6px]">
        <Choice
          card
          preferred={preferred}
          accessibilityLabel={episodePlayLabel(item, {
            watched,
            position,
            next,
          })}
          onPress={play}
        >
          {beside ? (
            <View className="flex-row items-center gap-gutter self-stretch">
              <View className="w-[46%]">{picture}</View>
              {name}
            </View>
          ) : (
            picture
          )}
        </Choice>
      </View>
      {!beside && (
        <View className="flex-row items-start gap-2 pt-2">
          {name}
          {menu}
        </View>
      )}
      <EpisodeFoot
        item={item}
        beside={beside}
        actions={
          <>
            {beside && menu}
            {mark}
            {download}
          </>
        }
      />
    </View>
  )
}

/** "A seguir · 45min · Já visto", under the name. */
function Facts({
  item,
  position,
  next,
  watched,
}: {
  item: Episode
  position?: number
  next: boolean
  watched?: boolean
}) {
  const status = episodeStatus(position, next)
  const facts = [
    item.runtime && runtimeText(item.runtime),
    watched && watchedLabel,
  ]
    .filter(Boolean)
    .join(' · ')
  if (!status && !facts) return null
  return (
    <View className="flex-row flex-wrap items-baseline gap-x-2">
      {!!status && <Text className={link}>{status}</Text>}
      {!!facts && <Text className="text-body-m text-fg-2">{facts}</Text>}
    </View>
  )
}

/** The still, or a card composed for an episode without one: its place in
 * the show, large, over the show's own picture held down to a tone. */
function EpisodePicture({
  item,
  seriesImage,
  percent,
  small,
}: {
  item: Episode
  seriesImage?: string | null
  percent: number
  /** Beside the words: less room for the number under the play button. */
  small: boolean
}) {
  const [failed, setFailed] = useState<string>()
  const color = useColors()
  const still = item.still === failed ? undefined : item.still
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className="aspect-video w-full items-center justify-center overflow-hidden rounded-sm bg-sunken"
    >
      {still ? (
        <Image
          accessible={false}
          source={{ uri: still }}
          onError={() => setFailed(still)}
          className="absolute size-full"
        />
      ) : (
        <>
          {!!seriesImage && (
            <Image
              accessible={false}
              source={{ uri: seriesImage }}
              className="absolute size-full opacity-25"
            />
          )}
          <View className="absolute inset-0 justify-between p-gutter">
            <Text
              maxFontSizeMultiplier={1.2}
              className="text-title-s text-fg-2"
            >
              Temporada {item.season}
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              className={(small ? 'text-title-l' : 'text-display') + ' text-fg'}
            >
              Episódio {item.number}
            </Text>
          </View>
        </>
      )}
      <View className="size-14 items-center justify-center rounded-full bg-canvas">
        <PlayGlyph color={color.fg} />
      </View>
      {percent > 0 && <ProgressBar percent={percent} />}
    </View>
  )
}

/** The synopsis on the phone, its whole on a tap, and the actions at the
 * row's end, the download last: in one place on every episode, with or
 * without a ⋯ (#2885). */
function EpisodeFoot({
  item,
  beside,
  actions,
}: {
  item: Episode
  /** Its first two lines are beside the picture already. */
  beside: boolean
  actions: ReactNode
}) {
  const [overflow, measure] = useState(false)
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      {item.synopsis && (
        <View>
          <Text
            accessible={false}
            importantForAccessibility="no"
            className={
              'absolute opacity-0 text-body-m ' + (beside ? 'w-1/2' : 'w-full')
            }
            onTextLayout={(event) =>
              measure(event.nativeEvent.lines.length > 2)
            }
          >
            {item.synopsis}
          </Text>
          {(!beside || expanded) && (
            <Text
              className="text-body-m text-fg-2"
              numberOfLines={expanded ? undefined : 2}
            >
              {item.synopsis}
            </Text>
          )}
        </View>
      )}
      <View className="flex-row flex-wrap items-center gap-2">
        {item.synopsis && overflow && (
          <Choice
            expanded={expanded}
            quiet
            accessibilityLabel={
              (expanded ? 'Recolher' : 'Ler') + ' sinopse de ' + item.code
            }
            onPress={() => setExpanded(!expanded)}
          >
            <Text className={link}>{synopsisLabel(expanded)}</Text>
          </Choice>
        )}
        <View className="ml-auto flex-row flex-wrap items-center gap-2">
          {actions}
        </View>
      </View>
    </>
  )
}
