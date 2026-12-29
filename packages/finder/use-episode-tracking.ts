import { useRef, useState } from 'react'
import { reportFailure } from './failure-report'
import type { EpisodeChoice, EpisodeTracking } from './to-watch'

export const TRACKING = {
  pick: 'Marcar episódios',
  through: 'Vi até aqui',
  last: 'Último episódio visto',
  loading: 'Carregando episódios…',
  saving: 'Salvando…',
  unavailable: 'Não foi possível carregar os episódios. Tente de novo.',
  failed: 'Não foi possível confirmar a marcação. Tente de novo.',
}

/** Read one show on demand. A missing or outdated catalog never silently selects the first episode. */
export function useEpisodeTracking(
  show: string,
  next: EpisodeChoice,
  tracking: EpisodeTracking,
  saved: () => void,
) {
  const [choices, setChoices] = useState<readonly EpisodeChoice[]>()
  const [selected, select] = useState(next.episode)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const retry = useRef<string | undefined>(undefined)
  async function run(action: 'one' | 'pick' | 'through') {
    if (pending.current) return
    pending.current = true
    setError(undefined)
    setBusy(TRACKING.loading)
    const id = action === 'through' ? selected : next.episode
    const episodes =
      choices ??
      (await tracking.read(show).catch((cause: unknown) => {
        reportFailure({ operation: 'page', error: cause })
        return null
      }))
    if (!episodes?.some((item) => item.episode === id)) {
      if (episodes)
        reportFailure({ operation: 'page', code: 'missing_episode' })
      setError(TRACKING.unavailable)
    } else if (action === 'pick') {
      setChoices(episodes)
    } else {
      setBusy(TRACKING.saving)
      if (!retry.current)
        retry.current =
          Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
      const done = await tracking
        .save(show, id, action === 'through', retry.current)
        .then(
          () => true,
          (cause: unknown) => {
            reportFailure({ operation: 'action', error: cause })
            return false
          },
        )
      if (done) saved()
      else setError(TRACKING.failed)
    }
    pending.current = false
    setBusy(undefined)
  }
  return { choices, selected, select, busy, error, run, one: 'Vi ' + next.code }
}
