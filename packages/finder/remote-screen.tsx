// The TV's remote on the phone (#3036): its connection, its keys and the
// phone's own volume buttons, for `remote-view.tsx` to draw.
import { memo, useCallback, useEffect, useState } from 'react'
import { AppState, BackHandler, DeviceEventEmitter } from 'react-native'
import { client, device, openWeb } from './app-device'
import {
  claimRemote,
  sendToTv,
  tvLink,
  useTvLink,
  useWholeTv,
  useWholeTvOpen,
  wholeLink,
} from './app-remote'
import type { Screen } from './app-screens'
import type { Pages } from './use-app'
import { ask } from './question'
import { remoteKeys, remoteNow, RENEW_MS } from './remote-control'
import type { RemoteLinkState, RemoteTv } from './remote-link'
import { RemoteView } from './remote-view'
import { TV_GUIDE_PATH } from './tv-guide'
import { TvPicker } from './tv-picker'
import { tvPath } from './tv-path'
import { usePlaybackRemote } from './use-playback-remote'
import { useRemoteTitle } from './use-remote-title'
import { WholeTvPart, WholeTvSetup } from './whole-tv-view'

/** The keys, let go when she leaves the page or the app. */
function useKeys() {
  const [keys] = useState(() =>
    remoteKeys(sendToTv, (run) => {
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
  sendToTv({ type: 'volume', do: change })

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

/** What the whole TV's remote asks before it acts (#3145). */
const askOff = () =>
  ask({
    title: 'Desligar a TV?',
    text: 'O celular pode não conseguir ligar a TV de novo. Para ligar, use o controle dela.',
    answers: [{ text: 'Desligar', onPress: () => wholeLink.press('power') }],
  })
const askRemove = (tv: RemoteTv) =>
  ask({
    title: 'Parar de controlar a TV toda?',
    text: `Este celular apaga a chave de ${tv.name}. Com o Finder aberto nela, o controle continua. Para abrir o Finder nela por Ver na TV, será preciso outro código.`,
    answers: [
      { text: 'Parar', danger: true, onPress: () => wholeLink.forget(tv.id) },
    ],
  })

/** Android's Back leaves the setup before it leaves the remote. */
function useBackFrom(open: boolean, leave: () => void) {
  useEffect(() => {
    if (!open) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave()
      return true
    })
    return () => listener.remove()
  }, [open, leave])
}

function useWholeTvParts(link: RemoteLinkState) {
  const whole = useWholeTv()
  const tv = link.tv ?? link.lost
  useWholeTvOpen(tv?.id)
  const { setup } = whole
  useBackFrom(!!setup, wholeLink.cancel)
  const known = whole.setups.some(({ id }) => id === tv?.id)
  return {
    known,
    path: tvPath(link, whole),
    muted: whole.volume?.muted,
    /** Set up, and with Finder closed: the picker offers them. */
    outside: whole.setups.filter(
      ({ id }) => id !== tv?.id && !link.tvs?.some((open) => open.id === id),
    ),
    part: tv && (
      <WholeTvPart
        whole={whole}
        known={known}
        inFinder={!!link.tv}
        setUp={() => wholeLink.start(tv)}
        turnOff={askOff}
        remove={() => askRemove(tv)}
      />
    ),
    setup: setup && (
      <WholeTvSetup
        setup={setup}
        choose={wholeLink.choose}
        send={wholeLink.code}
        again={() => wholeLink.start(setup.tv)}
        cancel={wholeLink.cancel}
      />
    ),
  }
}

/** The title as `person` sees its page, and the names of a series' episodes. */
async function readTitle(person: string, film: string) {
  const { title, kind, about } = await client.title(person, film)
  if (title === undefined) return
  // Without them, the episode goes by its code.
  const seasons =
    kind === 'show' ? await client.seasons(person, film).catch(() => []) : []
  return {
    title,
    picture: about.backdrop,
    episodes: seasons.flatMap(({ episodes }) => episodes),
  }
}

export const RemotePage = memo(function RemotePage({
  back,
  viewer,
  openTitleFrom,
  watchHere,
  screen: page,
}: Pages['remote'] & { screen: Extract<Screen, { kind: 'remote' }> }) {
  const link = useTvLink()
  const { tv, lost, frame, screen, panel, accepts } = link
  const whole = useWholeTvParts(link)
  const playback = usePlaybackRemote(tvLink.send, frame)
  const { playing, loading } = remoteNow(screen, frame)
  const title = useRemoteTitle(
    playing ?? loading,
    useCallback(
      async (film: string) =>
        viewer === undefined ? undefined : readTitle(viewer, film),
      [viewer],
    ),
  )
  const keys = useKeys()
  useVolumeButtons(!!whole.path)
  return (
    <RemoteView
      tv={(tv ?? (whole.known ? lost : undefined))?.name}
      screen={screen}
      frame={frame}
      title={title}
      playback={playback}
      panel={panel}
      accepts={accepts}
      ask={tvLink.send}
      keys={keys}
      volume={changeVolume}
      write={(value) => sendToTv({ type: 'text', value })}
      submit={() => sendToTv({ type: 'submit' })}
      choose={(value) => sendToTv({ type: 'choose', value })}
      back={() => void back()}
      leave={() => tvLink.release()}
      openTitle={({ id, code }) => openTitleFrom(page, id, code)}
      watchHere={watchHere}
      outside={tv ? undefined : { muted: whole.muted }}
      whole={whole.part}
      setup={whole.setup}
      picker={
        <TvPicker
          {...link}
          outside={whole.outside}
          expect={tvLink.expect}
          control={tvLink.control}
          claim={claimRemote}
          guide={() => openWeb(TV_GUIDE_PATH)}
        />
      }
    />
  )
})
