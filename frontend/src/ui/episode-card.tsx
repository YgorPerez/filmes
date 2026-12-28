import { use, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  EPISODE_MENU,
  episodeDetails,
  episodeOffer,
} from '@filmes/finder/episode-marks'
import {
  episodeAirDate,
  UPCOMING_HEADING,
  UPCOMING_WARNING,
  upcomingEpisode,
  episodePlayLabel,
  watchedLabel,
} from '@filmes/finder/play-labels'
import { useEpisodeSynopsis } from '@filmes/finder/use-episode-synopsis'
import { useOwnTranslation } from '@filmes/finder/use-translation'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import { browserTranslator, type BrowserTranslator } from './browser-translator'
import { cx } from './ds/cx'
import { PlayIcon } from './ds/icons'
import { PlaybackBar } from './ds/playback-bar'
import { EpisodeMenuButton, EpisodeSheet, type MarkPlace } from './episode-menu'
import { FilmPlayer, PhoneDownload } from './film-watch'
import { ManyCards } from './many-cards'
import { SendToTv } from './send-to-tv'
import type { Preview } from './season-previews'

// An episode as a card led by its picture (#2976, map #2937 D23), on the
// series' page, in its sheet and in the Casa's `/perfis`: the picture as wide
// as the column, and under it the name, the facts, two lines of the synopsis.
// Play turns the picture into the player, in its place and at its size, so
// nothing around it moves; what fails is said there too
// (`player-failure.tsx`). What is said once it plays goes on lines the card already has,
// and everything else she may do is behind the ⋯ (`episode-menu.tsx`).

/** On a desktop's page the words stand beside the picture, so more than one
 * episode fits the screen. The last row takes what the picture leaves. */
const BESIDE =
  'min-[900px]:in-[[data-paged]]:grid grid-cols-[3fr_2fr] grid-rows-[repeat(7,auto)_1fr] gap-x-6 [&>*]:col-start-2 [&>button]:justify-self-start [&>:first-child]:[grid-area:1/1/9]'

/** No wider than the player goes (`fit` in `finder-player.tsx`), so the
 * picture and the video that takes its place are one size on a low window. */
const CARD =
  '[--player-room:calc(var(--spacing-tab-room)+var(--tabs-room,0px))] min-[900px]:[--player-room:calc(4rem+var(--tabs-room,0px))] in-[dialog[data-size=page]]:[--player-room:calc(6rem+var(--tabs-room,0px))] w-full max-w-[calc((100dvh-var(--player-room)-1rem)*16/9)] outline-none'

/** Off screen it keeps its place, and the browser does not lay it out. The room
 * around it is for the focus rings, which its box would cut. */
const SKIPPED =
  '-m-1 box-content p-1 [contain-intrinsic-height:auto_21rem] [content-visibility:auto]'

const WHOLE = { contentVisibility: 'visible' } as const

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
  /** Facts beside the original air date. */
  facts?: string
  seen?: boolean
  /** How far she got in it, 0 to 1. */
  fraction?: number
  /** Its player, when a Casa of hers plays it. */
  play?: EpisodePlay
  /** Vi até aqui, or its undo, drawn for its place. */
  mark?: (at: MarkPlace) => ReactNode
  /** What the browser translates with; none where it has none. */
  translator?: BrowserTranslator | null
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
  translator = browserTranslator(),
}: EpisodeCardProps) {
  const { many, whole, away } = use(ManyCards)
  const [outcome, setOutcome] = useState<HTMLElement | null>(null)
  const [extras, setExtras] = useState<HTMLElement | null>(null)
  const { credits, rating } = episodeDetails(item)
  const [card, onScreen] = useSeen(
    !!translator && item.synopsisLanguage === 'en',
  )
  const synopsis = useEpisodeSynopsis(item, {
    names: [show],
    translator,
    place: useOwnTranslation(),
    seen: onScreen,
  })
  const [cut, measure] = useState(false)
  const offer = episodeOffer({ more: !!play, mark: !!mark, cut })
  const [player, holdPlayer] = useHeldPlayer(!!play?.playing)
  const sheet = useSheet(holdPlayer)
  const name = [item.code, item.title].filter(Boolean).join(' · ')
  const place = (compact: boolean): MarkPlace => ({
    compact,
    asking: !compact && sheet.asking,
    ask: (asking) => {
      // The question of an action that stands alone is all the sheet is for.
      if (asking || offer !== 'mark') sheet.ask(asking)
      else sheet.close()
    },
  })
  return (
    <li
      ref={card}
      id={item.episode}
      hidden={away === item.episode}
      tabIndex={-1}
      // A player's menus go over the card's edge, and a skipped card cuts them.
      className={cx(CARD, many && !player && SKIPPED)}
      style={whole ? WHOLE : undefined}
    >
      {item.upcomingHeading && (
        <h3 className="mb-group border-t border-line pt-group text-title-s">
          {UPCOMING_HEADING}
        </h3>
      )}
      <div className={BESIDE}>
        <Scene
          {...{ item, settled, art, fraction, play, extras, outcome }}
          held={player}
          onSupplied={() => {
            play?.select()
            sheet.close()
          }}
        />
        <CardText
          name={name}
          status={status}
          facts={[episodeAirDate(item), facts, rating]
            .filter(Boolean)
            .join(' · ')}
          seen={seen}
          outcome={setOutcome}
        >
          {offer === 'menu' && (
            <EpisodeMenuButton
              label={`${EPISODE_MENU.more(item.code)} de ${show}`}
              open={sheet.open}
              show={sheet.show}
            />
          )}
          {offer === 'mark' && mark?.(place(true))}
        </CardText>
        {upcomingEpisode(item) && (
          <p className="text-body-m text-brand-ink">{UPCOMING_WARNING}</p>
        )}
        <Synopsis
          synopsis={synopsis}
          credits={credits}
          name={item.code ?? item.title}
          measure={measure}
          cut={cut}
        />
        <EpisodeSheet
          name={name}
          synopsis={synopsis.text && <SynopsisText {...synopsis} />}
          open={sheet.open}
          close={sheet.close}
        >
          {mark?.(place(false))}
          {play && <SendToTv title={play} leave={sheet.close} inSheet />}
          {play && <Download {...play} />}
          <div ref={setExtras} className="contents" />
        </EpisodeSheet>
      </div>
    </li>
  )
}

