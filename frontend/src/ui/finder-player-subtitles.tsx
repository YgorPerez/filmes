import {
  subtitleCredit,
  type ListedTrack,
  type SyncState,
} from '@filmes/finder/web-player'
import { appearanceRow, type Look } from './finder-player-appearance'
import { PlayerMenu, rowClass, type MenuRow } from './finder-player-menu'
import { Note, type PanelGroup } from './finder-player-panel'
import { subtitlesLabel } from './player-choices'

// Legenda (#3551, #3938): Desligada, then a line per language, whose arrow opens its other versions; the time and the
// look are a page each. Which lines there are is `subtitleLines` in packages/finder.

/** Desligada, then the languages, with the tracks behind them. */
export type SubtitleGroup = PanelGroup & {
  tracks: readonly ListedTrack[]
  /** The one that is on, as Detalhes names it. */
  showing?: { label: string; note: string }
}

/** What the page of the time shows and does. */
export type SubtitleTime = {
  /** As it reads: "+0,3 s". */
  value: string
  less: () => void
  more: () => void
  /** Back to the timing the subtitle came with, and no delay. */
  original: () => void
  /** Sincronização automática (#2048, #2641), of a subtitle that has it. */
  sync?: SyncState
  /** Back to the subtitle this one took the place of by itself (#5462). */
  before?: () => void
  /** Aligns it again around what is playing now. */
  again: () => void
}

const step =
  'grid size-11 place-items-center rounded-full border border-line text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'

/** What there is to say of a sync that has not fit the subtitle. */
const SYNC_STATUS: Partial<Record<SyncState, string>> = {
  comparing: 'Sincronizando a legenda…',
  reading: 'Sincronizando a legenda pelo áudio…',
  metered:
    'Para poupar seus dados móveis, a sincronização só começa quando você pedir.',
  unreadable:
    'Não deu para ler o áudio deste arquivo. Acerte a legenda com − e +.',
}

/** − and + move the subtitle a tenth of a second (#1943); it is kept for the
 * file on every device. */
function TimePage({ time }: { time: SubtitleTime }) {
  const { sync } = time
  return (
    <>
      <p className="px-2 text-caption text-fg-2">
        Legenda atrasada, −; adiantada, +.
      </p>
      <div data-steps className="flex items-center gap-3 px-2">
        <button
          type="button"
          className={step}
          aria-label="Adiantar a legenda 0,1 segundo"
          onClick={time.less}
        >
          −
        </button>
        <output
          aria-live="polite"
          className="min-w-16 text-center text-body-m tabular-nums"
        >
          {time.value}
        </output>
        <button
          type="button"
          className={step}
          aria-label="Atrasar a legenda 0,1 segundo"
          onClick={time.more}
        >
          +
        </button>
      </div>
      {sync && (
        <button type="button" className={rowClass} onClick={time.again}>
          <span className="flex flex-col">
            Sincronizar automaticamente
            {(sync === 'synced' || sync === 'speech') && (
              <Note>sincronizada</Note>
            )}
          </span>
        </button>
      )}
      <p role="status" className="px-2 text-caption text-fg-2">
        {sync && SYNC_STATUS[sync]}
      </p>
      <button type="button" className={rowClass} onClick={time.original}>
        Voltar ao tempo original
      </button>
      {time.before && (
        <button type="button" className={rowClass} onClick={time.before}>
          Voltar à legenda anterior
        </button>
      )}
    </>
  )
}

type SubtitlesProps = {
  group: SubtitleGroup
  time: SubtitleTime
  look: Look
  busy?: boolean
  onClose: () => void
}

/** Desligada and the languages, then each line that opens a page. */
function subtitleRows({ group, time, look }: SubtitlesProps) {
  const { tracks, choices, value } = group
  const [off, ...languages] = choices
  const rows: MenuRow[] = [
    {
      label: subtitlesLabel,
      lines: group,
      creditOf(shown) {
        const listed = new Set(
          shown
            .flatMap((line) => [line, ...(line.versions ?? [])])
            .map((line) => line.value),
        )
        return subtitleCredit(tracks.filter((t) => listed.has(t.value)))
      },
    },
  ]
  if (!off) return rows
  // "Só estes" hid every one there is.
  if (!languages.length)
    rows.push({
      label: NONE_OF_HERS,
      render: () => (
        <p className="px-2 text-caption text-fg-2">{NONE_OF_HERS}</p>
      ),
    })
  if (value !== off.value)
    rows.push({
      label: 'Legenda fora de tempo?',
      page: <TimePage time={time} />,
    })
  rows.push(appearanceRow(look))
  return rows
}

const NONE_OF_HERS = 'Nenhuma legenda nos seus idiomas nesta fonte.'

export function SubtitlesMenu(props: SubtitlesProps) {
  return (
    <PlayerMenu
      title={subtitlesLabel}
      kind="subtitles"
      rows={subtitleRows(props)}
      busy={props.busy}
      onClose={props.onClose}
    />
  )
}
