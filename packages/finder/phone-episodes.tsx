import { Image } from './image'
import { earlierEpisodes, hideEarlier, seasonLabel } from './title-page'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import type { ViewNode, ScrollNode } from './native-refs'
import { Choice, label, link } from './access'
import { episodePlayLabel, episodeStatus, watchedLabel } from './play-labels'
import { useViewport } from './viewport-root'
import type { Episode, Season } from './client'
import { episodeOffer } from './episode-marks'
import {
  EpisodeMenuButton,
  HistoryButton,
  type EpisodeHistory,
} from './episode-menu'
import { cutShort, SYNOPSIS_LINES, type KeptCards } from './kept-cards'
import type { EpisodeRow } from './title-rows'
import { ProgressBar } from './cinema'
import { runtimeText } from './title-card'
import { useColors } from './palette'
import { PlayGlyph } from './play-action'
import { landFocus } from './tv-focus'
import { usePageBack } from './use-page-back'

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
  usePageBack(!!choosing, () => open(false))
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
          style={{ flexBasis: 150 * fontScale }}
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

/** The way to the Episódios before the first card, there and back. */
export function EarlierButton({
  count,
  open,
  press,
}: {
  count: number
  open: boolean
  press: () => void
}) {
  return (
    <View className="items-start">
      <Choice quiet expanded={open} onPress={press}>
        <Text className={link}>
          {open ? hideEarlier : earlierEpisodes(count)}
        </Text>
      </Choice>
    </View>
  )
}

/** The card's picture beside its words, not over them: on the TV and on a
 * phone held sideways, where a picture as wide as the page would leave no
 * room for the words. */
const BESIDE_FROM = 600

/** An episode as a card led by its picture (#2976), as the site's
 * `episode-card.tsx`. Play opens the device's player, full screen. It keeps
 * nothing itself (#3471): a list draws another Episódio in its views. */
export function PhoneEpisode({
  row,
  cards,
  targetRef,
  preferred,
  landed,
  seriesImage,
  play,
  history,
  more,
  menu,
  television = Platform.isTV,
}: {
  row: EpisodeRow
  /** What the page keeps of each card. */
  cards: KeptCards
  targetRef?: React.RefObject<ViewNode | null>
  /** The remote is to land on it, and then it `landed`. */
  preferred: boolean
  landed?: () => void
  seriesImage?: string | null
  play: () => void
  /** Vi até aqui, or its undo. */
  history?: EpisodeHistory
  /** An episode that plays offers more, in its sheet. */
  more: boolean
  /** Its sheet, which the page draws: whether it is open, and what opens it. */
  menu: { open: boolean; show: (dots: ViewNode | null) => void }
  television?: boolean
}) {
  const { width } = useViewport()
  const { key, item, next, watched, position, percent } = row
  const kept = useSyncExternalStore(cards.watch, () => cards.of(key))
  const cut = !!kept.cut
  const beside = television || width >= BESIDE_FROM
  const offer = episodeOffer({ more, mark: !!history, cut })
  const synopsis = item.synopsis && (
    <Synopsis
      text={item.synopsis}
      // With nothing to do on the card there is no sheet to read it in: whole
      // from its first draw, or it would grow after a list measured it (#3472).
      whole={!more && !history}
      // The ⋯ of an episode that plays has it whole, cut or not.
      laidOut={
        history && !more
          ? (lines) => {
              const now = cutShort(lines, item.synopsis!)
              if (now !== cut) cards.keep(key, { cut: now })
            }
          : undefined
      }
    />
  )
  const name = (
    <View className="min-w-0 shrink grow basis-0 gap-1">
      <Text className={label}>
        {item.code} · {item.title}
      </Text>
      <Facts {...{ item, position, next, watched }} />
      {beside && synopsis}
    </View>
  )
  const action =
    offer === 'menu' ? (
      <EpisodeMenuButton code={item.code} open={menu.open} show={menu.show} />
    ) : (
      offer === 'mark' &&
      history && <HistoryButton compact history={history} code={item.code} />
    )
  const picture = (
    <EpisodePicture
      item={item}
      seriesImage={seriesImage}
      percent={percent}
      small={beside}
      failed={kept.failed}
      fail={(still) => cards.keep(key, { failed: still })}
    />
  )
  return (
    <View ref={targetRef} collapsable={false} className="gap-1">
      <View className="flex-row items-start gap-2">
        {/* The ring's room is given back, so the picture keeps the margin. */}
        <View className="m-[-6px] shrink grow basis-0">
          <Choice
            card
            preferred={preferred}
            accessibilityLabel={episodePlayLabel(item, {
              watched,
              position,
              next,
            })}
            onPress={play}
            onFocus={preferred ? landed : undefined}
          >
            {beside ? (
              <View className="flex-row items-start gap-gutter self-stretch">
                <View className="w-[46%]">{picture}</View>
                {name}
              </View>
            ) : (
              picture
            )}
          </Choice>
        </View>
        {beside && action}
      </View>
      {!beside && (
        <View className="flex-row items-start gap-2 pt-2">
          {name}
          {action}
        </View>
      )}
      {!beside && synopsis}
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
  failed,
  fail,
}: {
  item: Episode
  seriesImage?: string | null
  percent: number
  /** Beside the words: less room for the number under the play button. */
  small: boolean
  /** The still that did not come. */
  failed?: string
  fail: (still: string) => void
}) {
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
          // A list draws another Episódio here: its picture is its own from
          // the first frame, and one that fails late says so of nobody else.
          key={still}
          accessible={false}
          source={{ uri: still }}
          onError={() => fail(still)}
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

/** Two lines of it, the rest in the sheet: `whole` where there is no sheet
 * to read it in. */
function Synopsis({
  text,
  whole,
  laidOut,
}: {
  text: string
  whole: boolean
  /** Hears the lines she sees, where whether it is cut changes the card. */
  laidOut?: (lines: readonly { text: string }[]) => void
}) {
  return (
    <Text
      className="text-body-m text-fg-2"
      numberOfLines={whole ? undefined : SYNOPSIS_LINES}
      onTextLayout={laidOut && ((event) => laidOut(event.nativeEvent.lines))}
    >
      {text}
    </Text>
  )
}
