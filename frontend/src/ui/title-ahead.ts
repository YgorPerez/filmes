import { reportFailure } from '@filmes/finder/failure-report'
import type { QueryClient } from '@tanstack/react-query'
import { useState, type ComponentProps } from 'react'
import { onDemand } from './ds/on-demand'
import { savesData } from './ds/saves-data'
import { preloadSheet } from './ds/sheet'
import type { GalleryFilmSheet } from './film-sheet'
import { whenStill } from './when-rests'

// A title's sheet, ahead of the tap that opens it (#4698): the sheet's own files come as she reaches for the
// search box or a list stands still, and the title page's, far heavier, once what a search found has stood a moment, so neither the page's
// launch nor the search waits behind them. The title is read as she reaches for its card. The card does not
// read the title's page ahead: the tap opens the sheet, whose "Abrir página" does.

type TitleSheetProps = ComponentProps<typeof GalleryFilmSheet>

const sheetFile = () => import('./film-sheet')
const viewFile = () => import('./title-view')
const titleSheet = onDemand<TitleSheetProps>(
  async () => (await sheetFile()).GalleryFilmSheet,
)

// What does not come ahead is asked for again as the sheet opens, which says
// why it failed.
const ahead = (come: Promise<unknown>) => void come.catch(() => undefined)

const sheetAlone = () => Promise.all([titleSheet.preload(), preloadSheet()])

/** The sheet alone: it opens with the title's name. */
export const preloadTitleSheet = () => ahead(sheetAlone())

/** The sheet alone, once a list stands still (#4914): never in a scroll, where its files would compete with the
 * list's, nor for whoever saves data. She may open no title to say why it did not come, so it is told here. */
export const sheetAtRest = () =>
  savesData()
    ? undefined
    : whenStill(
        () =>
          void sheetAlone().catch((error: unknown) =>
            reportFailure({ operation: 'page', error }),
          ),
      )

/** The title's page that goes in it, the heavier part. */
export const preloadTitlePage = () =>
  ahead(viewFile().then((view) => view.titleView.preload()))

/** The sheet of a title: at once when its files are in, with no beat of
 * waiting. */
export function TitleSheetAhead(props: TitleSheetProps) {
  const [now] = useState(titleSheet.isLoaded)
  return titleSheet.draw(now, props, null)
}

/** How long a mouse or the focus rests on a card before it says so. */
const REST_MS = 50

/** The card one rests on: a single one at a time. */
let resting: ReturnType<typeof setTimeout> | undefined
const leave = () => clearTimeout(resting)

/** The handlers of a card's link: a press reads the title, and so does a
 * mouse or a focus that stays. No `client` in a story or a test that renders
 * the card alone. */
export function titleIntent(client: QueryClient | undefined, id: string) {
  const read = () => {
    preloadTitleSheet()
    ahead(viewFile().then((view) => view.readTitle(client, id)))
  }
  const rest = () => {
    leave()
    resting = setTimeout(read, REST_MS)
  }
  return {
    preload: false,
    onPointerDown: read,
    onMouseEnter: rest,
    onMouseLeave: leave,
    onFocus: rest,
    onBlur: leave,
  } as const
}
