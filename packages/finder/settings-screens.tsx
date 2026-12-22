import { type ReactNode, useState } from 'react'
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native'
import { avatarGroups, avatarOf } from './avatars'
import { Choice, Credential, dangerLabel, label, ProfileAvatar } from './access'
import { body, heading } from './cinema'
import {
  MAX_QUALITIES,
  PLAYBACK_CHOICES,
  PLAYBACK_SWITCHES,
  SETTINGS,
  optionLabel,
  type PlaybackPreferences,
} from './settings'
import { useColors } from './palette'
import { theme } from './theme'

const hint = 'text-body-m text-fg-2'

/** The same scopes as the web, with a separate personal sign-in on phones. */
export function SettingsMenu({
  restore,
  name,
  avatar,
  profile,
  account,
  device,
  household,
  children,
}: {
  restore?: 'account' | 'device' | 'shortcut'
  name?: string
  /** Her face over the menu (#1951): her Avatar, or her initial. */
  avatar?: ReactNode
  profile: () => void
  /** Sua Conta, on a phone only (#2102). */
  account?: () => void
  device: () => void
  household?: () => void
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
        [SETTINGS.device, device] as const,
        ...(household ? [[SETTINGS.household, household] as const] : []),
        ...(account ? [[SETTINGS.account, account] as const] : []),
      ].map(([area, go]) => (
        <Choice
          key={area.title}
          preferred={
            restore === 'account'
              ? area === SETTINGS.account
              : restore === 'device'
                ? area === SETTINGS.device
                : !restore && area === SETTINGS.profile
          }
          onPress={go}
        >
          <Text className={label}>{area.title}</Text>
          <Text className={hint}>{area.lead}</Text>
        </Choice>
      ))}
      {children}
    </>
  )
}

function Picker({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.scrim,
          justifyContent: 'flex-end',
          alignItems: 'center',
        }}
      >
        {/* A press in the room behind closes it, as any menu (#2712). */}
        <Pressable
          accessible={false}
          focusable={false}
          className="absolute inset-0"
          onPress={close}
        />
        <View
          className="bg-raised"
          style={{
            width: '100%',
            maxWidth: 620,
            maxHeight: '90%',
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg,
            padding: 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text
              accessibilityRole="header"
              className={label}
              style={{ flex: 1 }}
            >
              {title}
            </Text>
            <Choice quiet onPress={close}>
              <Text className="text-title-s text-brand-ink">Fechar</Text>
            </Choice>
          </View>
          <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 16 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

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
  const [choice, setChoice] = useState<(typeof PLAYBACK_CHOICES)[number]>()
  const close = () => setChoice(undefined)
  const update = (patch: Partial<PlaybackPreferences>) =>
    save({ action: 'playback', person, profile: { ...playback, ...patch } })
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" className={label}>
        Tema, áudio e legendas
      </Text>
      {PLAYBACK_CHOICES.map((item) => {
        const [field, title, options] = item
        const value = optionLabel(options, playback[field] ?? 'system')
        return (
          <Choice
            key={field}
            accessibilityLabel={title + ', ' + value + ', escolher'}
            onPress={() => setChoice(item)}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
            >
              <View style={{ flex: 1 }}>
                <Text className={hint}>{title}</Text>
                <Text className={label}>{value}</Text>
              </View>
              <Text accessible={false} className={label}>
                ⌄
              </Text>
            </View>
          </Choice>
        )
      })}
      {choice && (
        <Picker title={choice[1]} close={close}>
          {choice[2].map(([value, title]) => {
            const selected = (playback[choice[0]] ?? 'system') === value
            return (
              <Choice
                key={value}
                selected={selected}
                preferred={selected}
                onPress={() => {
                  close()
                  if (!selected) update({ [choice[0]]: value })
                }}
              >
                <Text className={label}>
                  {selected ? '✓ ' : ''}
                  {title}
                </Text>
              </Choice>
            )
          })}
        </Picker>
      )}
      {PLAYBACK_SWITCHES.map(([field, title]) => (
        <PreferenceSwitch
          key={field}
          title={title}
          on={playback[field]}
          toggle={() => update({ [field]: !playback[field] })}
        />
      ))}
    </View>
  )
}

export function PreferenceSwitch({
  title,
  on,
  toggle,
}: {
  title: string
  on: boolean
  toggle: () => void
}) {
  const color = useColors()
  return (
    <Choice quiet accessibilityLabel={title} checked={on} onPress={toggle}>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <Text style={{ flex: 1 }} className={label}>
          {title}
        </Text>
        <Switch
          accessible={false}
          focusable={false}
          value={on}
          trackColor={{ true: color.brand, false: color.lineStrong }}
          thumbColor={color.fg}
        />
      </View>
    </Choice>
  )
}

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
  const [open, setOpen] = useState(false)
  const current = avatarOf(avatar)?.id ?? null
  const tile = (id: string | null, title: string, face: ReactNode) => (
    <Choice
      key={id ?? ''}
      width={94}
      card
      selected={current === id}
      accessibilityLabel={title + (current === id ? ', escolhido' : '')}
      onPress={() => {
        setOpen(false)
        if (current !== id) save({ action: 'avatar', person, avatar: id })
      }}
    >
      {face}
      <Text numberOfLines={1} className={hint + ' text-center'}>
        {current === id ? '✓ ' : ''}
        {title}
      </Text>
    </Choice>
  )
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <ProfileAvatar
          origin={origin}
          size={76}
          profile={{
            name,
            ...(current && { avatar: { initial: '', id: current } }),
          }}
        />
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          <Text accessibilityRole="header" className={heading}>
            {name}
          </Text>
          <Choice quiet onPress={() => setOpen(true)}>
            <Text className="text-title-s text-brand-ink">Trocar avatar</Text>
          </Choice>
        </View>
      </View>
      {open && (
        <Picker title="Trocar avatar" close={() => setOpen(false)}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {tile(
              null,
              'Só a inicial',
              <ProfileAvatar profile={{ name }} size={60} origin={origin} />,
            )}
          </View>
          {avatarGroups().map(({ group, title, avatars }) => (
            <View key={group} style={{ gap: 8 }}>
              <Text className={hint}>{title}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {avatars.map(({ id, name }) =>
                  tile(
                    id,
                    name,
                    <ProfileAvatar
                      profile={{ name, avatar: { initial: '', id } }}
                      size={60}
                      origin={origin}
                    />,
                  ),
                )}
              </View>
            </View>
          ))}
        </Picker>
      )}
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
          : SETTINGS.withoutPin}
      </Text>
      <Text className={hint}>{SETTINGS.pinAccess}</Text>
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
          danger
          onPress={() =>
            Alert.alert('Remover o PIN?', SETTINGS.withoutPin, [
              { text: 'Cancelar', style: 'cancel' },
              {
                text: 'Remover',
                onPress: () => save({ action: 'pin', person, pin: null }),
              },
            ])
          }
        >
          <Text className={dangerLabel}>Remover PIN</Text>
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
        <Text className={hint}>Lendo a qualidade…</Text>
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
