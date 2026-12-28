// Episódios on a title's page (#3471): the rows of the open season
// (`title-rows.ts`), what draws each one, and what the page keeps of them. The
// app's `show-episodes.tsx` and the stories give the same pieces their data.
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Platform, View } from 'react-native'
import { label } from './access'
import { emptySeason } from './title-page'
import type { Episode, Season } from './client'
import { type EpisodeRange, rangeName } from './episode-ranges'
import { EpisodeSheet, type EpisodeHistory } from './episode-menu'
import { episodeSynopsis } from './episode-marks'
import { keptCards } from './kept-cards'
import type { ViewNode } from './native-refs'
import { EarlierButton, PhoneEpisode } from './phone-episodes'
import { phoneTranslator, type PhoneTranslator } from './phone-translator'
import {
  foldEarlier,
  openAt,
  openEarlier,
  type SeasonWindow,
} from './season-window'
import { seasonReading, type SeasonReading } from './season-reading'
import {
  wholeOf,
  settledPart,
  type EpisodeRow,
  type KeptPart,
  type Onward,
  type SeasonRow,
} from './title-rows'
import type { ColumnLine } from './tv-columns'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** The Episódio a list is to bring under the tabs, each `turn` once, as soon as
 * its row is there; with none, the start of what is under them, when the page
 * is past it. The TV stays where it is while `opening` the page. */
export type Going = {
  readonly turn: number
  readonly row?: string
  readonly opening?: boolean
}

/** A tab's rows and how each is drawn, with what stands over the page. */
export type EpisodesPart = {
  readonly rows: readonly SeasonRow[]
  readonly draw: (row: SeasonRow) => ReactNode
  readonly over?: ReactNode
  /** The TV's Temporadas (#3967), beside the rows of the open one. */
  readonly seasons?: {
    readonly lines: readonly ColumnLine<number>[]
    readonly open: number
    readonly choose: (season: number) => void
  }
  readonly going?: Going
  /** The Episódio the TV's remote is still to land on. */
  readonly landing?: string
  /** A Temporada with ranges hears where she is in it, and its buttons stay
   * under the phone's tabs, as on the site. */
  readonly long?: {
    readonly reading: SeasonReading
    readonly bar: ReactNode
  }
}

/** What the page keeps while a list takes one card's views for another: the
 * cards of the season that are on it, each card's own (`kept-cards.ts`), where
 * she asked to go, and the sheet that is open. */
export function useKeptSeason(
  season: Season | undefined,
  places: { start?: number; place?: number },
  {
    television = Platform.isTV,
    lookupCode,
    title,
    translator = phoneTranslator,
  }: {
    television?: boolean
    /** The show's, which a translation leaves as it is. */
    title: string
    translator?: PhoneTranslator
    /** The code she looked for, which the page opens on. */
    lookupCode?: string
  },
) {
  const elsewhere = useElsewhere(translator, television)
  const [cards] = useState(keptCards)
  const [reading] = useState(seasonReading)
  const [kept, keep] = useState<KeptPart>()
  const { part, ...shown } = settledPart(kept, season, places)
  if (part !== kept) keep(part)
  const { whole, window } = shown
  const open = (next: SeasonWindow) => {
    keep({ season: season?.number, window: next })
    // The first card says the range, until she scrolls.
    reading.read(undefined)
  }
  // Each time she asks for a card, a list goes to its row, drawn or not, and
  // to where the season starts when she opened another part of it.
  const [asked, ask] = useState({ turn: lookupCode ? 1 : 0, top: false })
  const goTo = (top: boolean) => ask({ turn: asked.turn + 1, top })
  const [sheet, setSheet] = useState<{ episode: string; open: boolean }>()
  // The ⋯ that opened the sheet takes the remote back.
  const dots = useRef<ViewNode>(null)
  return {
    cards,
    translation: {
      names: [title],
      translator: translator.inline ?? null,
      elsewhere,
    },
    reading,
    ...shown,
    /** At hers when the range has it, as on the site. On the TV the remote
     * goes to the first card, and the page with it. */
    chooseRange: ({ start, end }: EpisodeRange) => {
      const hers = places.start ?? -1
      open(openAt(whole, hers >= start && hers < end ? hers : start))
      if (!television) goTo(true)
    },
    /** Open the list at the first episode of the chosen part, even in another season or range. */
    choosePart: (chosen: Season, episode: string) => {
      const at = chosen.episodes.findIndex((item) => item.episode === episode)
      if (at < 0) return
      keep({ season: chosen.number, window: openAt(wholeOf(chosen), at) })
      reading.read(undefined)
      goTo(true)
    },
    /** She chose another season, whose line keeps the TV's remote. */
    choseSeason: () => {
      if (!television) goTo(true)
    },
    /** She went on from the last card, which is far down the page: to a range,
     * from its start, or to the next season. */
    wentOn: (range?: EpisodeRange) => {
      if (range) open(openAt(whole, range.start))
      goTo(true)
    },
    /** Escolher episódio: the page goes to it, open anew there when it is not
     * among the cards it has. */
    reach: (episode: string | undefined) => {
      const at = season?.episodes.findIndex((e) => e.episode === episode) ?? -1
      if (at >= 0 && !shown.episodes.some((e) => e.episode === episode))
        open(openAt(whole, at))
      goTo(false)
    },
    /** Where the page is to go, `target` when she asked for hers. The TV's
     * goes to the card its remote lands on. */
    going: (
      rows: readonly SeasonRow[],
      target: Episode | undefined,
    ): Going | undefined => {
      const { turn, top } = asked
      if (turn === 0) return undefined
      if (top && !television) return { turn }
      const opening = !!lookupCode && turn === 1
      if (opening && target?.code !== lookupCode) return undefined
      const row = top ? firstCard(rows) : target?.episode
      return row === undefined ? undefined : { row, turn, opening }
    },
    /** The ones before, a range at a time, and then folded again. */
    toggleEarlier: () =>
      open(
        shown.earlier.open
          ? foldEarlier(whole, window)
          : openEarlier(whole, window),
      ),
    sheet,
    show: (episode: string, from: ViewNode | null) => {
      dots.current = from
      setSheet({ episode, open: true })
    },
    close: () => {
      setSheet((now) => now && { ...now, open: false })
      landFocus(television, dots.current)
    },
  }
}

