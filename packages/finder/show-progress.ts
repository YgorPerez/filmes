import { useEffect, useRef, useState } from 'react'
import { DeviceEventEmitter } from 'react-native'
import type { PhonePlayback } from './client'
import type { personalClient, ShowProgress } from './personal'

/** Personal history belongs to the signed-in account even when the playback group changes. */
export function useShowProgress(
  show: string,
  chooser: string,
  account: ReturnType<typeof personalClient> | undefined,
) {
  const latest = useRef(0)
  const [progress, setProgress] = useState<ShowProgress>()
  const [undo, setUndo] = useState<{ token: string; episode: string }>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!account) return
    const lifetime = new AbortController()
    const refresh = async () => {
      const version = ++latest.current
      try {
        const page =
          (await account.reader()) === chooser
            ? await account.showProgress(show)
            : undefined
        if (!lifetime.signal.aborted && version === latest.current) {
          setProgress(page?.person === chooser ? page : undefined)
          setFailed(false)
        }
      } catch {
        if (!lifetime.signal.aborted && version === latest.current)
          setFailed(true)
      }
    }
    void refresh()
    const listener = DeviceEventEmitter.addListener(
      'FinderPlayback',
      (data: string) => {
        const result = JSON.parse(data) as PhonePlayback
        if (result.film === show) void refresh()
      },
    )
    return () => {
      lifetime.abort()
      listener.remove()
    }
  }, [account, chooser, show])
  async function change(episode: string) {
    if (!account || !progress || busy) return
    setBusy(true)
    try {
      if (undo?.episode === episode) {
        await account.undoMark(show, progress.person, undo.token)
        setUndo(undefined)
      } else {
        const token = await account.markThrough(show, progress.person, episode)
        if (token) setUndo({ token, episode })
      }
      setProgress(await account.showProgress(show))
      setFailed(false)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  return {
    progress,
    undo: undo?.episode,
    change,
    failed,
    retry: () => {
      if (!account) return
      void account.showProgress(show).then(
        (page) => {
          setProgress(page?.person === chooser ? page : undefined)
          setFailed(false)
        },
        () => setFailed(true),
      )
    },
  }
}
