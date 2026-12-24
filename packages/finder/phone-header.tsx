// The phone's header: the brand and the control of a TV.
import { useEffect, useState } from 'react'
import { DeviceEventEmitter, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { device, network } from './app-device'
import { PLAYBACK_OFF } from './app-viewing'
import { Casting } from './casting'
import { Brand } from './cinema'
import {
  playbackStatus,
  liveController,
  playbackButtons,
  type RemoteFrame,
} from './live'
import { type Film } from './screens'
import { theme } from './theme'
import { Input } from './ui/input'
import { useViewport } from './viewport-root'

export function PhoneRemote({
  onHome,
  film,
  household,
  person,
  viewer,
  closed,
  beforeCast,
}: {
  onHome: () => void
  film?: Film
  /** The Casa plays nothing (#2610): no "Assistir na TV". */
  closed?: boolean
  /** Asks her the Termos de reprodução (#2611) on the phone, when she has
   * not accepted them, before the TV plays as her. */
  beforeCast: (cast: () => void) => void
  household: string
  person: string
  viewer: string
}) {
  const [destination, setDestination] = useState('')
  const [frame, setFrame] = useState<RemoteFrame>()
  const [remote] = useState(() =>
    liveController((message) =>
      device.control('send', JSON.stringify(message)),
    ),
  )
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => {
        const next = JSON.parse(data) as RemoteFrame
        remote.receive(next)
        setFrame(next)
      },
    )
    return () => {
      listener.remove()
      device.control('close', '')
    }
  }, [remote])
  function action(title: string, run: () => void, key = title) {
    return (
      <Choice key={key} onPress={run}>
        <Text className={label}>{title}</Text>
      </Choice>
    )
  }
  const { height } = useViewport()
  const inactive = !frame || frame.type === 'closed'
  return (
    <View
      style={{
        paddingHorizontal: theme.spacing.gutter,
        // The brand's own target brings the air around it.
        paddingVertical: 4,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Brand onHome={onHome} />
        {inactive && (
          <Choice
            compact
            accessibilityLabel="Controlar uma TV"
            onPress={() =>
              device.control(
                'open',
                JSON.stringify({ type: 'list', household, person }),
              )
            }
          >
            <Text className={label} numberOfLines={1}>
              Controlar TV
            </Text>
          </Choice>
        )}
      </View>
      {frame?.type === 'closed' && (
        <Text className={label}>Controle desconectado.</Text>
      )}
      {!inactive && (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: Math.min(320, height * 0.42) }}
        >
          <View style={{ gap: 8 }}>
            {frame.type !== 'list' && (
              <Text className={label}>
                Transmitir como {viewer} · TV {destination}
              </Text>
            )}
            {frame.type === 'list' &&
              (frame.ids.length ? (
                frame.ids.map((id) =>
                  action('TV ' + id.slice(-4).toUpperCase(), () => {
                    setDestination(id.slice(-4).toUpperCase())
                    device.control(
                      'send',
                      JSON.stringify({
                        type: 'request',
                        household,
                        person,
                        id,
                      }),
                    )
                  }),
                )
              ) : (
                <Text className={label}>Nenhuma TV em reprodução.</Text>
              ))}
            {frame.type === 'waiting' && (
              <Text className={label}>
                Confirme o controle {frame.controller.slice(-4).toUpperCase()}{' '}
                na TV.
              </Text>
            )}
            {frame.type === 'ready' &&
              (closed ? (
                <Text className={label}>{PLAYBACK_OFF}</Text>
              ) : film ? (
                action('Assistir na TV · ' + film.title, () =>
                  beforeCast(() => remote.cast({ film: film.id })),
                )
              ) : (
                <Text className={label}>
                  Escolha um título para assistir na TV.
                </Text>
              ))}
            {frame.type === 'idle' && (
              <Text className={label}>Sem reprodução na TV.</Text>
            )}
            {frame.type === 'state' && (
              <>
                <Text className={label}>{playbackStatus(frame)}</Text>
                {playbackButtons(frame, remote).map(({ label: title, run }) =>
                  action(title, run),
                )}
              </>
            )}
            {(frame.type === 'ready' || frame.type === 'state') && (
              <Casting
                key={frame.type === 'ready' ? 'ready' : frame.generation}
                remote={remote}
                load={() =>
                  network('transmitir', { household, attendees: [person] })
                }
                button={action}
                message={(text) => <Text className={label}>{text}</Text>}
                search={(query, update) => (
                  <Input
                    className="border-0"
                    accessibilityLabel="Buscar título ou episódio"
                    placeholder="Buscar título ou episódio"
                    value={query}
                    onChangeText={update}
                  />
                )}
              />
            )}
            {action('Sair do controle', () => {
              device.control('close', '')
              setFrame(undefined)
            })}
          </View>
        </ScrollView>
      )}
    </View>
  )
}
