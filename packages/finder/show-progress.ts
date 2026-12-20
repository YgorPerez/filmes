import { useEffect, useState } from 'react'
import type { personalClient, ShowProgress } from './personal'

/** Personal history belongs to the signed-in account even when the playback group changes. */
export function useShowProgress(
  show: string,
  account: ReturnType<typeof personalClient> | undefined,
) {
  const [progress, setProgress] = useState<ShowProgress>()
  const [undo, setUndo] = useState<{ token: string; episode: string }>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!account) return
    let active = true
    void account
      .signedIn()
      .then(async (signed) => {
        const page = signed ? await account.showProgress(show) : undefined
        if (active) {
          setProgress(page)
          setFailed(false)
        }
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [account, show])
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
          setProgress(page)
          setFailed(false)
        },
        () => setFailed(true),
      )
    },
  }
}