/** What opens a text in the phone's own translator, when it has one. The TV
 * opens no other app. */
function useElsewhere(translator: PhoneTranslator, television: boolean) {
  const [has, set] = useState(false)
  useEffect(() => {
    if (television) return
    let here = true
    void translator.available().then((can) => {
      if (here) set(can)
    })
    return () => {
      here = false
    }
  }, [television, translator])
  return has && !television ? translator.open : undefined
}

/** The first Episódio there is, by its row. */
export const firstCard = (rows: readonly SeasonRow[]) =>
  rows.find(({ kind }) => kind === 'episode')?.key

type SeasonProps = {
  kept: ReturnType<typeof useKeptSeason>
  history: (row: EpisodeRow) => EpisodeHistory | undefined
  /** What the sheet of an episode that plays offers besides. */
  more?: (
    item: Episode,
    sheet: { close: () => void; first: boolean },
  ) => ReactNode
  television?: boolean
}

/** The site's words (`season-previews.tsx`). */
const onwardWords = (to: Onward) =>
  'range' in to
    ? `Ver os ${rangeName(to.range).toLowerCase()}`
    : `Ir para a Temporada ${to.season}`

/** A row of Episódios, whichever it is. */
export function SeasonRowView({
  row,
  reveal,
  kept,
  progress,
  controls,
  history,
  more,
  play,
  onward,
  seriesImage,
  landing,
  landed,
  television,
}: SeasonProps & {
  row: SeasonRow
  reveal?: (item: Episode) => void
  /** The line that says how her history goes. */
  progress: ReactNode
  /** The season's button, with what stands beside it. */
  controls: ReactNode
  play: (item: Episode) => void
  /** Goes on from the last card. */
  onward: (to: Onward) => void
  seriesImage?: string | null
  /** The Episódio the remote is to land on, and then it `landed`. */
  landing?: string
  landed?: () => void
}) {
  const { sheet } = kept
  switch (row.kind) {
    case 'progress':
      return progress
    case 'season':
      return controls
    case 'earlier':
      return (
        <EarlierButton
          count={row.count}
          open={row.open}
          press={kept.toggleEarlier}
        />
      )
    case 'episode':
      return (
        <PhoneEpisode
          row={row}
          cards={kept.cards}
          reveal={reveal && (() => reveal(row.listed))}
          translation={kept.translation}
          preferred={row.key === landing}
          landed={landed}
          seriesImage={seriesImage}
          history={history(row)}
          more={!!more}
          menu={{
            open: !!sheet?.open && sheet.episode === row.key,
            show: (dots) => kept.show(row.key, dots),
          }}
          play={() => play(row.listed)}
          television={television}
        />
      )
    case 'onward':
      return (
        <View className="items-center">
          <Button focusable onPress={() => onward(row.to)}>
            <Text>{onwardWords(row.to)}</Text>
          </Button>
        </View>
      )
    case 'notice':
      return row.empty === undefined ? null : (
        <Text className={label}>{emptySeason(row.empty)}</Text>
      )
  }
}

/** The sheet of the Episódio whose ⋯ she pressed. The page has it, over its
 * rows, so it stays when the card's row goes. */
export function SeasonSheet({
  rows,
  kept: { cards, sheet, close },
  history,
  more,
  television,
}: SeasonProps & { rows: readonly SeasonRow[] }) {
  const row = rows.find(
    (row): row is EpisodeRow =>
      row.kind === 'episode' && row.key === sheet?.episode,
  )
  const { translation } = useSyncExternalStore(cards.watch, () =>
    cards.of(sheet?.episode ?? ''),
  )
  if (!row) return null
  return (
    <EpisodeSheet
      // What she began in one sheet is not in the next one's.
      key={row.key}
      item={row.item}
      synopsis={episodeSynopsis(row.item, translation).whole}
      open={!!sheet?.open}
      close={close}
      history={history(row)}
      more={more && ((extras) => more(row.listed, extras))}
      television={television}
    />
  )
}
