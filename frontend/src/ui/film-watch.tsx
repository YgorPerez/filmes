import { useEffect, useState, useId } from 'react'
import { Sheet } from './ds/sheet'
import { TmdbImage } from './ds/tmdb-image'
import type { FilmPageWatch } from '@filmes/engine'
import { ViewerRating } from '@filmes/finder/screens'
import type { playbackLinks } from '@filmes/finder/handoff'
import { clockText } from '@filmes/finder/live'
import {
  usePlayer,
  mediaTracks,
  useCountdown,
  useViewing,
  torrentLabel,
  type FilmPlayerProps,
  type Source,
  type Torrent,
} from '@filmes/finder/web-player'
import { InlineIcon } from './ds/icons'
import { RatingScale } from './rating-scale'
import { brDay } from '#/content/form-fields'
import { WATCH_TEXT_MAX } from '#/content/person-action'
import { buttonClass } from './ds/button-class'
import { TextArea, TextField } from './ds/field'
import { AppLink, Button, BusyLabel } from './ds/button'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { filmActionSubmit } from '#/content/gallery'
import { FILM_WATCH } from './social-labels'

// The watch of her Nota (#1742, map #1740): a Nota given on the page is a watch of today in her Histórico; under the scale
// she says another day (dd/mm/aaaa, as the Diário asks it, never the browser's date field) or "Não lembro", "Já tinha visto
// antes" for a first watch here of a film she had seen, what she thought with its spoiler mark, and "Só eu". The form posts
// `acao=vez` with the Nota's fato_id, which the edit keeps. Only a Nota of her file has it: an import's watch is not hers to
// edit.

export function FilmWatchForm({
  action,
  id,
  watch,
}: {
  /** Where the film page's forms post. */
  action: string
  /** Her Nota's fato_id. */
  id: string
  watch: FilmPageWatch
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      action={action}
      label={FILM_WATCH.title}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <h3 className="text-title-s">{FILM_WATCH.title}</h3>
          <input type="hidden" name="acao" value="vez" />
          <input type="hidden" name="id" value={id} />
          <WatchDate watch={watch} />
          <TextArea
            name="achou"
            rows={3}
            maxLength={WATCH_TEXT_MAX}
            label={FILM_WATCH.text}
            hint={FILM_WATCH.textHint}
            defaultValue={watch.text ?? ''}
          />
          <div className="flex flex-wrap gap-2">
            <Option name="spoiler" defaultChecked={watch.spoiler}>
              {FILM_WATCH.spoiler}
            </Option>
            <Option name="so-eu" defaultChecked={watch.private}>
              {FILM_WATCH.onlyMe}
            </Option>
          </div>
          <p className="text-caption text-fg-2">{FILM_WATCH.onlyMeHint}</p>
          <div>
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'secondary' })}
            >
              <BusyLabel
                busy={busy}
                label={FILM_WATCH.save}
                pending={FILM_WATCH.saving}
              />
            </button>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

function ViewingPrompt({
  viewing,
}: {
  viewing: ReturnType<typeof useViewing>
}) {
  return (
    <>
      {viewing.message && <p role="status">{viewing.message}</p>}
      {viewing.retry && (
        <Button variant="quiet" onClick={() => void viewing.record()}>
          Registrar de novo
        </Button>
      )}
      {viewing.viewer && (
        <div className="w-full" inert={viewing.saving}>
          <ViewerRating
            viewer={viewing.viewer}
            scale={(label) => (
              <RatingScale
                label={label}
                onRate={(rating) => void viewing.record(rating)}
              />
            )}
            skip={(label) => (
              <Button variant="quiet" onClick={viewing.skip}>
                {label}
              </Button>
            )}
          />
        </div>
      )}
    </>
  )
}

function WatchDate({ watch }: { watch: FilmPageWatch }) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-[200px]">
          <TextField
            name="dia"
            label={FILM_WATCH.day}
            hint={FILM_WATCH.dayHint}
            inputMode="numeric"
            autoComplete="off"
            placeholder={FILM_WATCH.dayFormat}
            pattern="\d{1,2}/\d{1,2}/\d{4}"
            defaultValue={watch.watched ? brDay(watch.watched) : ''}
          />
        </div>
        <Option name="nao-lembro" defaultChecked={watch.watched === null}>
          {FILM_WATCH.forgot}
        </Option>
      </div>
      <div className="self-start">
        <Option name="revisto" defaultChecked={watch.rewatch}>
          {FILM_WATCH.rewatch}
        </Option>
      </div>
    </>
  )
}

export function EpisodeAction({
  playing,
  select,
  advance,
  episode,
  ...playback
}: FilmPlayerProps & {
  playing: boolean
  select: () => void
  episode: NonNullable<FilmPlayerProps['episode']>
}) {
  return playing ? (
    <FilmPlayer {...playback} episode={episode} advance={advance} />
  ) : (
    <Button variant="secondary" onClick={select}>
      <InlineIcon name="play" className="size-[18px]" />
      {`Reproduzir ${episode.code}`}
    </Button>
  )
}

