import { Button } from './ds/button'
import {
  queryOptions,
  useQueries,
  type UseQueryResult,
} from '@tanstack/react-query'
import { Children, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  closeRanges,
  episodeRanges,
  type EpisodeRange,
  rangeAt,
  rangeLabel,
  rangeName,
  rangeText,
} from '@filmes/finder/episode-ranges'
import { readFailed } from '@filmes/finder/failure-report'
import {
  earlierEpisodes,
  hideEarlier,
  seasonFor,
  seasonLabel,
  seasonStart,
} from '@filmes/finder/title-page'
import { readSeason, type SeasonSelection } from '#/content/season-previews'
import { Icon } from './ds/icons'
import { useNearEnd } from './ds/near-end'
import { ManyCards } from './many-cards'
import { usePageClient } from './my-taste-queries'

export type Preview = {
  episode: string
  title: string
  code: string | null
  still?: string
  synopsis?: string
  runtime?: number | null
}

const HOUR_MS = 3_600_000

/** What TMDB says of a Temporada's episodes; without it, the page shows only
 * the Catálogo's titles. It stays for her return as long as
 * the server would say the same, which nothing she posts changes; with a part
 * that did not come, only until she opens the Temporada again. */
const seasonQuery = (
  show: string,
  season: number,
  access: true | SeasonSelection,
) =>
  queryOptions({
    queryKey: ['temporada', show, season, access],
    queryFn: async () => {
      const household = access === true ? undefined : access
      const read = await readSeason({
        data: { show, season, household },
      }).catch(readFailed)
      // The server has the reason in its log.
      if (!read) throw new Error('season not read')
      return read
    },
    staleTime: ({ state }) => (state.data?.sourceFailed ? 0 : 'static'),
    gcTime: HOUR_MS,
  })

/** All she read of the show: her next episode keeps its title while she browses
 * another season. */
const together = (
  reads: UseQueryResult<{ episodes: readonly Preview[] }>[],
) => ({
  rows: new Map(
    reads.flatMap(({ data }) =>
      (data?.episodes ?? []).map((e) => [e.episode, e] as const),
    ),
  ),
  waiting: reads.map(({ isPending }) => isPending),
})

/** Reads the season she `chose`, and the one after it as she reaches for the
 * selector. A visitor's are never read. */
function useSeasonDetails(
  show: string,
  seasons: readonly { number: number }[],
  chose: { number: number } | undefined,
  access: boolean | SeasonSelection,
) {
  const client = usePageClient()
  const at = seasons.findIndex((s) => s === chose)
  const queries = access
    ? seasons.map(({ number }) => seasonQuery(show, number, access))
    : []
  const { rows, waiting } = useQueries(
    {
      queries: queries.map((query, i) => ({ ...query, enabled: i === at })),
      combine: together,
    },
    client,
  )
  const next = at < 0 ? undefined : queries[at + 1]
  return {
    rows,
    settled: !waiting[at],
    readAhead: () => next && void client.prefetchQuery(next),
  }
}

type Listed = Preview & { number: number | null }

/** What the page draws of a season: all of it, or one of its Faixas de
 * episódios (#3474). */
type Part<E> = {
  number: number
  episodes: readonly E[]
  range?: EpisodeRange
}

const partId = ({ number, range }: Part<unknown>) =>
  `${number}:${range?.first ?? ''}`

const placeOf = (
  { episodes }: Part<{ episode: string }>,
  episode: string | undefined,
) => episodes.findIndex((e) => e.episode === episode)

/** The part of a season that has the episode at `place`, or the one she
 * `chose`. */
function partOf<E>(
  { number, episodes }: Part<E>,
  ranges: readonly EpisodeRange[],
  place: number,
  chose?: number,
): Part<E> {
  const range = rangeAt(ranges, place, chose)
  return {
    number,
    episodes: range ? episodes.slice(range.start, range.end) : episodes,
    range,
  }
}

/** What is open of the season `chosen`: the range she `chose`, or the one of
 * the episode she is on. With it, in `parts`, what has the one playing: its
 * row stays mounted while she browses another season or range. */
function openParts<E extends Listed>(
  seasons: readonly Part<E>[],
  chosen: Part<E> | undefined,
  viewer: { playing?: string; interrupted?: string; next?: string | null },
  chose?: number,
) {
  if (!chosen) return { ranges: [], parts: [] }
  const ranges = episodeRanges(chosen.episodes)
  const place = placeOf(chosen, viewer.playing)
  const open = partOf(
    chosen,
    ranges,
    place < 0 ? seasonStart(chosen.episodes, viewer) : place,
    chose,
  )
  const at = seasons.find((s) => placeOf(s, viewer.playing) >= 0)
  const held =
    at && partOf(at, episodeRanges(at.episodes), placeOf(at, viewer.playing))
  return {
    ranges,
    open,
    parts: held && partId(held) !== partId(open) ? [open, held] : [open],
  }
}

