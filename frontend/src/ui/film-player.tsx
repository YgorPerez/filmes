import type { PlaybackProfile } from '@filmes/engine'
import { clockText } from '@filmes/finder/live'
import { useRef, useState } from 'react'
import { InlineIcon } from './ds/icons'
import { AppLink, Button } from './ds/button'
import { RatingScale } from './rating-scale'
import { playbackTracks } from './playback-tracks'
import './film-player.css'

type Props = {
  household: string
  person: string
  film: string
  position: number
  profile: PlaybackProfile
}
type Source = { url: string; next: number }

class NoSource extends Error {}

async function post({ household, film }: Props, action: string, data: object) {
  const response = await fetch('/api/tv/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, film, ...data }),
    keepalive: action === 'posicao',
  })
  if (action === 'resolver' && response.status === 404) throw new NoSource()
  if (!response.ok) throw new Error('Playback request failed')
  return response
}

function useViewing(props: Props) {
  const reported = useRef(false)
  const [day, setDay] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(false)
  const [message, setMessage] = useState('')
  async function record(rating?: number) {
    setSaving(true)
    setRetry(false)
    try {
      const response = await post(props, 'assistida', {
        viewers: [{ person: props.person, rating }],
        day,
      })
      const { watched } = (await response.json()) as { watched: string }
      setDay(rating ? undefined : watched)
      setMessage(rating ? 'Nota salva.' : 'Assistida registrada.')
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
    if (
      !reported.current &&
      video.duration > 0 &&
      video.currentTime > video.duration * 0.9
    ) {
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

export function FilmPlayer(props: Props) {
  const [source, setSource] = useState<Source>()
  const [failure, setFailure] = useState<'exhausted' | 'unavailable'>()
  const [pending, setPending] = useState(false)
  const position = useRef(props.position / 1000)
  const viewing = useViewing(props)
  const { profile, person } = props
  async function play(from: number) {
    if (pending) return
    setPending(true)
    setFailure(undefined)
    if (!from) setSource(undefined)
    try {
      const response = await post(props, 'resolver', {
        attendees: [person],
        from,
      })
      setSource((await response.json()) as Source)
    } catch (error) {
      setFailure(error instanceof NoSource ? 'exhausted' : 'unavailable')
    }
    setPending(false)
  }
  function save(video: HTMLVideoElement) {
    if (!video.readyState || video.error) return
    const ms = video.ended ? 0 : Math.round(video.currentTime * 1000)
    void post(props, 'posicao', { person, position: ms }).catch(() => undefined)
  }
  return (
    <div className="flex flex-col items-start gap-3">
      {source && (
        <video
          key={source.next}
          className="w-full rounded-md"
          aria-label="Reprodução do filme"
          data-subtitle-style={profile.subtitleStyle}
          data-subtitle-size={profile.subtitleSize}
          controls
          playsInline
          src={source.url}
          ref={(video) => (video ? playbackTracks(video, profile) : undefined)}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget
            video.currentTime = position.current
            void video.play().catch(() => video.focus())
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget
            if (video.readyState) position.current = video.currentTime
            viewing.progress(video)
          }}
          onPause={(event) => save(event.currentTarget)}
          onError={() => void play(source.next)}
        />
      )}
      {!source ? (
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => void play(0)}
        >
          <InlineIcon name="play" className="size-[18px]" />
          {props.position
            ? 'Continuar de ' + clockText(props.position)
            : 'Reproduzir filme'}
        </Button>
      ) : (
        <Button
          variant="quiet"
          disabled={pending}
          onClick={() => void play(failure ? 0 : source.next)}
        >
          {failure ? 'Tentar novamente' : 'Trocar fonte'}
        </Button>
      )}
      {failure && (
        <p role="alert">
          {failure === 'exhausted'
            ? 'Nenhuma outra fonte disponível.'
            : 'Não foi possível buscar a fonte. Tente novamente.'}
        </p>
      )}
      {failure === 'exhausted' && source && (
        <AppLink
          href={'vlc://' + source.url}
          rel="noreferrer"
          className="inline-flex min-h-11 items-center text-brand-ink underline"
        >
          Abrir no VLC
        </AppLink>
      )}
      {viewing.prompt}
    </div>
  )
}