function TrackPanel({ video }: { video: HTMLVideoElement }) {
  const id = useId()
  function refresh() {
    setTracks(mediaTracks(video, refresh))
  }
  const [tracks, setTracks] = useState(() => mediaTracks(video, refresh))
  useEffect(() => tracks.subscribe(), [tracks])
  return (
    <div className="flex flex-col gap-6">
      {(['audio', 'subtitles'] as const).map((kind) => (
        <fieldset key={kind}>
          <legend className="mb-2 text-title-s">
            {kind === 'audio' ? 'Áudio' : 'Legendas'}
          </legend>
          <div className="flex flex-wrap gap-2">
            {tracks[kind].map((item, index) => (
              <Option
                key={item.id}
                type="radio"
                name={id + kind}
                value={String(index)}
                checked={item.selected}
                onChange={() => item.choose()}
              >
                {item.label}
              </Option>
            ))}
            {!tracks[kind].length && (
              <p className="text-body-m text-fg-2">
                {kind === 'audio'
                  ? 'O navegador não oferece outras faixas de áudio nesta fonte.'
                  : 'Nenhuma legenda disponível nesta fonte.'}
              </p>
            )}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

function PlaybackDetails({
  details,
  episode,
}: {
  details: NonNullable<FilmPlayerProps['details']>
  episode: FilmPlayerProps['episode']
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-4">
        {details.poster && (
          <TmdbImage
            src={details.poster}
            alt=""
            kind="poster"
            sizes="150px"
            className="w-1/3 rounded-md object-cover"
          />
        )}
        <div>
          <h2 className="text-title-m">{details.title}</h2>
          <p className="text-body-m text-fg-2">
            {[
              details.year,
              details.duration,
              details.imdbRating && 'IMDb ' + details.imdbRating,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      {episode && (
        <p className="text-title-s">
          {[episode.code, details.episodeTitle].filter(Boolean).join(' · ')}
        </p>
      )}
      {details.genres?.length ? (
        <p className="text-caption text-fg-2">{details.genres.join(' · ')}</p>
      ) : null}
      {details.synopsis && <p className="text-body-m">{details.synopsis}</p>}
    </div>
  )
}

function PlaybackTools({
  player,
  details,
  episode,
}: {
  player: ReturnType<typeof usePlayer>
  details: FilmPlayerProps['details']
  episode: FilmPlayerProps['episode']
}) {
  const [panel, show] = useState<'tracks' | 'details'>()
  const video = panel && player.video()
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => show('tracks')}>
        <InlineIcon name="sliders" className="size-[18px]" />
        Áudio e legendas
      </Button>
      {details && (
        <Button variant="secondary" onClick={() => show('details')}>
          <InlineIcon name="info" className="size-[18px]" />
          Detalhes
        </Button>
      )}
      <Sheet
        open={panel === 'tracks'}
        title="Áudio e legendas"
        onClose={() => show(undefined)}
      >
        {video && panel === 'tracks' && <TrackPanel video={video} />}
      </Sheet>
      {details && (
        <Sheet
          size="tall"
          open={panel === 'details'}
          title={episode ? 'Detalhes da série' : 'Detalhes do filme'}
          onClose={() => show(undefined)}
        >
          {panel === 'details' && (
            <PlaybackDetails details={details} episode={episode} />
          )}
        </Sheet>
      )}
    </div>
  )
}

export function FilmPlayer(props: FilmPlayerProps) {
  const viewing = useViewing(props)
  const player = usePlayer(props, viewing.progress)
  const { source, play, track, save, attach } = player
  const { profile } = props
  return (
    <div className="flex flex-col items-start gap-3">
      {source && !player.failure?.mediaFailed && (
        <video
          key={source.next}
          className="w-full rounded-md"
          aria-label={
            props.episode
              ? 'Reprodução de ' + props.episode.code
              : 'Reprodução do filme'
          }
          data-subtitle-style={profile.subtitleStyle}
          data-subtitle-size={profile.subtitleSize}
          controls
          playsInline
          src={source.url}
          ref={attach}
          onLoadedMetadata={(event) => player.loaded(event.currentTarget)}
          onTimeUpdate={(event) => track(event.currentTarget)}
          onPlay={player.started}
          onPause={(event) => save(event.currentTarget)}
          onSeeked={(event) => {
            if (event.currentTarget.paused) save(event.currentTarget)
          }}
          onEnded={(event) => player.end(event.currentTarget)}
          onSeeking={player.seeking}
          onError={() => void play(source.next, true)}
        />
      )}
      {source && !player.failure?.mediaFailed && (
        <PlaybackTools
          key={'tools' + source.next}
          player={player}
          details={props.details}
          episode={props.episode}
        />
      )}
      {player.ended && source?.nextEpisode && props.advance && (
        <NextEpisode
          next={source.nextEpisode}
          autoplay={profile.autoplay}
          advance={props.advance}
        />
      )}
      <SourceActions
        player={player}
        start={props.position}
        episode={props.episode?.code}
      />
      {player.finished ? (
        <p role="status">Episódio visto.</p>
      ) : (
        <ViewingPrompt viewing={viewing} />
      )}
    </div>
  )
}

function SourceActions({
  player,
  start,
  episode,
}: {
  episode?: string
  player: ReturnType<typeof usePlayer>
  start: number
}) {
  const { source, pending, failure, play } = player
  return (
    <>
      {!source ? (
        <Button disabled={pending} onClick={() => void play(0)}>
          <InlineIcon name="play" className="size-[18px]" />
          {pending
            ? 'Preparando vídeo…'
            : start
              ? 'Continuar de ' + clockText(start)
              : episode
                ? 'Reproduzir ' + episode
                : 'Assistir filme'}
        </Button>
      ) : (
        <SourceChoices player={player} source={source} />
      )}
      {failure && <SourceFailure failure={failure} />}
    </>
  )
}

function SourceFailure({
  failure,
}: {
  failure: NonNullable<ReturnType<typeof usePlayer>['failure']>
}) {
  const { links, message, torrents } = failure
  if (torrents)
    return (
      <TorrentSources
        message={message}
        links={links ?? []}
        torrents={torrents}
      />
    )
  return (
    <>
      {links && <PlayerHandoff links={links} />}
      {message && <p role="alert">{message}</p>}
    </>
  )
}

/** A Casa without Real-Debrid: no device of the Finder plays a torrent here
 * yet, so the page hands off to the app and lists the ranked torrents. */
function TorrentSources({
  message,
  links,
  torrents,
}: {
  message?: string
  links: ReturnType<typeof playbackLinks>
  torrents: readonly Torrent[]
}) {
  return (
    <div id="player" className="flex flex-col gap-2">
      {message && <p role="alert">{message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {links.map(({ label, href }) => (
          <AppLink
            key={label}
            href={href}
            rel="noreferrer"
            className={buttonClass({ variant: 'secondary' })}
          >
            {label}
          </AppLink>
        ))}
        <details>
          <summary className={buttonClass({ variant: 'quiet' })}>
            Trocar fonte
          </summary>
          <ol className="flex flex-col gap-1 text-caption">
            {torrents.map((t) => (
              <li key={t.next}>
                <AppLink href={t.magnet} rel="noreferrer">
                  Fonte {t.next}
                </AppLink>{' '}
                <span className="text-fg-2">{torrentLabel(t)}</span>
              </li>
            ))}
          </ol>
        </details>
      </div>
    </div>
  )
}

function PlayerHandoff({ links }: { links: ReturnType<typeof playbackLinks> }) {
  return (
    <div id="player" className="flex flex-col gap-2">
      <p role="alert">Não foi possível reproduzir neste navegador.</p>
      <div className="flex flex-wrap gap-2">
        {links.map(({ label, href }) => (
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
      <p className="text-caption text-fg-2">
        Se o player não abrir, confira se está instalado ou tente novamente no
        navegador.
      </p>
    </div>
  )
}

function SourceChoices({
  player,
  source,
}: {
  player: ReturnType<typeof usePlayer>
  source: Source
}) {
  const { pending, failure, play } = player
  return (
    <div className="flex flex-wrap items-center gap-3">
      {!failure?.mediaFailed && (
        <span className="text-caption text-fg-2">Fonte {source.next}</span>
      )}
      {source.sources.length > 1 && (
        <details key={source.next}>
          <summary className={buttonClass({ variant: 'quiet' })}>
            Trocar fonte
          </summary>
          <div className="flex flex-wrap gap-2">
            {source.sources
              .filter((n) => failure?.mediaFailed || n !== source.next)
              .map((n) => (
                <Button
                  key={n}
                  variant="secondary"
                  disabled={pending}
                  onClick={() => void play(n - 1)}
                >
                  Fonte {n}
                </Button>
              ))}
          </div>
        </details>
      )}
      {failure?.mediaFailed && (
        <Button variant="quiet" disabled={pending} onClick={() => void play(0)}>
          Tentar novamente
        </Button>
      )}
    </div>
  )
}

function NextEpisode({
  next,
  autoplay,
  advance,
}: {
  next: NonNullable<Source['nextEpisode']>
  autoplay: boolean
  advance: (id: string) => void
}) {
  const { seconds, cancel, start } = useCountdown(next, autoplay, advance)
  const running = seconds > 0
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="status">
        Próximo episódio{running ? ' em ' + seconds + ' s' : ''} · {next.code} ·{' '}
        {next.title}
      </p>
      {running && (
        <Button variant="secondary" onClick={cancel}>
          Cancelar
        </Button>
      )}
      <Button variant="quiet" onClick={start}>
        Reproduzir agora {next.code}
      </Button>
    </div>
  )
}
