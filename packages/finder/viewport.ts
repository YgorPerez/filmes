import {
  POSTER_COLUMNS,
  postersOnly,
  type PosterRoom,
  type PosterSize,
} from './poster-size.ts'
import { theme } from './theme.ts'

// The size a screen lays out against. React Native's window size can stay at the
// landscape width after the phone player closes (#2096), while the root view is
// always laid out at the real size, so a measured root wins over the window.
export type Size = { width: number; height: number }

export function viewportSize<T extends Size>(
  window: T,
  measured: Size | null,
): T {
  if (!measured || measured.width <= 0 || measured.height <= 0) return window
  return { ...window, width: measured.width, height: measured.height }
}

/** What the system bars and the cutout cover on each edge; nothing on TV. */
export type Insets = {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/** The size left between the system bars, which pages lay out against. */
export function insideBars<T extends Size>(size: T, insets: Insets): T {
  return {
    ...size,
    width: size.width - insets.left - insets.right,
    height: size.height - insets.top - insets.bottom,
  }
}

/** The room the app's root keeps around its pages. The phone's tab bar
 * paints under the gesture bar, so it keeps the bottom room itself. */
export function pagePadding(insets: Insets, tabBar: boolean) {
  return {
    paddingTop: insets.top,
    paddingRight: insets.right,
    paddingBottom: tabBar ? 0 : insets.bottom,
    paddingLeft: insets.left,
  }
}

export function sameSize(a: Size | null, b: Size) {
  return !!a && a.width === b.width && a.height === b.height
}

/** The TV's menu, closed: a page of her shell stands beside it, and it opens
 * over the page (#3552). Início with titles runs under it. Its pieces start 48 in,
 * where no TV cuts the picture (#4147). */
export const RAIL_WIDTH = 95

/** The room of a whole TV page, 960 wide, with the closed menu beside it. */
const TV_WIDE = 960 - RAIL_WIDTH

/** The width a page has: the window's, less the closed menu beside it. */
export function pageWidth(window: number, rail: boolean) {
  return rail ? window - RAIL_WIDTH : window
}

// The catalog grid and the film page poster, by the width the page has
// (`pageWidth`): on the TV, five cards across, four on a narrower one.
export function catalogLayout(width: number, television: boolean) {
  const { gutterWide, group } = theme.spacing
  const gutter = television ? gutterWide : theme.spacing.gutter
  const columns = television ? (width < TV_WIDE ? 4 : 5) : width > 600 ? 4 : 2
  return {
    gutter,
    columns,
    cardWidth: Math.floor(
      (width - 2 * gutter - (columns - 1) * group) / columns,
    ),
    posterWidth: Math.min(220, width * (television ? 0.24 : 0.28)),
    narrowPadding: (limit: number) => Math.max(gutter, (width - limit) / 2),
  }
}

/** Explorar's grid in the size she chose (#2942), by the width the page has.
 * `posters` alone, its cards have no caption. */
export function posterGrid(
  width: number,
  television: boolean,
  size: PosterSize,
) {
  const { gutter } = catalogLayout(width, television)
  const { group } = theme.spacing
  const room: PosterRoom = television
    ? width < TV_WIDE
      ? 'middle'
      : 'wide'
    : width > 600
      ? 'middle'
      : 'phone'
  const columns = POSTER_COLUMNS[room][size]
  return {
    room,
    columns,
    cardWidth: Math.floor(
      (width - 2 * gutter - (columns - 1) * group) / columns,
    ),
    posters: postersOnly(room, size),
  }
}

/** The TV's Buscar (#3969): the width of its keys, the space between them and
 * the posters, and the posters, four a line in what the page's margins leave. */
const SEARCH = { columns: 4, keyboard: 252, gap: 20, between: 4, margin: 20 }

export function searchGrid(width: number) {
  const { columns, keyboard, gap, between, margin } = SEARCH
  const room = width - 2 * margin - keyboard - gap
  return {
    ...SEARCH,
    cardWidth: Math.floor((room - (columns - 1) * between) / columns),
  }
}

/** Where a page scrolls so the first poster she saw stays where it was,
 * once the lines hold another number of posters. `top` is where the grid
 * starts on the page; over it, the page stays. */
export function keptOffset(
  offset: number,
  top: number,
  was: { columns: number; line: number },
  now: { columns: number; line: number },
) {
  if (offset <= top) return offset
  const line = Math.floor((offset - top) / was.line)
  const into = offset - top - line * was.line
  const next = Math.floor((line * was.columns) / now.columns)
  return Math.round(top + next * now.line + (into / was.line) * now.line)
}

/** The width of a page's column: a short form or a list, a title's page, or
 * the Catálogo's grid from margin to margin. */
export type PageLayout = 'compact' | 'film' | 'wide'

/** What a page's scroll keeps around it: the margin, and at its end one
 * section gap above the tab bar (DESIGN.md, Layout). */
export function pageRoom(
  width: number,
  television: boolean,
  layout: PageLayout,
) {
  const { gutter, narrowPadding } = catalogLayout(width, television)
  return {
    paddingHorizontal:
      layout === 'compact'
        ? narrowPadding(television ? 680 : 560)
        : layout === 'film'
          ? narrowPadding(television ? 940 : 680)
          : gutter,
    // A phone's back link brings the air above its words.
    paddingTop: television ? 30 : 12,
    paddingBottom: theme.spacing.section,
  }
}

/** A shelf card's poster width, as the web's shelf lays it out (#2771):
 * 7.25rem under 600px and 9rem from there (`shelf-row.tsx`); the TV's
 * sixth of the screen, up to 240, so a row and its words leave the start of
 * the next one in sight (#3955). */
export function shelfCardWidth(width: number, television: boolean) {
  if (television) return Math.min(width / 6, 240)
  return width < 600 ? 116 : 144
}

/** body-m's line, at the system's own font size. */
const WORDS_LINE = theme.text.bodyM.lineHeight

const wideCardWidth = (height: number) => Math.round((height * 16) / 9)

/** The card the TV's remote is on (#3955), 16:9 and as tall as the posters
 * beside it, and the room of its words: the facts, on two lines in a large
 * font, and three of synopsis. Every row keeps that room, so none moves as a
 * card opens. */
export function openCard(poster: number, fontScale: number) {
  const height = poster * 1.5
  const factLines = fontScale < 1.3 ? 1 : 2
  return {
    width: wideCardWidth(height),
    height,
    factLines,
    words: 6 + Math.ceil((factLines + 3) * WORDS_LINE * fontScale),
  }
}

/** The resume row leaves the next card in sight on a phone. */
export function resumeCardWidth(width: number, television: boolean) {
  return television
    ? wideCardWidth(shelfCardWidth(width, true) * 1.5)
    : Math.min(width * 0.74, 320)
}

/** Início's hero (#2943). On a phone, a 2:3 poster inside the margin, never
 * past the tab bar; on a wide phone, a band across it. The TV has none
 * (#3955). */
export function heroBox({ width, height }: Size) {
  if (width >= 600)
    return { wide: true, height: Math.max(320, Math.round(height * 0.6)) }
  const poster = (width - 2 * theme.spacing.gutter) * 1.5
  return {
    wide: false,
    height: Math.round(Math.min(poster, Math.max(416, height - 170))),
  }
}
