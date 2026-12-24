import { type ReactNode, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { avatarGroups, avatarOf } from './avatars'
import { Choice, Credential, label, ProfileAvatar } from './access'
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
  avatar,
  profile,
  account,
  device,
  children,
}: {
  name?: string
  /** Her face over the menu (#1951): her Avatar, or her initial. */
  avatar?: ReactNode
  profile: () => void
  /** Sua Conta, on a phone only (#2102). */
  account?: () => void
  device: () => void
  children?: ReactNode
}) {
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        {avatar}
        <Text
          accessibilityRole="header"
          className={heading}
          style={{ flexShrink: 1 }}
        >
          {name ?? SETTINGS.menu}
        </Text>
      </View>
      {[
        [SETTINGS.profile, profile] as const,
        ...(account ? [[SETTINGS.account, account] as const] : []),
        [SETTINGS.device, device] as const,
      ].map(([area, go], index) => (
        <Choice key={area.title} preferred={index === 0} onPress={go}>
          <Text className={label}>{area.title}</Text>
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
      <Text accessibilityRole="header" className={label}>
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
          <Text className={label}>{optionLabel(options, draft[field])}</Text>
        </Choice>
      ))}
      {PLAYBACK_SWITCHES.map(([field, title]) => (
        <Choice
          key={field}
          selected={draft[field]}
          onPress={() => setDraft({ ...draft, [field]: !draft[field] })}
        >
          <Text className={label}>
            {title} · {draft[field] ? 'Ligado' : 'Desligado'}
          </Text>
        </Choice>
      ))}
      <Choice
        primary
        onPress={() => save({ action: 'playback', person, profile: draft })}
      >
        <Text className={label}>
          {changed ? 'Salvar preferências' : 'Preferências salvas'}
        </Text>
      </Choice>
    </View>
  )
}

/** Her Avatar (#1951): her initial first, then each group of the gallery.
 * A tap (OK on the remote) saves it, as the other choices of a page do. */
export function AvatarSettings({
  person,
  name,
  avatar,
  origin,
  save,
}: {
  person: string
  name: string
  avatar?: string
  /** The app's address, where the Avatars' PNGs are. */
  origin: string
  save: (command: {
    action: 'avatar'
    person: string
    avatar: string | null
  }) => void
}) {
  const current = avatarOf(avatar)?.id ?? null
  const tile = (id: string | null, title: string, face: ReactNode) => (
    <Choice
      key={id ?? ''}
      width={112}
      selected={current === id}
      accessibilityLabel={title + (current === id ? ', escolhido' : '')}
      onPress={() =>
        current !== id && save({ action: 'avatar', person, avatar: id })
      }
    >
      {face}
      <Text numberOfLines={1} style={{ ...hint, textAlign: 'center' }}>
        {current === id ? '✓ ' : ''}
        {title}
      </Text>
    </Choice>
  )
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" className={label}>
        Avatar
      </Text>
      <Text className={body}>
        Aparece em “Quem está assistindo?” e no menu, no celular, na TV e no
        navegador.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {tile(
          null,
          'Só a inicial',
          <ProfileAvatar profile={{ name }} size={72} origin={origin} />,
        )}
      </View>
      {avatarGroups().map(({ group, title, avatars }) => (
        <View key={group} style={{ gap: 8 }}>
          <Text style={hint}>{title}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {avatars.map(({ id, name }) =>
              tile(
                id,
                name,
                <ProfileAvatar
                  profile={{ name, avatar: { initial: '', id } }}
                  size={72}
                  origin={origin}
                />,
              ),
            )}
          </View>
        </View>
      ))}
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
      <Text accessibilityRole="header" className={label}>
        PIN do perfil
      </Text>
      <Text className={body}>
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
        <Text className={label}>{pin ? 'Trocar PIN' : 'Criar PIN'}</Text>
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
          <Text className={label}>Remover PIN</Text>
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
      <Text accessibilityRole="header" className={label}>
        Qualidade máxima neste aparelho
      </Text>
      <Text className={body}>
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
            <Text className={label}>
              {quality === value ? '✓ ' : ''}
              {title}
            </Text>
          </Choice>
        ))
      )}
    </View>
  )
}
