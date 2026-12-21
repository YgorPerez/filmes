import { useEffect, useRef, useState, type ReactNode } from 'react'
import { seasonFor } from '@filmes/finder/title-page'
import { readSeason, type SeasonSelection } from '#/content/season-previews'
import { buttonClass } from './ds/button-class'

export type Preview = {
  episode: string
  title: string
  code: string | null
  still?: string
  synopsis?: string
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
  const [details, setDetails] = useState<ReadonlyMap<string, Preview>>()
  useEffect(() => {
    if (season === undefined || !access) return
    const casa = access === true ? undefined : access
    const controller = new AbortController()
    void readSeason({ data: { show, season, casa } }).then(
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

function Selector({
  seasons,
  current,
  select,
}: {
  seasons: readonly { number: number }[]
  current: number
  select: (n: number) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) selected.current?.focus()
  }, [open])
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
        aria-label={'Escolher temporada. Temporada ' + current}
        onClick={() => setOpen(!open)}
      >
        Temporada {current} ▾
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <div className="grid max-h-[40vh] grid-cols-2 sm:grid-cols-3 gap-2 overflow-auto p-1">
            {seasons.map(({ number }) => (
              <button
                key={number}
                type="button"
                ref={number === current ? selected : undefined}
                aria-pressed={number === current}
                className={buttonClass({
                  variant: number === current ? 'primary' : 'secondary',
                  className: 'min-h-12',
                })}
                onClick={() => {
                  select(number)
                  close()
                }}
              >
                Temporada {number}
              </button>
            ))}
          </div>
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

export function EpisodePreview({
  item,
  image,
  status,
  children,
}: {
  item: Preview
  image?: string | null
  status?: string | null
  children?: ReactNode
}) {
  const [failed, fail] = useState<string[]>([])
  const [loaded, setLoaded] = useState<string>()
  const src = [item.still, image].find((url) => url && !failed.includes(url))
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
    <div className="@container w-full min-w-0">
      <div className="flex flex-col gap-3 @[360px]:flex-row">
        <div
          aria-hidden="true"
          className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden self-start rounded-sm bg-sunken text-title-s text-fg-2 @[360px]:w-[108px]"
        >
          {item.code ?? '▶'}
          {src && (
            <img
              key={src}
              alt=""
              loading="lazy"
              className="absolute inset-0 size-full object-cover"
              style={{ opacity: loaded === src ? 1 : 0 }}
              src={src}
              onLoad={() => setLoaded(src)}
              onError={() => fail((urls) => [...urls, src])}
            />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 wrap-anywhere">
          <h3 className="text-title-s">
            {item.code && item.code + ' · '}
            {item.title}
          </h3>
          {status && (
            <span className="text-title-s text-brand-ink">{status}</span>
          )}
          {children}
          {item.synopsis && (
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
                  {expanded ? 'Recolher' : 'Ler sinopse'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
