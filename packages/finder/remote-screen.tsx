// The TV's remote on the phone (#3036): its connection, its keys and the
// phone's own volume buttons, for `remote-view.tsx` to draw.
import { useEffect, useState } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import { device } from './app-device'
import { claimRemote, tvLink, useTvLink } from './app-remote'
import type { App } from './use-app'
import { remoteKeys, RENEW_MS } from './remote-control'
import { RemoteView } from './remote-view'
import { TvPicker } from './tv-picker'
import { usePlaybackRemote } from './use-playback-remote'

/** The keys, let go when she leaves the page or the app. */
function useKeys() {
  const [keys] = useState(() =>
    remoteKeys(tvLink.send, (run) => {
      const timer = setInterval(run, RENEW_MS)
      return () => clearInterval(timer)
    }),
  )
  useEffect(() => {
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') keys.release()
    })
    return () => {
      app.remove()
      keys.release()
    }
  }, [keys])
  return keys
}

const changeVolume = (change: 'up' | 'down' | 'mute') =>
  tvLink.send({ type: 'volume', do: change })

/** The phone's side buttons are the TV's while the remote is open on it. */
function useVolumeButtons(connected: boolean) {
  useEffect(() => {
    if (!connected) return
    const buttons = DeviceEventEmitter.addListener(
      'FinderVolumeKey',
      changeVolume,
    )
    device.control('volume', 'on')
    return () => {
      device.control('volume', 'off')
      buttons.remove()
    }
  }, [connected])
}

function Remote({ back }: { back: () => void }) {
  const link = useTvLink()
  const { tv, frame, screen } = link
  const playback = usePlaybackRemote(tvLink.send, frame)
  const keys = useKeys()
  useVolumeButtons(!!tv)
  return (
    <RemoteView
      tv={tv?.name}
      screen={screen}
      frame={frame}
      playback={playback}
      keys={keys}
      volume={changeVolume}
      write={(value) => tvLink.send({ type: 'text', value })}
      submit={() => tvLink.send({ type: 'submit' })}
      back={back}
      leave={() => tvLink.release()}
      picker={
        <TvPicker {...link} control={tvLink.control} claim={claimRemote} />
      }
    />
  )
}

export const remotePage = (app: App) => <Remote back={() => void app.back()} />
