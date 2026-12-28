import { Image } from './image'
import {
  closeRanges,
  type EpisodeRange,
  rangeAt,
  rangeLabel,
  rangeName,
  rangeText,
} from './episode-ranges'
import {
  earlierEpisodes,
  hideEarlier,
  seasonLabel,
  TITLE_PAGE,
} from './title-page'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import type { ViewNode, ScrollNode } from './native-refs'
import { Choice, label, link } from './access'
import {
  episodeAirDate,
  UPCOMING_HEADING,
  UPCOMING_WARNING,
  upcomingEpisode,
  episodePlayLabel,
  episodeStatus,
  watchedLabel,
} from './play-labels'
import { useViewport } from './viewport-root'
import type { Episode, Season } from './client'
import { episodeDetails, episodeOffer } from './episode-marks'
import {
  EpisodeMenuButton,
  HistoryButton,
  type EpisodeHistory,
} from './episode-menu'
import { cutShort, SYNOPSIS_LINES, type KeptCards } from './kept-cards'
import type { SeasonReading } from './season-reading'
import type { EpisodeRow } from './title-rows'
import { Dialog, DialogContent } from './ui/dialog'
import { PageFrameContext } from './use-landing'
import { ProgressBar } from './cinema'
import { runtimeText } from './title-card'
import { useColors } from './palette'
import { PlayGlyph } from './play-action'
import { landFocus } from './tv-focus'
import { useEpisodeSynopsis } from './use-episode-synopsis'
import { useInSight } from './use-in-sight'
import { usePageBack } from './use-page-back'
import {
  translatedAfter,
  type BrowserTranslator,
  type Translated,
} from './use-translation'

type Option = {
  value: number
  text: string
  /** For a screen reader, when the text alone does not say it. */
  name?: string
}

type SelectorProps = {
  seasons: readonly Season[]
  chosen: Season
  select: (number: number) => void
  /** None with 100 Episódios or fewer. */
  ranges: readonly EpisodeRange[]
  /** The place of the first card there is, whose range it is until she
   * scrolls. */
  first: number
  selectRange: (range: EpisodeRange) => void
  reading: SeasonReading
  television?: boolean
}

/** The range before her, by the row the page is at. */
function useRangeRead({ chosen, ranges, first, reading }: SelectorProps) {
  const row = useSyncExternalStore(reading.watch, reading.now)
  const at = chosen.episodes.findIndex(({ episode }) => episode === row)
  return rangeAt(ranges, at < 0 ? first : at)
}

/** The season's button and, beside it, the one of its Faixas de episódios
 * (#3475), when it has them; a season alone has none. As on the site, what
 * they open is a sheet on the phone. On the TV it is a line under them. */
export function SeasonSelector({
  download,
  ...selector
}: SelectorProps & {
  /** Beside them, where they stand on the page. */
  download?: ReactNode
}) {
  const {
    seasons,
    chosen,
    select,
    ranges,
    selectRange,
    reading,
    television = Platform.isTV,
  } = selector
  const range = useRangeRead(selector)
  const alone = seasons.length < 2
  const [choosing, open] = useState<'season' | 'range'>()
  // The button that opened the options takes the remote back once they are gone.
  const [left, leave] = useState<ViewNode | null>(null)
  const trigger = useRef<ViewNode>(null)
  const close = () => {
    open(undefined)
    leave(trigger.current)
  }
  // The phone's sheet hears Back itself.
  usePageBack(television && !!choosing, close)
  useEffect(() => landFocus(television, left), [television, left])
  const turn = (which: typeof choosing) => (button: ViewNode | null) => {
    if (choosing === which) return close()
    trigger.current = button
    leave(null)
    open(which)
  }
  const choices: Choices = {
    season: {
      title: 'Temporada',
      closing: 'Fechar temporadas',
      current: chosen.number,
      options: seasons.map(({ number }) => ({
        value: number,
        text: 'Temporada ' + number,
      })),
      select: (number) => {
        select(number)
        close()
      },
    },
    range: range && {
      title: 'Faixa de episódios',
      closing: closeRanges,
      current: range.first,
      options: ranges.map((each) => ({
        value: each.first,
        text: rangeText(each),
        name: rangeName(each),
      })),
      // The remote goes to the range's first card, not back to the button.
      select: (first) => {
        open(undefined)
        selectRange(ranges.find((each) => each.first === first)!)
      },
    },
  }
  const Rows = television ? OptionsLine : OptionsSheet
  return (
    <>
      <View className="flex-row flex-wrap items-center gap-2">
        {(!alone || range) && (
          <View
            className="grow flex-row flex-wrap gap-2"
            onLayout={({ nativeEvent }) =>
              reading.laidOut(nativeEvent.layout.height)
            }
          >
            {!alone && (
              <SelectorButton
                label={seasonLabel(chosen.number)}
                text={'Temporada ' + chosen.number}
                open={choosing === 'season'}
                press={turn('season')}
              />
            )}
            {range && (
              <SelectorButton
                label={rangeLabel(range)}
                text={(alone ? 'Episódios ' : '') + rangeText(range)}
                open={choosing === 'range'}
                press={turn('range')}
              />
            )}
          </View>
        )}
        {download}
      </View>
      <Rows chosen={choosing && choices[choosing]} close={close} />
    </>
  )
}

