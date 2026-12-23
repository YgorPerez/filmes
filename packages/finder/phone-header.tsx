// The phone's header: the brand and the control of a TV.
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { network } from './app-device'
import { claimRemote, tvLink, usePlaybackRemote, useTvLink } from './app-remote'
import { PLAYBACK_OFF } from './app-viewing'
import { Casting } from './casting'
import { Brand } from './cinema'
import { playbackStatus, playbackButtons } from './live'
import { type Film } from './screens'
import { theme } from './theme'
import { TvPicker } from './tv-picker'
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
  openRemote,
}: {
  onHome: () => void
  film?: Film
  /** The Casa plays nothing (#2610): no "Assistir na TV". */
  closed?: boolean
  /** Asks her the Termos de reprodução (#2611) on the phone, when she has
   * not accepted them, before the TV plays as her. */
  beforeCast: (cast: () => void) => void
  /** The full-screen remote (#3036). */
  openRemote: () => void
  household: string
  person: string
  viewer: string
}) {
  const [picking, pick] = useState(false)
  const link = useTvLink()
  const { frame, tv, notice } = link
  const remote = usePlaybackRemote(frame)
  function action(title: string, run: () => void, key = title) {
    return (
      <Choice key={key} onPress={run}>
        <Text className={label}>{title}</Text>
      </Choice>
    )
  }
  const { height } = useViewport()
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
        {!tv && (
          <Choice
            compact
            accessibilityLabel="Controlar uma TV"
            expanded={picking}
            onPress={() => pick(!picking)}
          >
            <Text className={label} numberOfLines={1}>
              Controlar TV
            </Text>
          </Choice>
        )}
      </View>
      {/* A code read by the camera answers here with the list closed. */}
      {!tv && !picking && notice && (
        <Text accessibilityRole="alert" className={label}>
          {notice}
        </Text>
      )}
      {(tv || picking) && (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: Math.min(320, height * 0.42) }}
        >
          {tv ? (
            <View style={{ gap: 8 }}>
              <Text className={label}>
                Transmitir como {viewer} · {tv.name}
              </Text>
              {action('Abrir controle', openRemote)}
              {frame?.type === 'ready' &&
                (closed ? (
                  <Text className={label}>{PLAYBACK_OFF}</Text>
                ) : film ? (
                  action('Assistir na TV · ' + film.title, () =>
                    beforeCast(() => remote.cast({ film: film.id })),
                  )
                ) : (
                  <Text className={label}>
                    Escolha um filme para assistir na TV.
                  </Text>
                ))}
              {frame?.type === 'idle' && (
                <Text className={label}>Sem reprodução na TV.</Text>
              )}
              {frame?.type === 'state' && (
                <>
                  <Text className={label}>{playbackStatus(frame)}</Text>
                  {playbackButtons(frame, remote).map(({ label: title, run }) =>
                    action(title, run),
                  )}
                </>
              )}
              {(frame?.type === 'ready' || frame?.type === 'state') && (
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
                      accessibilityLabel="Buscar filme ou episódio"
                      placeholder="Buscar filme ou episódio"
                      value={query}
                      onChangeText={update}
                    />
                  )}
                />
              )}
              {action('Sair do controle', () => {
                pick(false)
                tvLink.release()
              })}
            </View>
          ) : (
            <TvPicker {...link} control={tvLink.control} claim={claimRemote} />
          )}
        </ScrollView>
      )}
    </View>
  )
}
