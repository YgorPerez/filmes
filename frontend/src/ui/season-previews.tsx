import type { EpisodeDetails } from '@filmes/finder/episode-marks'
import type { EpisodeCalendar } from '@filmes/finder/dates'
import { upcomingStart } from '@filmes/finder/play-labels'
import {
  queryOptions,
  useQueries,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  episodeRanges,
  type EpisodeRange,
  rangeAt,
  rangeName,
} from '@filmes/finder/episode-ranges'
import { readFailed } from '@filmes/finder/failure-report'
import { seasonFor, seasonStart } from '@filmes/finder/title-page'
import { readSeason, type SeasonSelection } from '#/content/season-previews'
import { Button } from './ds/button'
import { useKeptEntry } from './kept-choice'
import { usePageClient } from './page-client'
import { type Jump, SeasonList } from './season-list'
import { createReading } from './season-reading'
import { SeasonSelectors } from './season-selectors'

export type Preview = EpisodeCalendar &
  EpisodeDetails & {
    upcomingHeading?: boolean
    episodeKind?: 'canon' | 'mixed' | 'filler'
    skipFiller?: boolean
    hidden?: boolean
    reveal?: () => Promise<Preview | undefined>
    episode: string
    title: string
    code: string | null
    still?: string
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
  seasons: readonly Season<unknown>[],
  chose: Season<unknown> | undefined,
  access: boolean | SeasonSelection,
) {
  const client = usePageClient()
  const at = seasons.findIndex((s) => s === chose)
  const queries = access
    ? seasons.map(({ number }) => seasonQuery(show, number, access))
    : []
  const { rows, waiting } = useQueries(
    {
      queries: queries.map((query, i) => ({
        ...query,
        enabled: i === at && hasEpisodes(chose),
      })),
      combine: together,
    },
    client,
  )
  const next =
    at < 0 || !hasEpisodes(seasons[at + 1]) ? undefined : queries[at + 1]
  return {
    rows,
    settled: !waiting[at],
    readAhead: () => next && void client.prefetchQuery(next),
  }
}

type Listed = Preview & { number: number | null }

type Season<E> = { number: number; episodes: readonly E[] }

/** One that opens soon may have none yet (#4085): there is nothing to ask. */
const hasEpisodes = (season: Season<unknown> | undefined) =>
  season !== undefined && season.episodes.length > 0

const placeOf = (
  episodes: readonly { episode: string }[],
  episode: string | undefined,
) => episodes.findIndex((e) => e.episode === episode)

/** What she chose to look at. */
type Chosen = {
  number: number
  /** Another object each time, so asking for the same place goes there
   * again. */
  jump?: Jump
}

/** What she had asked for when she chose. */
type Asked = Pick<ShowPlace, 'selection' | 'resume' | 'recalls'>

const same = (a: Asked, b: Asked) =>
  a.selection === b.selection &&
  a.resume === b.resume &&
  a.recalls === b.recalls

/** The season she chose to look at, until another episode is played or
 * linked, or she asks for hers. Back finds it open. */
function useBrowse(show: string, place: ShowPlace) {
  const [kept, keep] = useKeptEntry<Chosen>(`temporada ${show}`)
  const [first] = useState({
    returned: place.returns,
    browse: place.returns && kept ? { chosen: kept, asked: place } : undefined,
  })
  const [browse, setBrowse] = useState(first.browse)
  const current =
    browse && same(browse.asked, place) ? browse.chosen : undefined
  useEffect(() => keep(current), [keep, current])
  const change = (number: number, jump: Jump | undefined) =>
    setBrowse({ chosen: { number, jump }, asked: place })
  return {
    current,
    change,
    /** The page as she left it, until she goes anywhere in it. */
    asLeft:
      first.returned &&
      current === first.browse?.chosen &&
      !place.selection &&
      place.recalls === 0,
  }
}

/** Where she is in the show. */
type ShowPlace = {
  /** The episode she opened the player of. */
  selection?: { id: string }
  /** The one the address links to. */
  resume?: string
  /** The season she was sent to (#4085), until she plays an episode or asks
   * for hers. */
  season?: number
  interrupted?: string
  /** The code of her next one. */
  next?: string | null
  /** How many times she asked to be taken to it (Escolher episódio). */
  recalls: number
  /** Back may have brought her here: a page, or a sheet it opened again. */
  returns: boolean
}

/** The episode she is at, of the ones of the season open. */
const hersIn = (
  season: Season<Listed> | undefined,
  { stopped, next }: { stopped?: string; next?: string | null },
) =>
  season?.episodes.find((e) => e.episode === stopped) ??
  season?.episodes.find((e) => e.code === next)

/** Takes her to the top of the seasons, when she chose from further down. */
function showTop(within: Element | null | undefined) {
  const section = within?.closest('[data-seasons]')
  if (section && section.getBoundingClientRect().top < 0)
    section.scrollIntoView()
}

