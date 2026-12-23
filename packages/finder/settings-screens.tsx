import { ABOUT } from './about-words'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { Dialog, DialogContent } from './ui/dialog'
import { Switch } from './ui/switch'
import { type ReactNode, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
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
import { ask } from './question'
import { toast } from './toast'

const hint = 'text-body-m text-fg-2'

type MenuEntry = { title: string; lead?: string }

/** Você's rows, in the site's groups and order (`you-landing.tsx`, #2808). */
const MENU = {
  'Seu gosto': {
    taste: { title: 'Meu gosto' },
    import: { title: 'Importar histórico' },
  },
  'Seu registro': {
    history: { title: 'Histórico' },
    lists: { title: 'Listas' },
    stats: { title: 'Estatísticas' },
    review: { title: 'Retrospectiva' },
    preview: { title: 'Como os outros me veem' },
    friends: { title: 'Amigos' },
  },
  'Conta e aparelhos': {
    profile: SETTINGS.profile,
    device: SETTINGS.device,
    household: SETTINGS.household,
    account: SETTINGS.account,
    site: { title: 'No celular' },
    about: { title: ABOUT.title },
  },
} as const

type Groups = typeof MENU
/** A row of Você, by what it opens. */
export type MenuRow = {
  [Group in keyof Groups]: keyof Groups[Group]
}[keyof Groups]

/** Você: what she can open here, by group, then the ways out of the profile. */
export function SettingsMenu({
  name,
  avatar,
  rows,
  focus,
  back,
  notice,
  version,
  children,
}: {
  name?: string
  /** Her face over the menu (#1951): her Avatar, or her initial. */
  avatar?: ReactNode
  /** What each row opens. A row with nothing to open is not drawn: Sua
   * Conta on a TV (#2102), Importar on a phone. */
  rows: Partial<Record<MenuRow, () => void>>
  /** The row she came back from. */
  focus?: MenuRow
  back: () => void
  /** Over the rows: an update that waits. */
  notice?: ReactNode
  /** The running version, beside Sobre o Finder (#2945). */
  version?: string
  /** Trocar perfil and Sair do perfil: actions, not pages. */
  children?: ReactNode
}) {
  const groups = Object.entries(MENU).flatMap(([title, entries]) => {
    const shown = (Object.entries(entries) as [MenuRow, MenuEntry][]).flatMap(
      ([row, entry]) => {
        const open = rows[row]
        return open ? [{ row, entry, open }] : []
      },
    )
    return shown.length ? [{ title, shown }] : []
  })
  const start = focus && rows[focus] ? focus : groups[0]?.shown[0]?.row
  return (
    <>
      <BackLink preferred={!start} onPress={back} />
      <View className="flex-row items-center gap-4">
        {avatar}
        <View className="shrink">
          <PageTitle>{name ?? SETTINGS.menu}</PageTitle>
        </View>
      </View>
      {/* Over the 16 the page keeps between its parts. */}
      <View className="mt-4 gap-section">
        {notice}
        {groups.map(({ title, shown }) => (
          <View key={title} className="gap-2">
            <SectionTitle>{title}</SectionTitle>
            {shown.map(({ row, entry, open }) => (
              <ListRow
                key={row}
                title={entry.title}
                detail={entry.lead}
                aside={
                  row === 'about' && version
                    ? ABOUT.version(version)
                    : undefined
                }
                preferred={row === start}
                onPress={open}
              />
            ))}
          </View>
        ))}
        {children && <View className="gap-2">{children}</View>}
      </View>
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
  // React Native Reusables' Dialog (#2748): a press in the room behind
  // closes it, as any menu (#2712), and so do Back and Fechar.
  return (
    <Dialog open onOpenChange={(open) => open || close()}>
      <DialogContent
        side="bottom"
        overlayClassName="bg-scrim opacity-100"
        className="max-h-[90%] max-w-[620px] self-center p-4"
      >
        <View className="flex-row items-center gap-3">
          <Text accessibilityRole="header" className={label + ' flex-1'}>
            {title}
          </Text>
          <Choice quiet onPress={close}>
            <Text className="text-title-s text-brand-ink">Fechar</Text>
          </Choice>
        </View>
        <ScrollView
          className="m-[-3px]"
          contentContainerClassName="gap-2 p-[3px] pb-4"
        >
          {children}
        </ScrollView>
      </DialogContent>
    </Dialog>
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
            <View className="flex-row items-center gap-3 self-stretch">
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
  return (
    <Choice quiet accessibilityLabel={title} checked={on} onPress={toggle}>
      <View
        importantForAccessibility="no-hide-descendants"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          pointerEvents: 'none',
        }}
      >
        <Text style={{ flex: 1 }} className={label}>
          {title}
        </Text>
        <Switch
          accessible={false}
          focusable={false}
          checked={on}
          onCheckedChange={toggle}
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
          if (!valid) return toast('Use quatro números.')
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
            ask({
              title: 'Remover o PIN?',
              text: SETTINGS.withoutPin,
              answers: [
                {
                  text: 'Remover',
                  danger: true,
                  onPress: () => save({ action: 'pin', person, pin: null }),
                },
              ],
            })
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