type Options = {
  title: string
  closing: string
  options: readonly Option[]
  current: number
  select: (value: number) => void
}
type Choices = { season: Options; range?: Options }

/** A sheet from the phone's foot, one option under the other. */
function OptionsSheet({
  chosen,
  close,
}: {
  chosen?: Options
  close: () => void
}) {
  return (
    <Dialog open={!!chosen} onOpenChange={(next) => next || close()}>
      <DialogContent side="bottom">
        {/* The sheet has a scroll of its own, not the page's. */}
        <PageFrameContext value={null}>
          {chosen && (
            <ScrollView
              className="grow-0"
              contentContainerClassName="gap-2 p-4"
            >
              <Text accessibilityRole="header" className="text-title-m text-fg">
                {chosen.title}
              </Text>
              {chosen.options.map(({ value, text, name }) => (
                <Choice
                  key={value}
                  selected={value === chosen.current}
                  accessibilityLabel={name}
                  onPress={() => chosen.select(value)}
                >
                  <Text className={label}>
                    {(value === chosen.current ? '✓ ' : '') + text}
                  </Text>
                </Choice>
              ))}
            </ScrollView>
          )}
        </PageFrameContext>
      </DialogContent>
    </Dialog>
  )
}

/** The TV's: a line of them, at the one chosen. */
const OptionsLine = ({
  chosen,
  close,
}: {
  chosen?: Options
  close: () => void
}) => chosen && <Line {...chosen} close={close} />

function SelectorButton({
  label: name,
  text,
  open,
  press,
}: {
  label: string
  text: string
  open: boolean
  press: (button: ViewNode | null) => void
}) {
  const { fontScale } = useViewport()
  const button = useRef<ViewNode>(null)
  return (
    <View className="grow max-w-full" style={{ flexBasis: 150 * fontScale }}>
      <Choice
        accessibilityLabel={name}
        expanded={open}
        ref={button}
        onPress={() => press(button.current)}
      >
        <View className="flex-row items-center justify-between gap-2 self-stretch">
          <Text className="shrink text-title-s text-fg">{text}</Text>
          <View className="size-[9px] rotate-45 border-r-2 border-b-2 border-fg-2" />
        </View>
      </Choice>
    </View>
  )
}

