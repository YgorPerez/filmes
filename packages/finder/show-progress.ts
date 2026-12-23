import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, DeviceEventEmitter, Platform } from 'react-native'
import type { PhonePlayback } from './client'
import type { personalClient, ShowProgress } from './personal'
import {
  episodeMark,
  saveEpisodes,
  type Change,
  type MarkStep,
  type Receipt,
} from './episode-marks'

type Account = ReturnType<typeof personalClient>
type Failure = Change | 'refresh'

export function useShowProgress(
  show: string,
  person: string,
  name: string,
  account: Account | undefined,
  paired: Account,
) {
  const latest = useRef(0)
  const saving = useRef(false)
  const [progress, setProgress] = useState<ShowProgress>()
  const [undo, setUndo] = useState<Receipt>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<Failure>()
  /** The episode of the last change. */
  const [pressed, press] = useState<string>()
  const source = useRef(paired)
  const read = useCallback(async () => {
    const version = ++latest.current
    const page = await source.current.showProgress(show)
    if (page.person !== person) throw new Error('Profile changed')
    if (version === latest.current) setProgress({ ...page, name })
  }, [name, person, show])
  const load = useCallback(async () => {
    if (account && (await account.reader()) === person) {
      const page = await account.showProgress(show)
      if (page.person === person) return { client: account, page }
    }
    const page = await paired.showProgress(show)
    if (page.person !== person) throw new Error('Profile changed')
    return { client: paired, page: { ...page, name } }
  }, [account, paired, person, name, show])
  const refresh = useCallback(() => {
    const version = ++latest.current
    void load().then(
      ({ client, page }) => {
        if (version !== latest.current) return
        source.current = client
        setProgress(page)
        setFailed(undefined)
      },
      () => {
        if (version === latest.current) setFailed('refresh')
      },
    )
  }, [load])
  useEffect(() => {
    refresh()
    const listener = DeviceEventEmitter.addListener(
      'FinderPlayback',
      (data: string) => {
        const result = JSON.parse(data) as PhonePlayback
        if (result.film === show && !saving.current)
          void read().catch(() => setFailed((old) => old ?? 'refresh'))
      },
    )
    // The TV's player is another screen of the app: the page behind it reads
    // what she finished there when she comes back (#2884).
    const state = Platform.isTV
      ? AppState.addEventListener('change', (next) => {
          if (next === 'active' && !saving.current) refresh()
        })
      : undefined
    return () => {
      listener.remove()
      state?.remove()
    }
  }, [show, refresh, read])
  async function submit(action: Change) {
    if (!progress || saving.current) return
    saving.current = true
    setBusy(true)
    press(action.episode)
    const client = source.current
    const result = await saveEpisodes(
      action,
      async (request) => {
        if (request.undo) {
          await client.undoMark(show, person, request.undo)
          return null
        }
        return client.markThrough(
          show,
          person,
          request.episode,
          request.requestId,
        )
      },
      read,
    )
    if (result.failed === 'write') setFailed(action)
    else {
      setUndo(result.receipt)
      setFailed(result.failed || undefined)
    }
    saving.current = false
    setBusy(false)
  }
  const step: MarkStep | undefined = busy
    ? 'saving'
    : failed && (failed === 'refresh' ? 'refresh' : 'retry')
  return {
    progress,
    /** What an episode's button does with her Histórico, if anything. */
    markOf: (episode: string) =>
      progress &&
      episodeMark(episode, {
        watched: progress.watched,
        undo: undo?.episode,
        pressed,
        step,
      }),
    busy,
    failed,
    change: (episode: string) =>
      submit({
        episode,
        undo: undo?.episode === episode ? undo.token : undefined,
        requestId:
          Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
      }),
    retry: () => {
      if (failed && failed !== 'refresh') void submit(failed)
      else refresh()
    },
  }
}
