import { ABOUT } from './about-words'
import { BackLink, ListRow, PageTitle, RowGroup } from './page-parts'
import { Button } from './ui/button'
import { TextClassContext } from './ui/text'
import {
  SETTINGS_ROWS,
  YOU_ROWS,
  type SettingsRow,
  type YouRow,
} from './you-words'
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

/** A row of Você or of Ajustes, by what it opens; `preview`, her face and
 * name over Você, which open her Perfil. */
export type MenuRow = YouRow | SettingsRow | 'preview' | 'remote'

type MenuRows = {
  /** What each row opens. A row with nothing to open is not drawn: Conta on
   * a TV (#2102), Importar histórico on a phone. */
  rows: Partial<Record<MenuRow, () => void>>
  /** The row she came back from. */
  focus?: MenuRow
}

/** Você's rows, with the phone's Controlar TV (#3037) after Ler QR: where
 * the TV's code is typed. It is not in `YOU_ROWS`, which the site loads. */
const APP_ROWS = YOU_ROWS.flatMap<{ id: MenuRow; label: string }>((row) =>
  row.id === 'scan' ? [row, { id: 'remote', label: 'Controlar TV' }] : [row],
)

/** The rows of a menu that open something; the TV starts on the one she
 * came back from, or on the first. */
function rowsOf(
  menu: readonly { id: MenuRow; label: string }[],
  { rows, focus }: MenuRows,
) {
  const shown = menu.flatMap((row) => {
    const open = rows[row.id]
    return open ? [{ ...row, open }] : []
  })
  return { shown, start: focus && rows[focus] ? focus : shown[0]?.id }
}

/** Você (#2972): her face and name, which open her Perfil, then one row for
 * each of her pages and the ways out of the profile. */
export function YouMenuPage({
  name,
  avatar,
  rows,
  focus,
  back,
  notice,
  version,
  children,
}: MenuRows & {
  name?: string
  /** Her face over the menu (#1951): her Avatar, or her initial. */
  avatar?: ReactNode
  /** None on the phone's tab, whose bar is the way out. */
  back?: () => void
  /** Over the rows: an update that waits. */
  notice?: ReactNode
  /** The running version, beside Sobre o Finder (#2945). */
  version?: string
  /** Trocar perfil and Sair do perfil: actions, not pages. */
  children?: ReactNode
}) {
  const { shown, start } = rowsOf(APP_ROWS, { rows, focus })
  const title = <PageTitle>{name ?? SETTINGS.menu}</PageTitle>
  return (
    <>
      {back && <BackLink preferred={!start} onPress={back} />}
      {rows.preview ? (
        <Button
          variant="quiet"
          focusable
          hasTVPreferredFocus={start === 'preview'}
          accessibilityLabel={`${name}, seu Perfil`}
          onPress={rows.preview}
        >
          <View className="flex-row items-center gap-4 pr-2">
            {avatar}
            {/* The page's title, not a button's words. */}
            <TextClassContext value={undefined}>
              <View className="flex-1">{title}</View>
            </TextClassContext>
            <Text accessible={false} className="text-title-m text-fg-2">
              ›
            </Text>
          </View>
        </Button>
      ) : (
        <View className="flex-row items-center gap-4">
          {avatar}
          <View className="shrink">{title}</View>
        </View>
      )}
      {/* Over the 16 the page keeps between its parts. */}
      <View className="mt-4 gap-section">
        {notice}
        <RowGroup>
          {shown.map(({ id, label: words, open }) => (
            <ListRow
              key={id}
              title={words}
              aside={
                id === 'about' && version ? ABOUT.version(version) : undefined
              }
              preferred={id === start}
              onPress={open}
            />
          ))}
        </RowGroup>
        {children && <View className="flex-row gap-2">{children}</View>}
      </View>
    </>
  )
}

/** Ajustes (#2972), under Você. */
export function SettingsPage({
  rows,
  focus,
  back,
}: MenuRows & { back: () => void }) {
  const { shown, start } = rowsOf(SETTINGS_ROWS, { rows, focus })
  return (
    <>
      <BackLink label="Você" preferred={!start} onPress={back} />
      <PageTitle>Ajustes</PageTitle>
      <View className="mt-2">
        <RowGroup>
          {shown.map(({ id, label: words, open }) => (
            <ListRow
              key={id}
              title={words}
              preferred={id === start}
              onPress={open}
            />
          ))}
        </RowGroup>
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