function Line({
  options,
  current,
  select,
  closing,
  close,
}: Options & { close: () => void }) {
  const scroll = useRef<ScrollNode>(null)
  return (
    <View className="gap-2">
      <ScrollView
        horizontal
        ref={scroll}
        className="m-[-3px]"
        contentContainerClassName="gap-2 p-[3px]"
      >
        {options.map(({ value, text, name }) => (
          <View
            key={value}
            onLayout={(event) => {
              if (value === current)
                scroll.current?.scrollTo({
                  x: event.nativeEvent.layout.x,
                  animated: false,
                })
            }}
          >
            <Choice
              preferred={value === current}
              selected={value === current}
              accessibilityLabel={name}
              onPress={() => select(value)}
            >
              <Text className={label}>{text}</Text>
            </Choice>
          </View>
        ))}
      </ScrollView>
      <Choice quiet onPress={close}>
        <Text className={link + ' text-center'}>{closing}</Text>
      </Choice>
    </View>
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

/** What puts a synopsis in Portuguese (#4419). */
export type SynopsisTranslation = {
  names: readonly string[]
  translator: BrowserTranslator | null
  /** Opens a text in the phone's own translator, when it has one. */
  elsewhere?: (text: string) => void
}

/** What the page keeps of a card, and the translation of its synopsis, which
 * goes on by the Episódio too: a list draws another one in these views. */
function useKeptCard(
  { key, item }: EpisodeRow,
  cards: KeptCards,
  { names, translator }: SynopsisTranslation,
) {
  const kept = useSyncExternalStore(cards.watch, () => cards.of(key))
  const keep = useCallback(
    (change: Translated<string>) =>
      cards.keep(key, {
        translation: translatedAfter(cards.of(key).translation, change),
      }),
    [cards, key],
  )
  const { node, seen } = useInSight(
    key,
    !!translator && item.synopsisLanguage === 'en',
  )
  const synopsis = useEpisodeSynopsis(item, {
    names,
    translator,
    place: [kept.translation, keep],
    seen,
  })
  return { kept, node, synopsis }
}

/** The label and the text as one, which is what a card measures. */
export const synopsisText = ({
  label,
  text,
}: {
  label?: string
  text?: string
}) => text && [label, text].filter(Boolean).join(' · ')

/** An episode as a card led by its picture (#2976), as the site's
 * `episode-card.tsx`. Play opens the device's player, full screen. It keeps
 * nothing itself (#3471): a list draws another Episódio in its views. */
export function PhoneEpisode({
  row,
  cards,
  translation,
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
  translation: SynopsisTranslation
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
  const { kept, node, synopsis: said } = useKeptCard(row, cards, translation)
  const synopsis = synopsisText(said)
  const cut = !!kept.cut
  const beside = television || width >= BESIDE_FROM
  const offer = episodeOffer({ more, mark: !!history, cut })
  const { credits, rating } = episodeDetails(item)
  const expanded = !!kept.expanded
  const preview = synopsis && (
    <Synopsis
      text={synopsis}
      whole={expanded}
      laidOut={
        expanded
          ? undefined
          : (lines) => {
              const now = cutShort(lines, synopsis)
              if (now !== cut) cards.keep(key, { cut: now })
            }
      }
    />
  )
  const name = (
    <View className="min-w-0 shrink grow basis-0 gap-1">
      <Text className={label}>
        {[item.code, item.title].filter(Boolean).join(' · ')}
      </Text>
      <Facts {...{ item, position, next, watched, rating }} />
      {upcomingEpisode(item) && (
        <Text className="text-body-m text-brand-ink">{UPCOMING_WARNING}</Text>
      )}
      {beside && !expanded && preview}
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
    <View ref={node} className="gap-1">
      {row.upcomingHeading && (
        <View className="mb-2 border-t border-line pt-3">
          <Text accessibilityRole="header" className={label}>
            {UPCOMING_HEADING}
          </Text>
        </View>
      )}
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
      <DetailsRow
        code={item.code}
        more={cut || credits.length > 0}
        expanded={expanded}
        turn={() => cards.keep(key, { expanded: !expanded })}
        synopsis={said}
        elsewhere={
          said.stuck && item.synopsis && translation.elsewhere
            ? () => translation.elsewhere?.(item.synopsis!)
            : undefined
        }
      />
      {(!beside || expanded) && preview}
      {expanded &&
        credits.map((line) => (
          <Text key={line} className="text-body-m text-fg-2">
            {line}
          </Text>
        ))}
    </View>
  )
}

/** Under the card: Detalhes, and beside it what turns the synopsis to the
 * other language. What makes the translation, here or in another app, waits
 * for the details to open. */
function DetailsRow({
  code,
  more,
  expanded,
  turn,
  synopsis: { action, notice },
  elsewhere,
}: {
  code: string
  /** They say more than the card. */
  more: boolean
  expanded: boolean
  turn: () => void
  synopsis: ReturnType<typeof useEpisodeSynopsis>
  elsewhere?: () => void
}) {
  const details = more || !!action?.makes || !!elsewhere
  const turns = action && (expanded || !action.makes)
  if (!details && !turns) return null
  return (
    <>
      <View className="flex-row flex-wrap items-start gap-x-3">
        {details && (
          <Choice
            quiet
            expanded={expanded}
            accessibilityLabel={'Detalhes de ' + code}
            onPress={turn}
          >
            <Text className={link}>
              {expanded ? 'Recolher detalhes' : 'Detalhes'}
            </Text>
          </Choice>
        )}
        {turns && (
          <Choice
            quiet
            busy={action.busy}
            accessibilityLabel={action.words + ': ' + code}
            onPress={action.press}
          >
            <Text className={link}>{action.words}</Text>
          </Choice>
        )}
        {expanded && elsewhere && (
          <Choice
            quiet
            accessibilityLabel={ELSEWHERE + ': ' + code}
            onPress={elsewhere}
          >
            <Text className={link}>{ELSEWHERE}</Text>
          </Choice>
        )}
      </View>
      {expanded && notice && (
        <Text
          accessibilityLiveRegion="polite"
          className="text-caption text-fg-2"
        >
          {notice}
        </Text>
      )}
    </>
  )
}
const ELSEWHERE = TITLE_PAGE.outside.translation.elsewhere

/** "A seguir · 45min · Já visto", under the name. */
function Facts({
  rating,
  item,
  position,
  next,
  watched,
}: {
  item: Episode
  rating?: string
  position?: number
  next: boolean
  watched?: boolean
}) {
  const status = episodeStatus(position, next)
  const facts = [
    episodeAirDate(item),
    item.runtime && runtimeText(item.runtime),
    rating,
    watched && watchedLabel,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <View className="flex-row flex-wrap items-baseline gap-x-2">
      {!!status && <Text className={link}>{status}</Text>}
      <Text className="text-body-m text-fg-2">{facts}</Text>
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

/** The compact preview and its full text share the same wording. */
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
