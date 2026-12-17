import { type ReactNode, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { Choice, Credential, label } from './access'
import { body, heading } from './cinema'
import {
  MAX_QUALITIES,
  PLAYBACK_CHOICES,
  PLAYBACK_SWITCHES,
  SETTINGS,
  nextOption,
  optionLabel,
  type PlaybackPreferences,
} from './settings'
import { theme } from './theme'

const hint = { ...theme.text.bodyM, color: theme.color.fg2 }

/** The avatar menu: Perfil and Conta e aparelho, then what the caller adds
 * (switching profile, from the shelves). */
export function SettingsMenu({
  name,
  profile,
  device,
  children,
}: {
  name?: string
  profile: () => void
  device: () => void
  children?: ReactNode
}) {
  return (
    <>
      <Text accessibilityRole="header" style={heading}>
        {name ?? SETTINGS.menu}
      </Text>
      {(
        [
          [SETTINGS.profile, profile],
          [SETTINGS.device, device],
        ] as const
      ).map(([area, go], index) => (
        <Choice key={area.title} preferred={index === 0} onPress={go}>
          <Text style={label}>{area.title}</Text>
          <Text style={hint}>{area.lead}</Text>
        </Choice>
      ))}
      {children}
    </>
  )
}

/** Her audio, subtitles and autoplay. A remote cycles each choice with OK;
 * nothing is saved until "Salvar preferências". */
export function PlaybackSettings({
  person,
  playback,
  save,
}: {
  person: string
  playback: PlaybackPreferences
  save: (command: {
    action: 'playback'
    person: string
    profile: PlaybackPreferences
  }) => void
}) {
  const [draft, setDraft] = useState(playback)
  const changed = JSON.stringify(draft) !== JSON.stringify(playback)
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={label}>
        Áudio e legendas
      </Text>
      {PLAYBACK_CHOICES.map(([field, title, options]) => (
        <Choice
          key={field}
          accessibilityLabel={`${title}: ${optionLabel(options, draft[field])}`}
          onPress={() =>
            setDraft({ ...draft, [field]: nextOption(options, draft[field]) })
          }
        >
          <Text style={hint}>{title}</Text>
          <Text style={label}>{optionLabel(options, draft[field])}</Text>
        </Choice>
      ))}
      {PLAYBACK_SWITCHES.map(([field, title]) => (
        <Choice
          key={field}
          selected={draft[field]}
          onPress={() => setDraft({ ...draft, [field]: !draft[field] })}
        >
          <Text style={label}>
            {title} · {draft[field] ? 'Ligado' : 'Desligado'}
          </Text>
        </Choice>
      ))}
      <Choice
        primary
        onPress={() => save({ action: 'playback', person, profile: draft })}
      >
        <Text style={label}>
          {changed ? 'Salvar preferências' : 'Preferências salvas'}
        </Text>
      </Choice>
    </View>
  )
}

/** The four digits the shared access asks for to open her profile. */
export function PinSettings({
  person,
  pin,
  television,
  save,
}: {
  person: string
  pin: boolean
  television: boolean
  save: (command: { action: 'pin'; person: string; pin: string | null }) => void
}) {
  const [value, setValue] = useState('')
  const valid = /^\d{4}$/.test(value)
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={label}>
        PIN do perfil
      </Text>
      <Text style={body}>
        {pin
          ? 'Este perfil pede um PIN de quatro dígitos para abrir.'
          : 'Sem PIN, qualquer pessoa da Casa abre este perfil.'}
      </Text>
      <Credential
        limit={4}
        title={pin ? 'Novo PIN' : 'PIN de quatro dígitos'}
        value={value}
        change={(next) => setValue(next.replace(/\D/g, ''))}
        secret
        television={television}
      />
      <Choice
        onPress={() => {
          if (!valid) return Alert.alert('Use quatro números.')
          save({ action: 'pin', person, pin: value })
          setValue('')
        }}
      >
        <Text style={label}>{pin ? 'Trocar PIN' : 'Criar PIN'}</Text>
      </Choice>
      {pin && (
        <Choice
          quiet
          onPress={() =>
            Alert.alert('Remover o PIN?', 'O perfil abre sem PIN.', [
              { text: 'Cancelar', style: 'cancel' },
              {
                text: 'Remover',
                onPress: () => save({ action: 'pin', person, pin: null }),
              },
            ])
          }
        >
          <Text style={label}>Remover PIN</Text>
        </Choice>
      )}
    </View>
  )
}

/** The highest resolution this device plays or downloads by default. */
export function QualitySettings({
  value,
  choose,
}: {
  value: number | undefined
  choose: (value: number) => void
}) {
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={label}>
        Qualidade máxima neste aparelho
      </Text>
      <Text style={body}>
        As fontes acima dela ficam por último. Vale só para este aparelho.
      </Text>
      {value === undefined ? (
        <Text style={hint}>Lendo a qualidade…</Text>
      ) : (
        MAX_QUALITIES.map(([quality, title]) => (
          <Choice
            key={quality}
            selected={quality === value}
            onPress={() => choose(quality)}
          >
            <Text style={label}>
              {quality === value ? '✓ ' : ''}
              {title}
            </Text>
          </Choice>
        ))
      )}
    </View>
  )
}