export function useSeason<E extends Listed>({
  show,
  seasons,
  access,
  place,
}: {
  show: string
  seasons: readonly Season<E>[]
  /** Whose reads the details are; false for a visitor. */
  access: boolean | SeasonSelection
  place: ShowPlace
}) {
  const { interrupted, next } = place
  const playing = place.selection?.id ?? place.resume
  const stopped = playing || interrupted
  const { current, change, asLeft } = useBrowse(show, place)
  const [reading] = useState(createReading)
  const list = useRef<HTMLDivElement>(null)
  const sent = playing || place.recalls > 0 ? undefined : place.season
  const open = seasonFor(seasons, current?.number ?? sent, {
    interrupted: stopped,
    next,
  })
  const details = useSeasonDetails(show, seasons, open, access)
  const heading = upcomingStart(open?.episodes ?? [], details.rows)
  const ranges = open ? episodeRanges(open.episodes) : []
  const startOf = ({ episodes }: Season<E>) =>
    seasonStart(episodes, { interrupted, next })
  // What has the one playing stays mounted while she browses another season.
  const held = seasons.find((s) => placeOf(s.episodes, playing) >= 0)
  /** Opens a season, or one of its ranges, drawn before anything scrolls. */
  function choose(number: number, range?: number, atStart = false) {
    flushSync(() => change(number, { range, atStart }))
    showTop(list.current)
  }
  /** The same from under the last card, whose button goes away. */
  function goOn(number: number, range?: number) {
    choose(number, range, true)
    list.current
      ?.querySelector<HTMLElement>('li:not([hidden])')
      ?.focus({ preventScroll: true })
  }
  /** Takes her to an Episódio, whatever she was looking at. */
  function goTo(episode: string) {
    const season = seasons.find((s) => placeOf(s.episodes, episode) >= 0)
    if (!season) return
    const range = rangeAt(
      episodeRanges(season.episodes),
      placeOf(season.episodes, episode),
    )?.first
    flushSync(() => change(season.number, { range, episode }))
    const card = document.getElementById(episode)
    card?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'start' })
  }
  const onward = (end: number) => {
    const range = ranges.find((r) => end >= r.start && end < r.end)
    const after = seasons[seasons.findIndex((s) => s === open) + 1]
    if (!open || !(range || after)) return null
    return (
      <Onward
        reach={range ? undefined : details.readAhead}
        go={() =>
          range ? goOn(open.number, range.first) : goOn(after!.number)
        }
      >
        {range
          ? `Ver os ${rangeName(range).toLowerCase()}`
          : `Ir para a Temporada ${after!.number}`}
      </Onward>
    )
  }
  return {
    goTo,
    /** It has ranges, and its selectors a row of their own. */
    long: ranges.length > 0,
    selector: open && (
      <SeasonSelectors
        seasons={seasons}
        ranges={ranges}
        season={open.number}
        range={openedAt(open, ranges, {
          playing,
          start: startOf(open),
          chose: current?.jump?.range,
        })}
        reading={reading}
        choose={choose}
        reach={details.readAhead}
      />
    ),
    seasons: open ? (held && held !== open ? [open, held] : [open]) : [],
    list: (number: number, children: ReactNode, season: Season<E>) => (
      <div
        key={number}
        ref={season === open ? list : undefined}
        hidden={season !== open}
        // Escolher episódio reads it (`show-controls.tsx`).
        data-hers={
          season === open ? hersIn(open, { stopped, next })?.episode : undefined
        }
      >
        <SeasonList
          number={number}
          episodes={season.episodes}
          ranges={season === open ? ranges : episodeRanges(season.episodes)}
          jump={season === open ? current?.jump : undefined}
          recalls={place.recalls}
          selection={place.selection}
          asLeft={asLeft}
          start={startOf(season)}
          playing={placeOf(season.episodes, playing)}
          reading={reading}
          onward={onward}
        >
          {children}
        </SeasonList>
      </div>
    ),
    preview: (episode: Preview) => {
      const read = details.rows.get(episode.episode)
      // A previous read may predate a mark or a change of profile.
      const known = read && !!episode.hidden === !!read.hidden ? read : episode
      const item =
        heading === known.episode ? { ...known, upcomingHeading: true } : known
      if (!item.hidden || !access || !open) return item
      const household = access === true ? undefined : access
      return {
        ...item,
        reveal: async () => {
          const result = await readSeason({
            data: {
              show,
              season: open.number,
              household,
              reveal: item.episode,
            },
          })
          return result?.episodes.find((e) => e.episode === item.episode)
        },
      }
    },
    /** Keeps this season open when her place moves on. */
    stay: () => open && change(open.number, current?.jump),
    /** The stills and synopses of the season she reads came, or never will. */
    settled: details.settled,
  }
}

/** The range the season opens on: the one she chose, or hers. */
function openedAt(
  { episodes }: Season<Listed>,
  ranges: readonly EpisodeRange[],
  {
    playing,
    start,
    chose,
  }: { playing: string | undefined; start: number; chose?: number },
) {
  const at = placeOf(episodes, playing)
  return rangeAt(ranges, at < 0 ? start : at, chose)
}

/** What goes on from the last card of the list: the next season, or the range
 * after the ones in a row. */
function Onward({
  reach,
  go,
  children,
}: {
  /** She points at it, touches it or gives it the focus. */
  reach?: () => void
  go: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      className="min-h-12 self-center"
      onPointerEnter={reach}
      onFocus={reach}
      onClick={go}
    >
      {children}
    </Button>
  )
}
