import { hideEarlier, earlierEpisodes } from '@filmes/finder/title-page'
import { type EpisodeRange, rangeName } from '@filmes/finder/episode-ranges'
import {
  Children,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Button } from './ds/button'
import { useNearEnd } from './ds/near-end'
import { useKeptEntry } from './kept-choice'
import { ManyCards } from './many-cards'
import type { Reading } from './season-reading'
import {
  earlierFrom,
  foldEarlier,
  grow,
  limitOf,
  openAt,
  openEarlier,
  reach,
  type SeasonWindow,
} from './season-window'

// The cards of a Temporada, one after the other from the one to play (#2976). A long one is a list for each of its
// Faixas de episódios (#3474), so a screen reader hears which one it is in, and they follow one another as she
// scrolls. The card of the one playing stays in the page wherever the list is open, so it plays on.

type ListProps = {
  number: number
  episodes: readonly { episode: string }[]
  ranges: readonly EpisodeRange[]
  /** What she asked for with the selector; each time is another object. */
  jump?: { readonly range?: number }
  /** How many times she asked for hers (Escolher episódio). */
  recalls: number
  /** The place of the one to play, and of the one playing, -1 with none here. */
  start: number
  playing: number
  reading: Reading
  /** What goes on from the last card, at the place given. */
  onward: (end: number) => ReactNode
  /** The cards, one for each episode. */
  children: ReactNode
}

/** The place she asked for: hers, when it is in the range she chose. */
function placeAsked(
  { ranges, start, playing }: ListProps,
  chose: number | undefined,
) {
  // Without ranges the list holds the one playing as well, so it starts there
  // only when that comes before.
  if (ranges.length === 0) return playing < 0 ? start : Math.min(start, playing)
  const hers = playing < 0 ? start : playing
  const range = ranges.find(({ first }) => first === chose)
  if (!range || (hers >= range.start && hers < range.end)) return hers
  return range.start
}

type Asked = Pick<ListProps, 'jump' | 'recalls' | 'playing'>

const same = (a: Asked, b: Asked) =>
  a.jump === b.jump && a.recalls === b.recalls && a.playing === b.playing

/** The place she asked for since what was `seen`, if any. */
function askedSince(seen: Asked, props: ListProps) {
  const { jump, recalls } = props
  if (seen.recalls !== recalls) return placeAsked(props, undefined)
  return jump && seen.jump !== jump ? placeAsked(props, jump.range) : undefined
}

/** The cards drawn. Where they start holds while the season is open, until
 * she asks for another place: a card must not leave from over the one
 * playing. Back finds the page as long as she left it. */
function useSeasonWindow(props: ListProps) {
  const { episodes, ranges, jump, recalls, playing } = props
  const season = { length: episodes.length, ranges, playing }
  const [kept, keep] = useKeptEntry<SeasonWindow>(
    `episodios ${episodes[0]?.episode}`,
  )
  const [window, set] = useState(
    () => kept ?? openAt(season, placeAsked(props, jump?.range)),
  )
  const now = { jump, recalls, playing }
  const [seen, see] = useState(now)
  if (!same(seen, now)) {
    see(now)
    const place = askedSince(seen, props)
    if (place !== undefined) set(openAt(season, place))
    else if (seen.playing !== playing && playing >= 0)
      set(reach(season, window))
  }
  useEffect(() => keep(window), [keep, window])
  return { season, window, set, whole: useWhole(kept !== undefined) }
}

/** Whether the cards are all laid out, at first when she comes `back`: the
 * scroll goes to where she was before the browser knows how tall the ones it
 * skips are, and a guess for each would land elsewhere. Once drawn it
 * remembers them. */
function useWhole(back: boolean) {
  const [whole, setWhole] = useState(back)
  useEffect(() => {
    if (!whole) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setWhole(false))
    })
    return () => cancelAnimationFrame(frame)
  }, [whole])
  return whole
}

/** The selectors of a long season stay over it (`season-selectors.tsx`): what
 * a scroll reaches stops clear of them. */
const UNDER_BAR = { '--clear': '8rem' } as CSSProperties

export function SeasonList(props: ListProps) {
  const { number, episodes, ranges, playing, reading } = props
  const { season, window, set, whole } = useSeasonWindow(props)
  const { from, first, end } = window
  const limit = limitOf(season, first)
  const after = useNearEnd(
    end < limit ? () => set(grow(season, window)) : undefined,
  )
  // The lists drawn may be others now.
  useEffect(() => reading.read())
  const cards = Children.toArray(props.children)
  const drawn = (place: number) => place >= first && place < end
  const away = playing >= 0 && !drawn(playing)
  return (
    <div
      className="flex flex-col items-start gap-group"
      style={ranges.length > 0 ? UNDER_BAR : undefined}
    >
      <Earlier
        count={first - earlierFrom(season, window)}
        folds={first === 0 && from > 0}
        more={() => set(openEarlier(season, window))}
        fold={() => set(foldEarlier(season, window))}
      />
      <ManyCards
        value={{
          many: ranges.length > 0,
          whole,
          away: away ? episodes[playing]?.episode : undefined,
        }}
      >
        <div className="flex w-full flex-col gap-section">
          {ranges.length === 0 && (
            <Cards name={listName(number)}>{cards.slice(first)}</Cards>
          )}
          {ranges.map((range) => (
            <Cards
              key={range.first}
              name={listName(number, range)}
              hidden={end <= range.start || first >= range.end}
              watch={(list) => reading.watch(range.first, list)}
            >
              {cards.slice(range.start, range.end).filter((_, i) => {
                const place = range.start + i
                return drawn(place) || place === playing
              })}
            </Cards>
          ))}
        </div>
      </ManyCards>
      {end < limit ? <div ref={after} /> : props.onward(end)}
    </div>
  )
}

/** The cards of a range, or of a Temporada without them; none, no list. */
function Cards({
  name,
  hidden,
  watch,
  children,
}: {
  name: string
  hidden?: boolean
  watch?: (list: Element) => () => void
  children: readonly ReactNode[]
}) {
  if (children.length === 0) return null
  return (
    <ul
      ref={watch && ((list) => (list ? watch(list) : undefined))}
      aria-label={name}
      hidden={hidden}
      className="flex w-full flex-col gap-section"
    >
      {children}
    </ul>
  )
}

/** What shows the cards before the first, a range at a time, and folds them
 * again. */
function Earlier({
  count,
  folds,
  more,
  fold,
}: {
  count: number
  /** They are all there. */
  folds: boolean
  more: () => void
  fold: () => void
}) {
  if (count <= 0 && !folds) return null
  return (
    <Button
      type="button"
      variant="quiet"
      className="-ms-2"
      aria-expanded={folds}
      onClick={folds ? fold : more}
    >
      {folds ? hideEarlier : earlierEpisodes(count)}
    </Button>
  )
}

const listName = (number: number, range?: EpisodeRange) =>
  'Temporada ' + number + (range ? ', ' + rangeName(range).toLowerCase() : '')
