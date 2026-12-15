import type { FilmPageWatch, PlaybackProfile } from '@filmes/engine'
import { clockText } from '@filmes/finder/live'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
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

// HTMLMediaElement.audioTracks is optional in browsers. Leave native
// selection alone when the file or browser exposes no matching language.
type Audio = { language: string; enabled: boolean }
type Tracks = ArrayLike<Audio> & EventTarget

const language = (code: string) => code.toLowerCase().split('-')[0]

function preferred<T extends { language: string }>(tracks: T[], code: string) {
  return (
    tracks.find((t) => t.language.toLowerCase() === code.toLowerCase()) ??
    tracks.find((t) => language(t.language) === language(code))
  )
}

function hideSubtitles(audio: Tracks | undefined, profile: PlaybackProfile) {
  const spoken = audio && Array.from(audio).find((t) => t.enabled)?.language
  return (
    profile.subtitlesOnlyWhenAudioDiffers &&
    spoken &&
    language(spoken) === language(profile.subtitleLanguage)
  )
}

type Selection = {
  audio?: string
  subtitles?: string | null
  lastShown?: string | null
}

function subtitleTracks(text: TextTrackList) {
  return Array.from(text).filter(
    (t) => t.kind === 'subtitles' || t.kind === 'captions',
  )
}

function showing(tracks: TextTrack[]) {
  return tracks.find((t) => t.mode === 'showing')?.language ?? null
}

function rememberTracks(video: HTMLVideoElement, selection: Selection) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const spoken = audio && Array.from(audio).find((t) => t.enabled)?.language
  if (spoken) selection.audio = spoken
  const tracks = subtitleTracks(video.textTracks)
  if (!tracks.length) return
  // Native change events can arrive after the player sets the modes or
  // after a source switch has already captured the same selection.
  const shown = showing(tracks)
  if (shown !== selection.lastShown) {
    selection.subtitles = shown
    selection.lastShown = shown
  }
}

function playbackTracks(
  video: HTMLVideoElement,
  profile: PlaybackProfile,
  selection: Selection,
) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const text = video.textTracks
  function subtitles() {
    const hide =
      selection.subtitles === null ||
      (!selection.subtitles && hideSubtitles(audio, profile))
    const tracks = subtitleTracks(text)
    const match = preferred(
      tracks,
      selection.subtitles ?? profile.subtitleLanguage,
    )
    if (hide || match)
      for (const track of tracks)
        track.mode = !hide && track === match ? 'showing' : 'disabled'
    selection.lastShown = showing(tracks)
  }
  function select() {
    if (audio) {
      const tracks = Array.from(audio)
      const choice =
        (selection.audio && preferred(tracks, selection.audio)) ||
        (preferred(tracks, profile.preferredAudioLanguage) ??
          preferred(tracks, profile.fallbackAudioLanguage))
      if (choice) for (const track of tracks) track.enabled = track === choice
    }
    subtitles()
  }
  function changed() {
    if (video.readyState && !video.error) rememberTracks(video, selection)
  }
  function audioChanged() {
    changed()
    subtitles()
  }
  select()
  video.addEventListener('loadedmetadata', select)
  audio?.addEventListener('addtrack', select)
  audio?.addEventListener('change', audioChanged)
  text.addEventListener('addtrack', subtitles)
  text.addEventListener('change', changed)
  return () => {
    video.removeEventListener('loadedmetadata', select)
    audio?.removeEventListener('addtrack', select)
    audio?.removeEventListener('change', audioChanged)
    text.removeEventListener('addtrack', subtitles)
    text.removeEventListener('change', changed)
  }
}

type FilmPlayerProps = {
  episode?: { season: number; episode: number; code: string }
  household: string
  person: string
  film: string
  position: number
  profile: PlaybackProfile
}
type Source = { url: string; next: number; sources: number[] }

class NoSource extends Error {}

async function post(
  { household, film, episode }: FilmPlayerProps,
  action: string,
  data: object,
) {
  const response = await fetch('/api/tv/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      household,
      film,
      season: episode?.season,
      episode: episode?.episode,
      ...data,
    }),
    keepalive: action === 'posicao',
  })
  if (action === 'resolver' && response.status === 404) throw new NoSource()
  if (!response.ok) throw new Error('Playback request failed')
  return response
}

function watched(video: HTMLVideoElement) {
  return video.duration > 0 && video.currentTime > video.duration * 0.9
}

async function reportViewing(
  props: FilmPlayerProps,
  day?: string,
  rating?: number,
): Promise<{ watched: string }> {
  const response = await post(props, 'assistida', {
    viewers: [{ person: props.person, rating }],
    day,
  })
  return (await response.json()) as { watched: string }
}

