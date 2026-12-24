import { Button } from './ds/button'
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
import { ManyCards } from './episode-card'

export type Preview = {
  episode: string
  title: string
  code: string | null
  still?: string
  synopsis?: string
  runtime?: number | null
}

function useSeasonDetails(
  show: string,
  season: number | undefined,
  access: boolean | SeasonSelection,
) {
  const [read, setRead] = useState<{
    season: number
    rows: ReadonlyMap<string, Preview>
  }>()
  useEffect(() => {
    if (season === undefined || !access) return
    const household = access === true ? undefined : access
    const controller = new AbortController()
    void readSeason({ data: { show, season, household } }).then(
      (rows) => {
        if (!controller.signal.aborted)
          // The ones read before stay: her next episode keeps its title while
          // she browses another season.
          setRead((before) => ({
            season,
            rows: new Map<string, Preview>([
              ...(before?.rows ?? []),
              ...rows.map((e) => [e.episode, e] as const),
            ]),
          }))
      },
      () => {
        if (!controller.signal.aborted)
          setRead((before) => ({
            season,
            rows: before?.rows ?? new Map<string, Preview>(),
          }))
      },
    )
    return () => {
      controller.abort()
    }
  }, [show, season, access])
  return {
    rows: read?.rows,
    // A visitor's are never read.
    settled: !access || read?.season === season,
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

/** The part of a season with the ranges `ranges` that has the episode at
 * `place`, or the one she `chose`. */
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

const placeOf = (
  { episodes }: Part<{ episode: string }>,
  episode: string | undefined,
) => episodes.findIndex((e) => e.episode === episode)

export function useSeason<E extends Listed>(
  show: string,
  seasons: readonly { number: number; episodes: readonly E[] }[],
  selection: { id: string } | undefined,
  resume: string | undefined,
  interrupted: string | undefined,
  next: string | null | undefined,
  access: boolean | SeasonSelection,
) {
  const [browse, setBrowse] = useState<{
    number: number
    /** The first number of the range she chose. */
    range?: number
    selection: typeof selection
    resume?: string
  }>()
  const playing = selection?.id ?? resume
  const current =
    browse?.selection === selection && browse?.resume === resume
      ? browse
      : undefined
  const chosen = seasonFor(seasons, current?.number, {
    interrupted: playing || interrupted,
    next,
  })
  const season = chosen?.number
  const details = useSeasonDetails(show, season, access)
  const ranges = episodeRanges(chosen?.episodes ?? [])
  const place = chosen ? placeOf(chosen, playing) : -1
  const open =
    chosen &&
    partOf(
      chosen,
      ranges,
      place < 0 ? seasonStart(chosen.episodes, { interrupted, next }) : place,
      current?.range,
    )
  // Keep the playing row mounted while browsing another season or range.
  const at = seasons.find((s) => placeOf(s, playing) >= 0)
  const held =
    at && partOf(at, episodeRanges(at.episodes), placeOf(at, playing))
  const choose = (number: number, range?: number) =>
    setBrowse({ number, range, selection, resume })
  return {
    selector: open && (
      <>
        <Selector
          options={seasons.map(({ number }) => ({
            value: number,
            text: 'Temporada ' + number,
          }))}
          current={open.number}
          label={seasonLabel(open.number)}
          closing="Fechar temporadas"
          select={choose}
        />
        {open.range && (
          <Selector
            key={open.number}
            options={ranges.map((range) => ({
              value: range.first,
              text: rangeText(range),
              name: rangeName(range),
            }))}
            current={open.range.first}
            label={rangeLabel(open.range)}
            closing={closeRanges}
            select={(first) => choose(open.number, first)}
          />
        )}
      </>
    ),
    seasons: [
      ...(open ? [open] : []),
      ...(open && held && partId(held) !== partId(open) ? [held] : []),
    ],
    list: (_: number, children: ReactNode, part: Part<E>) => (
      <div
        key={partId(part)}
        hidden={open === undefined || partId(part) !== partId(open)}
      >
        <SeasonList
          part={part}
          start={seasonStart(part.episodes, { interrupted, next })}
          playing={placeOf(part, playing)}
        >
          {children}
        </SeasonList>
      </div>
    ),
    preview: (episode: Preview) =>
      details.rows?.get(episode.episode) ?? episode,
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

/** The cards of a season from `start` on, so the one to play is the first in
 * view (#2976), and the ones before it behind a button. Where it starts holds
 * while the season is open: a card must not leave from over the one playing.
 * A range starts at the one playing, or linked, however far it is, and grows
 * as she scrolls. */
function SeasonList({
  part: { number, range, episodes },
  start,
  playing,
  children,
}: {
  part: Part<Listed>
  start: number
  /** The place of the episode playing, -1 with none here. */
  playing: number
  children: ReactNode
}) {
  const id = episodes[0]?.episode ?? ''
  const [from, setFrom] = useState(range && playing >= 0 ? playing : start)
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(() => reached.get(id) ?? DRAWN)
  if (playing >= 0 && playing < from) setFrom(playing)
  const first = open ? 0 : from
  const end = range ? Math.max(first + count, playing + 1) : episodes.length
  const nearEnd = useNearEnd(
    end < episodes.length
      ? () => {
          const more = end - first + DRAWN
          reached.set(id, more)
          setCount(more)
        }
      : undefined,
  )
  return (
    <div className="flex flex-col items-start gap-group">
      {from > 0 && (
        <Button
          type="button"
          variant="quiet"
          className="-ms-2"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? hideEarlier : earlierEpisodes(from)}
        </Button>
      )}
      <ManyCards value={range !== undefined}>
        <ul
          aria-label={
            'Temporada ' +
            number +
            (range ? ', ' + rangeName(range).toLowerCase() : '')
          }
          className="flex w-full flex-col gap-section"
        >
          {Children.toArray(children).slice(first, end)}
        </ul>
      </ManyCards>
      {end < episodes.length && <div ref={nearEnd} />}
    </div>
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

function Options({ options, current, select }: SelectorProps) {
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selected.current?.focus()
  }, [])
  return (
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
          onClick={() => select(value)}
        >
          {text}
        </Button>
      ))}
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
}: SelectorProps & { label: string; closing: string }) {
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
        <div className="mt-2 flex flex-col gap-2">
          <Options
            options={options}
            current={current}
            select={(value) => {
              select(value)
              close()
            }}
          />
          <Button
            type="button"
            variant="quiet"
            className="min-h-12"
            onClick={close}
          >
            {closing}
          </Button>
        </div>
      )}
    </div>
  )
}
