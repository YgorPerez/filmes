import { awaitMotor, rememberLocalService } from '@filmes/finder/local-service'
import { browserStorage } from '@filmes/finder/settings'
import { useEffect, useEffectEvent, useState } from 'react'
import type { Failure, Player } from './failure-ways'

// How the install of the Motor do filmes goes (#4919), for what offers it (motor-offer.tsx): the page looks for the one
// she went to install, and starts the title that waits for it.

/** Only the Motor plays the title here: it leads, before the app. */
export const onlyMotor = ({ code, installers = [] }: Failure) =>
  code === 'torrent_only' && installers.length > 0

/** `late` is still looking. */
export type Stage = 'idle' | 'waiting' | 'late' | 'here'

export type MotorInstall = {
  stage: Stage
  begin: () => void
  /** A TV has the title: the Motor starts nothing here. */
  onTv?: boolean
}

/** Looks for the Motor from the download on. Once it answers, a title that
 * `ended` for want of it starts, from where it was, unless it is `onTv`. */
export function useMotorInstall(
  { play }: Pick<Player, 'play'>,
  ended: Failure | undefined,
  onTv = false,
): MotorInstall {
  const [stage, setStage] = useState<Stage>('idle')
  const [downloads, setDownloads] = useState(0)
  const waits = !onTv && ended?.installers?.length ? ended : undefined
  // A file the browser did not open needs its ffmpeg, which an old one lacks.
  const takes = useEffectEvent(
    ({ remux }: { remux: boolean }) => remux || !waits || onlyMotor(waits),
  )
  const start = useEffectEvent(() => {
    if (waits) void play(0)
  })
  useEffect(() => {
    if (!downloads) return
    return awaitMotor({
      takes: (service) => takes(service),
      arrived: (service) => {
        rememberLocalService(browserStorage(), service)
        setStage('here')
        start()
      },
      late: () => setStage('late'),
    })
  }, [downloads])
  return {
    stage,
    onTv,
    begin: () => {
      setStage('waiting')
      setDownloads((n) => n + 1)
    },
  }
}
