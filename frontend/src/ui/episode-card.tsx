import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { synopsisLabel } from '@filmes/finder/title-page'
import { episodePlayLabel, watchedLabel } from '@filmes/finder/play-labels'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import { cx } from './ds/cx'
import { Button } from './ds/button'
import { Icon, PlayIcon } from './ds/icons'
import { PlaybackBar } from './ds/playback-bar'
import { FilmPlayer, PhoneDownload } from './film-watch'
import type { Preview } from './season-previews'

// An episode as a card led by its picture (#2976, map #2937 D23), on the
// series' page, in its sheet and in the Casa's `/perfis`: the picture as wide
// as the column, and under it the name, the facts, two lines of the synopsis.
// Play turns the picture into the player, in its place and at its size, so
// nothing around it moves; what fails is said there too (`FilmPlayer`'s
// `still`). What is said once it plays goes on lines the card already has.

/** No wider than the player goes (`fit` in `finder-player.tsx`), so the
 * picture and the video that takes its place are one size on a low window. */
/** On a desktop's page the words stand beside the picture, so more than one
 * episode fits the screen. The last row takes what the picture leaves. */
const BESIDE =
  'min-[900px]:in-[[data-paged]]:grid grid-cols-[3fr_2fr] grid-rows-[repeat(7,auto)_1fr] gap-x-6 [&>*]:col-start-2 [&>button]:justify-self-start [&>:first-child]:col-start-1 [&>:first-child]:row-start-1 [&>:first-child]:row-end-9'

const CARD =
  '[--player-room:calc(var(--spacing-tab-room)+var(--tabs-room,0px))] min-[900px]:[--player-room:calc(4rem+var(--tabs-room,0px))] in-[dialog[data-size=page]]:[--player-room:calc(6rem+var(--tabs-room,0px))] w-full max-w-[calc((100dvh-var(--player-room)-1rem)*16/9)] scroll-mt-2xl outline-none'

export type EpisodePlay = Omit<FilmPlayerProps, 'episode' | 'position'> & {
  episode: NonNullable<FilmPlayerProps['episode']>
  playing: boolean
  select: () => void
}

type EpisodeCardProps = {
  item: Preview
  /** False while its still may yet come. */
  settled?: boolean
  /** The series' own picture, under the card of an episode with no still. */
  art?: string | null
  /** The series' title, for the ⋯'s name. */
  show: string
  /** "Continuar" or "A seguir". */
  status?: string | null
  /** Its year and length. */
  facts?: string
  seen?: boolean
  /** How far she got in it, 0 to 1. */
  fraction?: number
  /** Its player, when a Casa of hers plays it. */
  play?: EpisodePlay
  /** The one action in sight. */
  mark?: ReactNode
  /** What waits behind the ⋯. */
  more?: ReactNode
}

export function EpisodeCard({
  item,
  settled = true,
  art,
  show,
  status,
  facts,
  seen = false,
  fraction,
  play,
  mark,
  more,
}: EpisodeCardProps) {
  const [outcome, setOutcome] = useState<HTMLElement | null>(null)
  const [extras, setExtras] = useState<HTMLElement | null>(null)
  const still = (start?: () => void) => (
    <Picture
      item={item}
      settled={settled}
      art={art}
      fraction={fraction}
      play={start}
    />
  )
  return (
    <li id={item.episode} tabIndex={-1} className={cx(CARD, BESIDE)}>
      {play?.playing ? (
        <Playing {...play} still={still} extras={extras} outcome={outcome} />
      ) : (
        still(play?.select)
      )}
      <CardText
        name={[item.code, item.title].filter(Boolean).join(' · ')}
        status={status}
        facts={facts}
        seen={seen}
        outcome={setOutcome}
        more={
          Boolean(more || play) && {
            label: `Mais sobre ${item.code ?? 'este episódio'} de ${show}`,
            panel: (
              <>
                {more}
                {play && !play.playing && <Download {...play} />}
                <div ref={setExtras} className="contents" />
              </>
            ),
          }
        }
      />
      <Synopsis item={item} />
      {mark}
    </li>
  )
}

function Playing({
  playing: _playing,
  select: _select,
  ...player
}: EpisodePlay &
  Pick<Parameters<typeof FilmPlayer>[0], 'still' | 'extras' | 'outcome'>) {
  return <FilmPlayer key={player.episode.episodeId} {...player} position={0} />
}