/** The season she chose to look at, and the range of it by its first number,
 * until another episode is played or linked, or she asks for hers. */
function useBrowse({ selection, resume, recalls }: ShowPlace) {
  const [browse, setBrowse] = useState<
    { number: number; range?: number } & Pick<
      ShowPlace,
      'selection' | 'resume' | 'recalls'
    >
  >()
  const current =
    browse?.selection === selection &&
    browse?.resume === resume &&
    browse?.recalls === recalls
      ? browse
      : undefined
  const choose = (number: number, range?: number) =>
    setBrowse({ number, range, selection, resume, recalls })
  return [current, choose] as const
}

/** Where she is in the show. */
type ShowPlace = {
  /** The episode she opened the player of. */
  selection?: { id: string }
  /** The one the address links to. */
  resume?: string
  interrupted?: string
  /** The code of her next one. */
  next?: string | null
  /** How many times she asked to be taken to it (Escolher episódio). */
  recalls: number
}

/** The episode she is at, of the ones of the part open. */
const hersIn = (
  part: Part<Listed> | undefined,
  { stopped, next }: { stopped?: string; next?: string | null },
) =>
  part?.episodes.find((e) => e.episode === stopped) ??
  part?.episodes.find((e) => e.code === next)

export function useSeason<E extends Listed>({
  show,
  seasons,
  access,
  place,
}: {
  show: string
  seasons: readonly { number: number; episodes: readonly E[] }[]
  /** Whose reads the details are; false for a visitor. */
  access: boolean | SeasonSelection
  place: ShowPlace
}) {
  const { interrupted, next } = place
  const playing = place.selection?.id ?? place.resume
  const stopped = playing || interrupted
  const [current, choose] = useBrowse(place)
  const chosen = seasonFor(seasons, current?.number, {
    interrupted: stopped,
    next,
  })
  const details = useSeasonDetails(show, seasons, chosen, access)
  const { ranges, open, parts } = openParts(
    seasons,
    chosen,
    { playing, interrupted, next },
    current?.range,
  )
  return {
    selector: open && (
      <Selectors
        seasons={seasons}
        ranges={ranges}
        open={open}
        choose={choose}
        readAhead={details.readAhead}
      />
    ),
    seasons: parts,
    list: (_: number, children: ReactNode, part: Part<E>) => (
      <div
        key={partId(part)}
        // A class, which the player at the top of a phone overrides: it stays,
        // whatever range she reads (finder-player.css, #3654). `[hidden]` is
        // `!important`.
        className={part === open ? undefined : 'hidden'}
        data-closed-range={part !== open || undefined}
        // Escolher episódio reads it (`show-controls.tsx`).
        data-hers={
          part === open ? hersIn(open, { stopped, next })?.episode : undefined
        }
      >
        <SeasonList
          part={part}
          recalls={place.recalls}
          start={seasonStart(part.episodes, { interrupted, next })}
          playing={placeOf(part, playing)}
        >
          {children}
        </SeasonList>
      </div>
    ),
    preview: (episode: Preview) => details.rows.get(episode.episode) ?? episode,
    /** Keeps this season, and its range, open when her place moves on. */
    stay: () => open && choose(open.number, open.range?.first),
    /** The stills and synopses of the season she reads came, or never will. */
    settled: details.settled,
  }
}

/** How many cards of a long season are drawn at first, and each time she nears
 * their end. */
const DRAWN = 20

/** How many she had reached in a range, by its first episode, so that Back
 * finds the page as long as she left it. */
const reached = new Map<string, number>()

/** Where the cards of a range drawn from `first` on end, always past the one
 * playing, and what comes after them while there are more. */
function useGrowing(
  episodes: readonly { episode: string }[],
  first: number,
  playing: number,
) {
  const id = episodes[0]?.episode ?? ''
  const [count, setCount] = useState(() => reached.get(id) ?? DRAWN)
  const end = Math.max(first + count, playing + 1)
  const more = end < episodes.length
  const after = useNearEnd(
    more
      ? () => {
          reached.set(id, end - first + DRAWN)
          setCount(end - first + DRAWN)
        }
      : undefined,
  )
  return { end, after: more && <div ref={after} /> }
}

/** The cards of a season from `start` on, so the one to play is the first in
 * view (#2976), and the ones before it behind a button. Where it starts holds
 * while the season is open, until she asks for hers: a card must not leave from
 * over the one playing. */
