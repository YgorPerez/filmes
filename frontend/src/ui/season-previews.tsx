import { Button } from './ds/button'
import { Children, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  earlierEpisodes,
  hideEarlier,
  seasonFor,
  seasonLabel,
  seasonStart,
} from '@filmes/finder/title-page'
import { readSeason, type SeasonSelection } from '#/content/season-previews'
import { Icon } from './ds/icons'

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

export function useSeason<
  T extends { number: number; episodes: readonly Preview[] },
>(
  show: string,
  seasons: readonly T[],
  selection: { id: string } | undefined,
  resume: string | undefined,
  interrupted: string | undefined,
  next: string | null | undefined,
  access: boolean | SeasonSelection,
) {
  const [browse, setBrowse] = useState<{
    number: number
    selection: typeof selection
    resume?: string
  }>()
  const playing = selection?.id ?? resume
  const current =
    browse?.selection === selection && browse?.resume === resume
      ? browse?.number
      : undefined
  const chosen = seasonFor(seasons, current, {
    interrupted: playing || interrupted,
    next,
  })
  const season = chosen?.number
  const details = useSeasonDetails(show, season, access)
  return {
    selector: season !== undefined && (
      <Selector
        seasons={seasons}
        current={season}
        select={(number) => setBrowse({ number, selection, resume })}
      />
    ),
    // Keep the playing row mounted while browsing another season.
    seasons: seasons.filter(
      (s) => s === chosen || s.episodes.some((e) => e.episode === playing),
    ),
    list: (number: number, children: ReactNode) => {
      const episodes = seasons.find((s) => s.number === number)?.episodes ?? []
      return (
        <div key={number} hidden={number !== season}>
          <SeasonList
            number={number}
            start={seasonStart(episodes, { interrupted, next })}
            playing={episodes.findIndex((e) => e.episode === playing)}
          >
            {children}
          </SeasonList>
        </div>
      )
    },
    preview: (episode: Preview) =>
      details.rows?.get(episode.episode) ?? episode,
    /** Keeps this season open when her place moves to the next one. */
    stay: () => season && setBrowse({ number: season, selection, resume }),
    /** The stills and synopses of the season she reads came, or never will. */
    settled: details.settled,
  }
}

/** The cards of a season from `start` on, so the one to play is the first in
 * view (#2976), and the ones before it behind a button. Where it starts holds
 * while the season is open: a card must not leave from over the one playing. */
function SeasonList({
  number,
  start,
  playing,
  children,
}: {
  number: number
  start: number
  /** The place of the episode playing, -1 with none here. */
  playing: number
  children: ReactNode
}) {
  const [from, setFrom] = useState(start)
  const [open, setOpen] = useState(false)
  if (playing >= 0 && playing < from) setFrom(playing)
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
      <ul
        aria-label={'Temporada ' + number}
        className="flex w-full flex-col gap-section"
      >
        {Children.toArray(children).slice(open ? 0 : from)}
      </ul>
    </div>
  )
}

type SelectorProps = {
  seasons: readonly { number: number }[]
  current: number
  select: (n: number) => void
}

function SeasonOptions({ seasons, current, select }: SelectorProps) {
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selected.current?.focus()
  }, [])
  return (
    <div className="grid max-h-[40vh] grid-cols-2 sm:grid-cols-3 gap-2 overflow-auto p-1">
      {seasons.map(({ number }) => (
        <Button
          key={number}
          type="button"
          ref={number === current ? selected : undefined}
          aria-pressed={number === current}
          variant="choice"
          className="min-h-12"
          onClick={() => select(number)}
        >
          Temporada {number}
        </Button>
      ))}
    </div>
  )
}

function Selector({ seasons, current, select }: SelectorProps) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  function close() {
    setOpen(false)
    opener.current?.focus()
  }
  return (
    <div
      // Open, the seasons take the row.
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
        aria-label={seasonLabel(current)}
        onClick={() => setOpen(!open)}
      >
        Temporada {current}
        <Icon
          name="chevronDown"
          size={20}
          className={open ? 'rotate-180' : undefined}
        />
      </Button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <SeasonOptions
            seasons={seasons}
            current={current}
            select={(number) => {
              select(number)
              close()
            }}
          />
          <Button
            type="button"
            variant="quiet"
            className="min-h-12"
            onClick={close}
          >
            Fechar temporadas
          </Button>
        </div>
      )}
    </div>
  )
}