function Download({
  playing: _playing,
  select: _select,
  ...player
}: EpisodePlay) {
  return <PhoneDownload {...player} position={0} menu />
}

/** The name with the ⋯ beside it, and the line of facts under it. */
function CardText({
  name,
  status,
  facts,
  seen,
  outcome,
  more,
}: {
  name: string
  status?: string | null
  facts?: string
  seen: boolean
  outcome: (line: HTMLElement | null) => void
  more?: { label: string; panel: ReactNode } | false
}) {
  const [open, setOpen] = useState(false)
  const panel = useId()
  return (
    <>
      <div className="flex items-start gap-2 pt-group">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-title-s wrap-anywhere">{name}</h3>
          <p className="flex flex-wrap items-baseline gap-x-2 text-body-m text-fg-2">
            {status && (
              <span className="text-control-m text-brand-ink">{status}</span>
            )}
            {facts && <span>{facts}</span>}
            {seen && <span>{watchedLabel}</span>}
            <span ref={outcome} className="empty:hidden" />
          </p>
        </div>
        {more && (
          <button
            type="button"
            aria-label={more.label}
            aria-expanded={open}
            aria-controls={panel}
            className="-mt-2.5 -me-2.5 inline-flex size-control shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-2 transition-colors duration-(--duration-state) hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink"
            onClick={() => setOpen(!open)}
          >
            <Icon name="more" size={22} />
          </button>
        )}
      </div>
      {/* Hidden, not gone: her own file plays from in here. */}
      {more && (
        <div
          id={panel}
          hidden={!open}
          className="mt-2 flex flex-col items-start gap-1 rounded-md border border-line bg-raised p-1"
        >
          {more.panel}
        </div>
      )}
    </>
  )
}

/** The still, or a card composed for an episode without one; over it the play
 * button, when it plays here, and how far she got. */
function Picture({
  item,
  settled,
  art,
  fraction,
  play,
}: {
  item: Preview
  settled: boolean
  art?: string | null
  fraction?: number
  play?: () => void
}) {
  const [failed, fail] = useState<string>()
  const [loaded, setLoaded] = useState<string>()
  const still = item.still === failed ? undefined : item.still
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
      {settled && !still && <Composed item={item} art={art} />}
      {still && (
        <img
          key={still}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          style={{ opacity: loaded === still ? 1 : 0 }}
          src={still}
          onLoad={() => setLoaded(still)}
          onError={() => fail(still)}
        />
      )}
      {play && (
        <button
          type="button"
          aria-label={episodePlayLabel({
            code: item.code ?? '',
            title: item.title,
          })}
          className="group absolute inset-0 flex cursor-pointer items-center justify-center rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fg"
          onClick={play}
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-canvas text-fg transition-colors duration-(--duration-state) group-hover:bg-raised">
            <PlayIcon />
          </span>
        </button>
      )}
      <PlaybackBar fraction={fraction} />
    </div>
  )
}

/** The episode's place in the show, large, over the show's own picture held
 * down to a tone. */
function Composed({ item, art }: { item: Preview; art?: string | null }) {
  const [season, number] = item.code?.match(/\d+/gu) ?? []
  const [failed, fail] = useState<string>()
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 flex flex-col justify-between p-gutter"
    >
      {art && art !== failed && (
        <img
          alt=""
          loading="lazy"
          src={art}
          onError={() => fail(art)}
          className="absolute inset-0 size-full object-cover opacity-25"
        />
      )}
      {number && (
        <>
          <span className="relative text-title-s text-fg-2">
            Temporada {season}
          </span>
          <span className="relative text-display font-stretch-condensed text-fg">
            Episódio {number}
          </span>
        </>
      )}
    </div>
  )
}

/** Two lines of it, and the rest on a tap. */
function Synopsis({ item }: { item: Preview }) {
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
  if (!item.synopsis) return null
  return (
    <>
      <p
        ref={text}
        className={
          'pt-1 text-body-m text-fg-2 ' + (expanded ? '' : 'line-clamp-2')
        }
      >
        {item.synopsis}
      </p>
      {overflow && (
        <Button
          type="button"
          variant="quiet"
          className="-ms-2"
          aria-expanded={expanded}
          aria-label={
            (expanded ? 'Recolher' : 'Ler') +
            ' sinopse de ' +
            (item.code ?? item.title)
          }
          onClick={() => expand(!expanded)}
        >
          {synopsisLabel(expanded)}
        </Button>
      )}
    </>
  )
}