function SeasonList({
  part,
  recalls,
  start,
  playing,
  children,
}: {
  part: Part<Listed>
  recalls: number
  start: number
  /** The place of the episode playing, -1 with none here. */
  playing: number
  children: ReactNode
}) {
  const { number, range, episodes } = part
  // A range starts at the one playing, or linked, however far it is.
  const hers = range && playing >= 0 ? playing : start
  const [from, setFrom] = useState(hers)
  const [open, setOpen] = useState(false)
  const [recalled, setRecalled] = useState(recalls)
  if (recalled !== recalls) {
    setRecalled(recalls)
    setFrom(hers)
    setOpen(false)
  }
  if (playing >= 0 && playing < from) setFrom(playing)
  const first = open ? 0 : from
  const { end, after } = useGrowing(episodes, first, playing)
  return (
    <div className="flex flex-col items-start gap-group">
      <Earlier count={from} open={open} toggle={() => setOpen(!open)} />
      <ManyCards value={range !== undefined}>
        <ul
          aria-label={listName(number, range)}
          className="flex w-full flex-col gap-section"
        >
          {Children.toArray(children).slice(first, range && end)}
        </ul>
      </ManyCards>
      {range && after}
    </div>
  )
}

/** What shows the cards before the first, and folds them again. */
function Earlier({
  count,
  open,
  toggle,
}: {
  count: number
  open: boolean
  toggle: () => void
}) {
  if (count === 0) return null
  return (
    <Button
      type="button"
      variant="quiet"
      className="-ms-2"
      aria-expanded={open}
      onClick={toggle}
    >
      {open ? hideEarlier : earlierEpisodes(count)}
    </Button>
  )
}

const listName = (number: number, range?: EpisodeRange) =>
  'Temporada ' + number + (range ? ', ' + rangeName(range).toLowerCase() : '')

/** The season's button, and beside it the one of its ranges, when it has
 * them. */
function Selectors({
  seasons,
  ranges,
  open: { number, range },
  choose,
  readAhead,
}: {
  seasons: readonly { number: number }[]
  ranges: readonly EpisodeRange[]
  open: Part<unknown>
  choose: (number: number, range?: number) => void
  readAhead: () => void
}) {
  return (
    <>
      <Selector
        options={seasons.map((s) => ({
          value: s.number,
          text: 'Temporada ' + s.number,
        }))}
        current={number}
        label={seasonLabel(number)}
        closing="Fechar temporadas"
        select={choose}
        reach={readAhead}
      />
      {range && (
        <Selector
          key={number}
          options={ranges.map((r) => ({
            value: r.first,
            text: rangeText(r),
            name: rangeName(r),
          }))}
          current={range.first}
          label={rangeLabel(range)}
          closing={closeRanges}
          select={(first) => choose(number, first)}
        />
      )}
    </>
  )
}

type SelectorProps = {
  options: readonly {
    value: number
    text: string
    /** For a screen reader, when the text alone does not say it. */
    name?: string
  }[]
  current: number
  select: (value: number) => void
}

/** The choices, and what folds them. */
function Options({
  options,
  current,
  select,
  closing,
  close,
}: SelectorProps & { closing: string; close: () => void }) {
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selected.current?.focus()
  }, [])
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="grid max-h-[40vh] grid-cols-2 sm:grid-cols-3 gap-2 overflow-auto p-1">
        {options.map(({ value, text, name }) => (
          <Button
            key={value}
            type="button"
            ref={value === current ? selected : undefined}
            aria-label={name}
            aria-pressed={value === current}
            variant="choice"
            className="min-h-12"
            onClick={() => {
              select(value)
              close()
            }}
          >
            {text}
          </Button>
        ))}
      </div>
      <Button
        type="button"
        variant="quiet"
        className="min-h-12"
        onClick={close}
      >
        {closing}
      </Button>
    </div>
  )
}

/** The season's button, or its ranges': it shows the one open, and the others
 * under it. */
function Selector({
  options,
  current,
  select,
  label,
  closing,
  reach,
}: SelectorProps & {
  label: string
  closing: string
  /** She points at it, touches it or gives it the focus. */
  reach?: () => void
}) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  function close() {
    setOpen(false)
    opener.current?.focus()
  }
  return (
    <div
      // Open, the choices take the row.
      className={open ? 'w-full' : undefined}
      onPointerEnter={reach}
      onFocus={reach}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          close()
        }
      }}
    >
      <Button
        type="button"
        ref={opener}
        variant="secondary"
        className="min-h-12"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
      >
        {options.find(({ value }) => value === current)?.text}
        <Icon
          name="chevronDown"
          size={20}
          className={open ? 'rotate-180' : undefined}
        />
      </Button>
      {open && (
        <Options
          options={options}
          current={current}
          select={select}
          closing={closing}
          close={close}
        />
      )}
    </div>
  )
}
