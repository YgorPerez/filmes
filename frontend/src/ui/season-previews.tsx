import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  seasonFor,
  seasonLabel,
  synopsisLabel,
} from '@filmes/finder/title-page'
import { readSeason, type SeasonSelection } from '#/content/season-previews'
import { buttonClass, CHOSEN_PRESSED } from './ds/button-class'
import { Icon, PlayIcon } from './ds/icons'

export type Preview = {
  episode: string
  title: string
  code: string | null
  still?: string
  synopsis?: string
}

function useSeasonDetails(
  show: string,
  season: number | undefined,
  access: boolean | SeasonSelection,
) {
  const [details, setDetails] = useState<ReadonlyMap<string, Preview>>()
  useEffect(() => {
    if (season === undefined || !access) return
    const household = access === true ? undefined : access
    const controller = new AbortController()
    void readSeason({ data: { show, season, household } }).then(
      (rows) => {
        if (!controller.signal.aborted)
          setDetails(new Map(rows.map((e) => [e.episode, e])))
      },
      () => {
        if (!controller.signal.aborted) setDetails(undefined)
      },
    )
    return () => {
      controller.abort()
    }
  }, [show, season, access])
  return details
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
    list: (number: number, children: ReactNode) => (
      <div key={number} hidden={number !== season}>
        <ul aria-label={'Temporada ' + number}>{children}</ul>
      </div>
    ),
    preview: (episode: Preview) => details?.get(episode.episode) ?? episode,
  }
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
        <button
          key={number}
          type="button"
          ref={number === current ? selected : undefined}
          aria-pressed={number === current}
          className={buttonClass({
            variant: 'secondary',
            className: 'min-h-12 ' + CHOSEN_PRESSED,
          })}
          onClick={() => select(number)}
        >
          Temporada {number}
        </button>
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
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          close()
        }
      }}
    >
      <button
        type="button"
        ref={opener}
        className={buttonClass({ variant: 'secondary', className: 'min-h-12' })}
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
      </button>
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
          <button
            type="button"
            className={buttonClass({ variant: 'quiet', className: 'min-h-12' })}
            onClick={close}
          >
            Fechar temporadas
          </button>
        </div>
      )}
    </div>
  )
}

/** An episode's still beside its title; without one, the tone alone. The
 * title says the code, once. */
export function EpisodePreview({
  item,
  image,
  status,
  playable = true,
  children,
}: {
  item: Preview
  image?: string | null
  status?: string | null
  /** It plays here, so the still says so. */
  playable?: boolean
  children?: ReactNode
}) {
  return (
    <div className="@container w-full min-w-0">
      <div className="flex flex-col gap-3 @min-[320px]:flex-row">
        <Still urls={[item.still, image]} playable={playable} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 wrap-anywhere">
          <h3 className="text-title-s">
            {item.code && item.code + ' · '}
            {item.title}
          </h3>
          {status && (
            <span className="text-title-s text-brand-ink">{status}</span>
          )}
          {children}
          <EpisodeSynopsis item={item} />
        </div>
      </div>
    </div>
  )
}

/** The first of `urls` that loads. */
function Still({
  urls,
  playable,
}: {
  urls: readonly (string | null | undefined)[]
  playable: boolean
}) {
  const [failed, fail] = useState<ReadonlySet<string>>(new Set())
  const [loaded, setLoaded] = useState<string>()
  const src = urls.find((url) => url && !failed.has(url))
  return (
    <div
      aria-hidden="true"
      className="relative flex aspect-video w-full shrink-0 items-center justify-center self-start overflow-hidden rounded-sm bg-sunken text-fg-2 @min-[320px]:w-[108px]"
    >
      {!playable && <Icon name="film" size={24} />}
      {src && (
        <img
          key={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          style={{ opacity: loaded === src ? 1 : 0 }}
          src={src}
          onLoad={() => setLoaded(src)}
          onError={() => fail(new Set([...failed, src]))}
        />
      )}
      {playable && (
        <span className="relative flex size-8 items-center justify-center rounded-full bg-canvas text-fg">
          <PlayIcon />
        </span>
      )}
    </div>
  )
}

function EpisodeSynopsis({ item }: { item: Preview }) {
  const [expanded, expand] = useState(false)
  const [overflow, measure] = useState(false)
  const text = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const node = text.current
    if (!item.synopsis || !node || expanded) return
    const observer = new ResizeObserver(() =>
      measure(node.scrollHeight > node.clientHeight),
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [expanded, item.synopsis])
  return (
    item.synopsis && (
      <>
        <p
          ref={text}
          className={
            'text-body-m text-fg-2 ' + (expanded ? '' : 'line-clamp-2')
          }
        >
          {item.synopsis}
        </p>
        {overflow && (
          <button
            type="button"
            className={buttonClass({
              variant: 'quiet',
              className: 'min-h-12',
            })}
            aria-expanded={expanded}
            aria-label={
              (expanded ? 'Recolher' : 'Ler') +
              ' sinopse de ' +
              (item.code ?? item.title)
            }
            onClick={() => expand(!expanded)}
          >
            {synopsisLabel(expanded)}
          </button>
        )}
      </>
    )
  )
}