function useViewing(props: FilmPlayerProps) {
  const reported = useRef(false)
  const [day, setDay] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(false)
  const [message, setMessage] = useState('')
  async function record(rating?: number) {
    setSaving(true)
    setRetry(false)
    try {
      const { watched } = await reportViewing(props, day, rating)
      if (props.episode) setMessage('Episódio visto.')
      else {
        setDay(rating ? undefined : watched)
        setMessage(rating ? 'Nota salva.' : 'Assistida registrada.')
      }
    } catch {
      setRetry(!rating)
      setMessage(
        rating
          ? 'Não foi possível salvar a nota.'
          : 'Não foi possível registrar a assistida.',
      )
    }
    setSaving(false)
  }
  function progress(video: HTMLVideoElement) {
    if (!reported.current && watched(video)) {
      reported.current = true
      void record()
    }
  }
  return {
    progress,
    prompt: (
      <>
        {message && <p role="status">{message}</p>}
        {retry && (
          <Button variant="quiet" onClick={() => void record()}>
            Registrar de novo
          </Button>
        )}
        {day && (
          <div className="w-full" inert={saving}>
            <RatingScale
              label="Sua nota para o filme"
              onRate={(rating) => void record(rating)}
            />
            <Button variant="quiet" onClick={() => setDay(undefined)}>
              Pular nota
            </Button>
          </div>
        )}
      </>
    ),
  }
}

function useSource(props: FilmPlayerProps, remember: () => void) {
  const [source, setSource] = useState<Source>()
  const [failure, setFailure] = useState<'exhausted' | 'unavailable'>()
  const [pending, setPending] = useState(false)
  async function play(from: number) {
    if (pending) return
    setPending(true)
    setFailure(undefined)
    if (failure) setSource(undefined)
    try {
      const response = await post(props, 'resolver', {
        attendees: [props.person],
        from,
        sources: true,
      })
      const next = (await response.json()) as Source
      remember()
      setSource(next)
    } catch (error) {
      setFailure(error instanceof NoSource ? 'exhausted' : 'unavailable')
    }
    setPending(false)
  }
  return { source, pending, failure, play }
}

function usePlayer(props: FilmPlayerProps) {
  const position = useRef(props.position / 1000)
  const current = useRef<HTMLVideoElement | null>(null)
  const selection = useRef<Selection>({})
  const resume = useRef(true)
  const viewing = useViewing(props)
  const { profile, person } = props
  const controls = useSource(props, () => {
    const video = current.current
    if (video?.readyState && !video.error) {
      position.current = video.currentTime
      resume.current = !video.paused
      rememberTracks(video, selection.current)
    }
  })
  function save(video: HTMLVideoElement) {
    if (!video.readyState || video.error) return
    resume.current = !video.paused
    position.current = video.currentTime
    if (props.episode) return
    const ms = video.ended ? 0 : Math.round(video.currentTime * 1000)
    void post(props, 'posicao', { person, position: ms }).catch(() => undefined)
  }
  function track(video: HTMLVideoElement) {
    if (video.readyState) position.current = video.currentTime
    viewing.progress(video)
  }
  const attach = useCallback(
    (video: HTMLVideoElement | null) => {
      current.current = video
      if (!video) return
      const detach = playbackTracks(video, profile, selection.current)
      return () => {
        current.current = null
        detach()
      }
    },
    [profile],
  )
  return {
    ...controls,
    position,
    resume,
    started: () => {
      resume.current = true
    },
    track,
    viewing,
    save,
    attach,
  }
}

export function FilmPlayer(props: FilmPlayerProps) {
  const player = usePlayer(props)
  const startEpisode = useEffectEvent(() => {
    if (props.episode) void player.play(0)
  })
  useEffect(() => {
    startEpisode()
  }, [])
  const { source, play, position, track, viewing, save, attach } = player
  const { profile } = props
  return (
    <div className="flex flex-col items-start gap-3">
      {source && (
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
          onLoadedMetadata={(event) => {
            const video = event.currentTarget
            video.currentTime = position.current
            if (player.resume.current)
              void video.play().catch(() => video.focus())
          }}
          onTimeUpdate={(event) => track(event.currentTarget)}
          onPlay={player.started}
          onPause={(event) => save(event.currentTarget)}
          onError={() => void play(source.next)}
        />
      )}
      <SourceActions
        player={player}
        start={props.position}
        episode={props.episode?.code}
      />
      {viewing.prompt}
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
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => void play(0)}
        >
          <InlineIcon name="play" className="size-[18px]" />
          {start
            ? 'Continuar de ' + clockText(start)
            : episode
              ? 'Reproduzir ' + episode
              : 'Reproduzir filme'}
        </Button>
      ) : (
        <SourceChoices player={player} source={source} />
      )}
      {failure && <SourceError failure={failure} source={source} />}
    </>
  )
}

function SourceError({
  failure,
  source,
}: {
  failure: string
  source?: Source
}) {
  return (
    <>
      <p role="alert">
        {failure === 'exhausted'
          ? 'Nenhuma outra fonte disponível.'
          : 'Não foi possível buscar a fonte. Tente novamente.'}
      </p>
      {failure === 'exhausted' && source && (
        <AppLink
          href={'vlc://' + source.url}
          rel="noreferrer"
          className="inline-flex min-h-11 items-center text-brand-ink underline"
        >
          Abrir no VLC
        </AppLink>
      )}
    </>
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
      {!failure && (
        <span className="text-caption text-fg-2">Fonte {source.next}</span>
      )}
      {source.sources.length > 1 && (
        <details key={source.next}>
          <summary className={buttonClass({ variant: 'quiet' })}>
            Trocar fonte
          </summary>
          <div className="flex flex-wrap gap-2">
            {source.sources
              .filter((n) => failure || n !== source.next)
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
      {failure && (
        <Button variant="quiet" disabled={pending} onClick={() => void play(0)}>
          Tentar novamente
        </Button>
      )}
    </div>
  )
}
