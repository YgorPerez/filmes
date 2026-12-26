import { Chevron } from './mark-glyph'
import { ABOUT } from './about-words'
import {
  BackLink,
  ListRow,
  PageTitle,
  RowGroup,
  SectionTitle,
} from './page-parts'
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
import { type ReactNode, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { avatarGroups, avatarOf } from './avatars'
import {
  Choice,
  Credential,
  FieldsForm,
  dangerLabel,
  label,
  ProfileAvatar,
} from './access'
import { body, heading } from './cinema'
import { MAX_QUALITIES, SETTINGS, optionLabel } from './settings'
import type { ViewNode } from './native-refs'
import { ask } from './question'
import { toast } from './toast'
import { waitingCount } from './waiting-notices'
import { YouNotices, type YouNoticesProps } from './you-notices'

const hint = 'text-body-m text-fg-2'

/** A row of Você or of Ajustes, by what it opens; `preview`, her Perfil: her
 * face and name over the TV's Você, and a row of the phone's (#3686). */
export type MenuRow = YouRow | SettingsRow | 'preview' | 'remote' | 'connect'

type MenuRows = {
  /** What each row opens. A row with nothing to open is not drawn: Conta on
   * a TV (#2102), Importar histórico on a phone. */
  rows: Partial<Record<MenuRow, () => void>>
  /** The row she came back from. */
  focus?: MenuRow
}

/** Você's rows, with the two ends of the remote after Ler QR: the phone's
 * Controlar TV (#3037), where the TV's code is typed, and the TV's Conectar
 * celular (#3424), which shows it; and her Perfil. They are not in `YOU_ROWS`,
 * which the site loads. */
const APP_ROWS = YOU_ROWS.flatMap<{ id: MenuRow; label: string }>((row) =>
  row.id === 'scan'
    ? [
        row,
        { id: 'remote', label: 'Controlar TV' },
        { id: 'connect', label: 'Conectar celular' },
      ]
    : row.id === 'settings'
      ? [row, { id: 'preview', label: 'Seu Perfil' }]
      : [row],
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

/** Você (#2972): who is watching, then one row for each of her pages and the
 * ways out of the profile. */
export function YouMenuPage({
  faces,
  name,
  avatar,
  rows,
  focus,
  back,
  waiting,
  notice,
  lead,
  version,
  children,
}: MenuRows & {
  /** The phone's (#3686): the faces of the Casa, in the place of hers. */
  faces?: ReactNode
  name?: string
  /** Her face over the menu (#1951): her Avatar, or her initial. */
  avatar?: ReactNode
  /** None on the phone's tab, whose bar is the way out. */
  back?: () => void
  /** What waits for her on the TV, over everything else (#3425). */
  waiting?: YouNoticesProps
  /** Over the rows: an update that waits. */
  notice?: ReactNode
  /** Over the rows on the phone, under what waits: Para ver (#3684). */
  lead?: ReactNode
  /** The running version, beside Sobre o Finder (#2945). */
  version?: string
  /** The phone's Sair do perfil: an action, not a page. */
  children?: ReactNode
}) {
  const { shown, start } = rowsOf(
    faces ? APP_ROWS : APP_ROWS.filter(({ id }) => id !== 'preview'),
    { rows, focus },
  )
  const first = useRef<ViewNode>(null)
  // With something waiting the TV opens on it: on the first row, the page
  // could scroll past it. One that comes later does not take the remote.
  const [opens] = useState(
    () => !focus && !!waiting && waitingCount(waiting.shown) > 0,
  )
  const prefers = opens ? undefined : start
  const title = <PageTitle>{name ?? SETTINGS.menu}</PageTitle>
  return (
    <>
      {back && <BackLink label="Início" preferred={!start} onPress={back} />}
      {faces ? (
        <View className="gap-4">{faces}</View>
      ) : rows.preview ? (
        <Button
          ref={start === 'preview' ? first : undefined}
          variant="quiet"
          focusable
          hasTVPreferredFocus={prefers === 'preview'}
          accessibilityLabel={`${name}, seu Perfil`}
          onPress={rows.preview}
        >
          <View className="flex-row items-center gap-4 pr-2">
            {avatar}
            {/* The page's title, not a button's words. */}
            <TextClassContext value={undefined}>
              <View className="flex-1">{title}</View>
            </TextClassContext>
            <Chevron to="right" />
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
        {waiting && (
          <YouNotices {...waiting} opens={opens} top={!focus} start={first} />
        )}
        {notice}
        {lead}
        <RowGroup>
          {shown.map(({ id, label: words, open }) => (
            <ListRow
              key={id}
              ref={id === start ? first : undefined}
              title={words}
              aside={
                id === 'about' && version ? ABOUT.version(version) : undefined
              }
              preferred={id === prefers}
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

/** A choice of a list: its name and what it is now, and the list in a sheet. */
export function ChoiceField({
  title,
  options,
  value,
  choose,
}: {
  title: string
  options: readonly (readonly [string, string])[]
  value: string
  choose: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const current = optionLabel(options, value)
  return (
    <>
      <Choice
        accessibilityLabel={title + ', ' + current + ', escolher'}
        onPress={() => setOpen(true)}
      >
        <View className="flex-row items-center gap-3 self-stretch">
          <View style={{ flex: 1 }}>
            <Text className={hint}>{title}</Text>
            <Text className={label}>{current}</Text>
          </View>
          <Chevron to="down" />
        </View>
      </Choice>
      {open && (
        <Picker title={title} close={() => setOpen(false)}>
          {options.map(([id, text]) => (
            <Choice
              key={id}
              selected={id === value}
              preferred={id === value}
              onPress={() => {
                setOpen(false)
                if (id !== value) choose(id)
              }}
            >
              <Text className={label}>
                {id === value ? '✓ ' : ''}
                {text}
              </Text>
            </Choice>
          ))}
        </Picker>
      )}
    </>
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
      <SectionTitle>PIN do perfil</SectionTitle>
      <Text className={body}>
        {pin ? SETTINGS.withPin : SETTINGS.withoutPin}
      </Text>
      <Text className={hint}>{SETTINGS.pinAccess}</Text>
      <FieldsForm
        submit={
          <Choice
            onPress={() => {
              if (!valid) return toast('Use quatro números.')
              save({ action: 'pin', person, pin: value })
              setValue('')
            }}
          >
            <Text className={label}>{pin ? 'Trocar PIN' : 'Criar PIN'}</Text>
          </Choice>
        }
      >
        <Credential
          limit={4}
          title={pin ? 'Novo PIN' : 'PIN de quatro dígitos'}
          value={value}
          change={(next) => setValue(next.replace(/\D/g, ''))}
          secret
          named
          television={television}
        />
      </FieldsForm>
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
