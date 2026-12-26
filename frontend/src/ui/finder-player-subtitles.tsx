import { useState } from 'react'
import { subtitlePages, type SubtitleLine } from '@filmes/finder/subtitle-pages'
import {
  subtitleCredit,
  type ListedTrack,
  type SyncState,
} from '@filmes/finder/web-player'
import { appearanceRow, type Look } from './finder-player-appearance'
import { PlayerMenu, rowClass, type MenuRow } from './finder-player-menu'
import { Choices, Credit, Note, type PanelGroup } from './finder-player-panel'
import { subtitlesLabel } from './player-choices'

// Legenda (#3551, spec #3644): it opens on the subtitles, and the other languages, the time and the look are a page
// each. Which line is on which page is `subtitlePages`' in packages/finder, the same in the app.

/** The subtitles to pick, as Detalhes and the notices name them, with the
 * tracks behind them; the first choice is Desligada. */
export type SubtitleGroup = PanelGroup & {
  tracks: readonly ListedTrack[]
  languages: readonly string[]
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
  /** Aligns it again around what is playing now. */
  again: () => void
}

const step =
  'grid size-11 place-items-center rounded-full border border-line text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'

/** What there is to say of a sync that has not fit the subtitle. */
const SYNC_STATUS: Partial<Record<SyncState, string>> = {
  reading: 'Sincronizando a legenda pelo áudio…',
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
    </>
  )
}

/** The lines as choices of `group`, with the credit their tracks owe. */
function linesGroup(
  group: SubtitleGroup,
  lines: readonly SubtitleLine[],
): PanelGroup {
  const listed = new Set(lines.map((line) => line.value))
  return {
    ...group,
    choices: lines,
    credit: subtitleCredit(group.tracks.filter((t) => listed.has(t.value))),
  }
}

type SubtitlesProps = {
  group: SubtitleGroup
  time: SubtitleTime
  look: Look
  busy?: boolean
  onClose: () => void
}

/** The first page: the subtitles, then each line that opens a page. */
function subtitleRows(
  { group, time, look, busy = false }: SubtitlesProps,
  pages: ReturnType<typeof subtitlePages>,
) {
  const [off] = group.choices
  const first = linesGroup(group, pages.first)
  const rows: MenuRow[] = [
    {
      label: subtitlesLabel,
      render: () => (
        <Choices
          group={{
            ...first,
            choices: off ? [off, ...first.choices] : [],
            credit: null,
          }}
          disabled={busy}
          legend={false}
        />
      ),
    },
    ...pages.more.map(({ name, lines }) => ({
      label: 'Mais em ' + name,
      count: lines.length,
      list: linesGroup(group, lines),
    })),
  ]
  if (pages.others.length)
    rows.push({
      label: 'Outros idiomas',
      count: pages.others.length,
      rows: pages.others.map(({ name, lines }) => ({
        label: name,
        count: lines.length,
        list: linesGroup(group, lines),
      })),
    })
  const { credit } = first
  if (credit)
    rows.push({ label: credit.text, render: () => <Credit {...credit} /> })
  if (off && group.value !== off.value)
    rows.push({
      label: 'Legenda fora de tempo?',
      page: <TimePage time={time} />,
    })
  if (off) rows.push(appearanceRow(look))
  return rows
}

export function SubtitlesMenu(props: SubtitlesProps) {
  const { group, busy, onClose } = props
  // An open page keeps the tracks it opened with: a pick there only moves the
  // check, and the first page takes it in on the way back.
  const [opened, setOpened] = useState<string>()
  const pages = subtitlePages(
    group.tracks,
    group.languages,
    opened ?? group.value,
  )
  const rows = subtitleRows(props, pages)
  return (
    <PlayerMenu
      title={subtitlesLabel}
      kind="subtitles"
      rows={rows}
      busy={busy}
      onView={(view) =>
        setOpened(view === undefined ? undefined : (opened ?? group.value))
      }
      onClose={onClose}
    />
  )
}
