// Episódios on a title's page (#3471): the rows of the open season
// (`title-rows.ts`), what draws each one, and what the page keeps of them. The
// app's `show-episodes.tsx` and the stories give the same pieces their data.
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { Platform } from 'react-native'
import type { Episode, Season } from './client'
import { EpisodeSheet, type EpisodeHistory } from './episode-menu'
import { keptCards } from './kept-cards'
import type { ViewNode } from './native-refs'
import { EarlierButton, PhoneEpisode } from './phone-episodes'
import {
  inRange,
  settledPart,
  type Earlier,
  type EpisodeRow,
  type SeasonRow,
} from './title-rows'
import { landFocus } from './tv-focus'

/** A tab's rows and how each is drawn, with what stands over the page. */
export type EpisodesPart = {
  readonly rows: readonly SeasonRow[]
  readonly draw: (row: SeasonRow) => ReactNode
  readonly over?: ReactNode
  /** The Episódio a list is to bring under the tabs: each `turn` once, as soon
   * as its row is there. The TV stays where it is while `opening` the page. */
  readonly going?: {
    readonly row: string
    readonly turn: number
    readonly opening: boolean
  }
  /** The Episódio the TV's remote is still to land on. */
  readonly landing?: string
}

/** What the page keeps while a list takes one card's views for another: the
 * part of the season that is open, where it starts and whether the ones before
 * are open, each card's own (`kept-cards.ts`), and the sheet that is open. */
export function useKeptSeason(
  season: Season | undefined,
  places: { start?: number; place?: number },
  television = Platform.isTV,
) {
  const [cards] = useState(keptCards)
  const [kept, keep] = useState<Earlier>()
  const { earlier, ...part } = settledPart(kept, season, places)
  if (earlier !== kept) keep(earlier)
  const [sheet, setSheet] = useState<{ episode: string; open: boolean }>()
  // The ⋯ that opened the sheet takes the remote back.
  const dots = useRef<ViewNode>(null)
  return {
    cards,
    earlier,
    /** Its ranges, the one open, and the Episódios in it. */
    ...part,
    chooseRange: (first: number) => keep(inRange(earlier, first)),
    /** Opens the range that has it, when it is not the one open. */
    reach: (episode: string | undefined) => {
      const at = season?.episodes.findIndex((e) => e.episode === episode) ?? -1
      const range = part.ranges.find(
        ({ start, end }) => at >= start && at < end,
      )
      if (range && range !== part.range) keep(inRange(earlier, range.first))
    },
    toggleEarlier: () => keep({ ...earlier, open: !earlier.open }),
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

/** A row of Episódios, whichever it is. */
export function SeasonRowView({
  row,
  kept,
  progress,
  controls,
  history,
  more,
  play,
  seriesImage,
  landing,
  landed,
  targetRef,
  television,
}: SeasonProps & {
  row: SeasonRow
  /** The line that says how her history goes. */
  progress: ReactNode
  /** The season's button, with what stands beside it. */
  controls: ReactNode
  play: (item: Episode) => void
  seriesImage?: string | null
  /** The Episódio the remote is to land on, and then it `landed`. */
  landing?: string
  landed?: () => void
  targetRef?: RefObject<ViewNode | null>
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
          targetRef={row.target ? targetRef : undefined}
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
    case 'notice':
      return null
  }
}

/** The sheet of the Episódio whose ⋯ she pressed. The page has it, over its
 * rows, so it stays when the card's row goes. */
export function SeasonSheet({
  rows,
  kept: { sheet, close },
  history,
  more,
  television,
}: SeasonProps & { rows: readonly SeasonRow[] }) {
  const row = rows.find(
    (row): row is EpisodeRow =>
      row.kind === 'episode' && row.key === sheet?.episode,
  )
  if (!row) return null
  return (
    <EpisodeSheet
      // What she began in one sheet is not in the next one's.
      key={row.key}
      item={row.item}
      open={!!sheet?.open}
      close={close}
      history={history(row)}
      more={more && ((extras) => more(row.listed, extras))}
      television={television}
    />
  )
}
