import type { PlayerLink, PlaybackResume } from '@filmes/finder/handoff'
import {
  torrentLabel,
  TORRENT_REASONS,
  type Torrent,
  type TorrentChoice,
} from '@filmes/finder/web-player'
import { RECORDING } from '@filmes/finder/cinema-recording'
import { sourceSummary, type SourceDetail } from '@filmes/finder/source-details'
import { InstallFinder } from './continue-in-app'
import { AppLink, BusyLabel, Button, FormButton } from './ds/button'
import { buttonClass } from './ds/button-class'
import {
  appOf,
  filesOf,
  playersOf,
  type Failure,
  type Player,
} from './failure-ways'
import { onlyMotor, type MotorInstall } from './motor-install'
import { MotorCard } from './motor-offer'
import { VlcGuidance } from './vlc-guidance'

// What a play that failed offers besides its way on (player-failure.tsx), in the page under the picture (#3777): the
// other sources, other players and the programs to install.

export function FailureOptions({
  player,
  failure,
  install,
}: {
  player: Player
  failure: Failure
  /** The Motor, once nothing plays: a film that goes on needs none. */
  install?: MotorInstall
}) {
  const { torrents } = player
  const { installers = [], blocked } = failure
  const app = appOf(failure) !== undefined
  const motor = install && (!app || torrents) && (
    <MotorCard
      installers={installers}
      install={install}
      starts={!install.onTv}
    />
  )
  const leads = onlyMotor(failure)
  return (
    <div
      // Where VLC's link comes back to when it is not installed (handoff.ts).
      id="player"
      tabIndex={-1}
      className="flex w-full flex-col items-start gap-2 empty:hidden"
    >
      {leads && motor}
      {app && !torrents && <InstallFinder />}
      <OtherPlayers
        players={playersOf(failure)}
        resume={failure.resume}
        folded={app || installers.length > 0}
      />
      {torrents && (
        <TorrentSources
          choice={torrents}
          busy={player.pending || !player.failure}
          choose={(next) => void player.chooseSource(next)}
        />
      )}
      {blocked && <p>{blockedLine(blocked)}</p>}
      {!torrents && <OtherFiles player={player} />}
      <Recordings player={player} files={failure.recordings} />
      {!leads && motor}
    </div>
  )
}

/** The other files of the title, by their numbers. */
function OtherFiles({ player }: { player: Player }) {
  const files = filesOf(player)
  if (!files.length) return null
  const details = player.source?.sourceDetails ?? []
  const recorded = new Set(details.flatMap((d) => (d.camera ? d.next : [])))
  return (
    <div className="flex flex-wrap items-center gap-2">
      {files.map((n) => (
        <Button
          key={n}
          variant="secondary"
          disabled={player.pending}
          onClick={() => void player.chooseSource(n)}
        >
          Fonte {n}
          {recorded.has(n) && ` · ${RECORDING}`}
        </Button>
      ))}
    </div>
  )
}

/** The recordings, once nothing else plays (#4331): each says what it is. */
function Recordings({
  player,
  files,
}: {
  player: Player
  files?: readonly SourceDetail[]
}) {
  if (!files?.length) return null
  return (
    <div
      role="group"
      aria-label="Gravações de cinema"
      className="flex flex-wrap items-center gap-2"
    >
      {files.map((file) => (
        <Button
          key={file.next}
          variant="secondary"
          disabled={player.pending}
          onClick={() => void player.chooseSource(file.next)}
        >
          {sourceSummary(file)}
        </Button>
      ))}
    </div>
  )
}

const blockedLine = (count: number) =>
  count === 1
    ? 'O serviço de debrid bloqueou 1 fonte deste título.'
    : `O serviço de debrid bloqueou ${count} fontes deste título.`

/** VLC with the authorized file, behind a button when another way leads. */
function OtherPlayers({
  players,
  resume,
  folded = false,
}: {
  players: PlayerLink[]
  resume?: PlaybackResume
  folded?: boolean
}) {
  if (!players.length) return null
  const others = (
    <>
      <VlcGuidance resume={resume} />
      <div className="flex flex-wrap gap-2">
        {players.map(({ label, href }) => (
          <AppLink
            key={label}
            href={href}
            rel="noreferrer"
            className={buttonClass({ variant: 'secondary' })}
          >
            {label}
          </AppLink>
        ))}
      </div>
    </>
  )
  if (!folded) return others
  return (
    <details>
      <summary className={buttonClass({ variant: 'quiet' })}>
        Usar outro player
      </summary>
      <div className="flex flex-col gap-2 pt-2">{others}</div>
    </details>
  )
}

/** A Casa without Real-Debrid, and no torrent engine on this computer: the
 * ranked torrents. A Fonte she taps plays in the Finder player (#2639): it is
 * marked at once, loads, and plays or says under it why it did not; each says
 * its audio and why it may not play here, and the magnet stays beside it. */
function TorrentSources({
  choice,
  busy,
  choose,
}: {
  choice: TorrentChoice
  /** The chosen Fonte is still loading. */
  busy: boolean
  choose: (next: number) => void
}) {
  return (
    <details open={choice.chosen ? true : undefined} className="w-full">
      <summary className={buttonClass({ variant: 'quiet' })}>
        Trocar fonte
      </summary>
      <ol className="flex w-full flex-col gap-2 pt-2">
        {choice.failure.torrents.map((t) => (
          <TorrentRow
            key={t.next}
            torrent={t}
            chosen={choice.chosen === t.next}
            busy={busy && !choice.error}
            error={choice.error}
            choose={choose}
          />
        ))}
      </ol>
    </details>
  )
}

function TorrentRow({
  torrent,
  chosen,
  busy,
  error,
  choose,
}: {
  torrent: Torrent
  chosen: boolean
  busy: boolean
  error?: string
  choose: (next: number) => void
}) {
  const name = 'Fonte ' + torrent.next
  const loading = chosen && busy
  return (
    <li className="flex flex-col items-start gap-1">
      <FormButton
        type="button"
        aria-pressed={chosen}
        onClick={() => {
          if (!loading) choose(torrent.next)
        }}
        variant="row"
        className="w-full"
      >
        <BusyLabel busy={loading} label={name} pending={'Abrindo ' + name} />
        <span className="text-caption font-normal text-fg-2">
          {torrentLabel(torrent)}
        </span>
        {torrent.reason && !(chosen && error) && (
          <span className="text-caption font-normal text-fg-2">
            {TORRENT_REASONS[torrent.reason]}
          </span>
        )}
      </FormButton>
      {chosen && error && (
        <p role="alert" className="text-body-m text-error">
          {name} · {error}
        </p>
      )}
      <AppLink
        href={torrent.magnet}
        rel="noreferrer"
        className={buttonClass({ variant: 'quiet' })}
      >
        Abrir em app de torrent
      </AppLink>
    </li>
  )
}