/** Whether the card is on the screen, asked only while `asks` (#4419): a
 * season draws many that she never reaches. */
function useSeen(asks: boolean) {
  const card = useRef<HTMLLIElement>(null)
  const [seen, see] = useState(false)
  useEffect(() => {
    const node = card.current
    if (!asks || !node) return
    const observer = new IntersectionObserver((entries) =>
      see(entries.at(-1)!.isIntersecting),
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [asks])
  return [card, seen] as const
}

/** Whether the card has its player: while it plays, and, before that, from
 * the first time its sheet opens, since her own file goes through it. When
 * another episode takes over, the player goes, whatever it was playing. */
function useHeldPlayer(playing: boolean) {
  const [held, hold] = useState(false)
  const [was, setWas] = useState(playing)
  if (was !== playing) {
    setWas(playing)
    if (!playing) hold(false)
  }
  return [playing || held, () => hold(true)] as const
}

/** The sheet, and whether it asks before a batch is marked. */
function useSheet(opening: () => void) {
  const [state, set] = useState({ open: false, asking: false })
  const show = (asking: boolean) => {
    opening()
    set({ open: true, asking })
  }
  return {
    ...state,
    show: () => show(false),
    ask: (asking: boolean) =>
      asking ? show(true) : set((now) => ({ ...now, asking })),
    // The question stays while the sheet goes down.
    close: () => set((now) => ({ ...now, open: false })),
  }
}

/** The picture, or the player in its place. */
function Scene({
  play,
  held,
  extras,
  outcome,
  onSupplied,
  ...picture
}: Omit<Parameters<typeof Picture>[0], 'play'> & {
  play?: EpisodePlay
  held: boolean
} & Pick<
    Parameters<typeof FilmPlayer>[0],
    'extras' | 'outcome' | 'onSupplied'
  >) {
  if (!play || !held) return <Picture {...picture} play={play?.select} />
  const { playing, select, ...player } = play
  return (
    <FilmPlayer
      key={player.episode.episodeId}
      {...player}
      {...{ extras, outcome, onSupplied }}
      idle={!playing}
      position={0}
      still={(start) => (
        <Picture {...picture} play={start && (playing ? start : select)} />
      )}
    />
  )
}

function Download({
  playing: _playing,
  select: _select,
  ...player
}: EpisodePlay) {
  return <PhoneDownload {...player} look="sheet" position={0} />
}

/** The name with the ⋯ beside it, and the line of facts under it. */
function CardText({
  name,
  status,
  facts,
  seen,
  outcome,
  children,
}: {
  name: string
  status?: string | null
  facts?: string
  seen: boolean
  outcome: (line: HTMLElement | null) => void
  /** Beside the name. */
  children: ReactNode
}) {
  return (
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
      {children}
    </div>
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
            today: item.today,
            airDate: item.airDate,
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

type Said = ReturnType<typeof useEpisodeSynopsis>

/** The label says the language, or that a machine made it. */
const SynopsisText = ({ label, text, english }: Said) =>
  text && (
    <>
      {label && label + ' · '}
      <span lang={english ? 'en' : undefined}>{text}</span>
    </>
  )

/** What makes the translation, or may take a download, waits for the details
 * to open; what turns it back to the original does not. */
function Synopsis({
  synopsis,
  credits,
  name,
  measure,
  cut,
}: {
  synopsis: Said
  credits: readonly string[]
  name: string
  measure: (cut: boolean) => void
  cut: boolean
}) {
  const { text: shown, action, notice } = synopsis
  const [expanded, expand] = useState(false)
  const text = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const node = text.current
    if (!shown || !node || expanded) return
    const observer = new ResizeObserver(() =>
      measure(node.scrollHeight > node.clientHeight),
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [expanded, shown, measure])
  if (!shown && !credits.length) return null
  const link =
    'min-h-11 cursor-pointer rounded-sm text-control-m text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink'
  return (
    <div className="pt-1 text-body-m text-fg-2">
      <div className="flex flex-wrap gap-x-4">
        {(cut || credits.length > 0 || action?.makes) && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={'Detalhes de ' + name}
            className={link}
            onClick={() => expand(!expanded)}
          >
            {expanded ? 'Recolher detalhes' : 'Detalhes'}
          </button>
        )}
        {action && (expanded || !action.makes) && (
          <button
            type="button"
            aria-label={action.words + ': ' + name}
            aria-disabled={action.busy}
            className={link}
            onClick={action.press}
          >
            {action.words}
          </button>
        )}
      </div>
      {expanded && (
        <p role="status" className="text-caption empty:hidden">
          {notice}
        </p>
      )}
      {shown && (
        <p ref={text} className={expanded ? undefined : 'line-clamp-2'}>
          <SynopsisText {...synopsis} />
        </p>
      )}
      {expanded &&
        credits.map((line) => (
          <p key={line} className="pt-1 wrap-anywhere">
            {line}
          </p>
        ))}
    </div>
  )
}
