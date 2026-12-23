// Meu perfil and Reprodução once she authorized the change (#2961): her
// Avatar, her PIN, who sees her and her files on one page, how she plays on
// the other. The site's are `my-profile-page.tsx` and `audio-profile-page.tsx`.
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { AccountZip } from './account-zip'
import { AccountAdministration, type AccountPage } from './administration'
import { body, codeStyle } from './cinema'
import { FileTransfer } from './file-transfer'
import { ListRow, SectionTitle } from './page-parts'
import { PersonCsv } from './person-csv'
import { PlaybackSettings } from './playback-settings'
import { PLAYBACK_LABELS, SETTINGS, THEME_OPTIONS } from './settings'
import { AvatarSettings, ChoiceField, PinSettings } from './settings-screens'
import type { ThemePreference } from './viewer-theme'

export type ProfileSection = 'profile' | 'playback'

export const PROFILE_TITLES: Record<ProfileSection, string> = {
  profile: SETTINGS.profile.title,
  playback: 'Reprodução',
}

type Props = {
  data: Exclude<AccountPage, { keeper: string }>
  /** The device and the code that authorizes a change of the PIN. */
  id: string
  code: string
  origin: string
  television: boolean
  picker: (open: boolean) => void
  change: (command: Record<string, unknown>) => void
}

export function ProfileSections({
  section,
  busy,
  openPlayback,
  ...props
}: Props & {
  section: ProfileSection
  busy: boolean
  openPlayback?: () => void
}) {
  const { data, change } = props
  return (
    <View
      className="gap-section"
      style={{ pointerEvents: busy ? 'none' : 'auto' }}
      accessibilityState={{ busy }}
    >
      {section === 'playback' ? (
        <PlaybackSettings
          person={data.person}
          playback={data.playback}
          save={change}
        />
      ) : (
        <Profile {...props} openPlayback={openPlayback} />
      )}
    </View>
  )
}

function Profile({
  openPlayback,
  ...props
}: Props & { openPlayback?: () => void }) {
  const { data, origin, television, change } = props
  const { person, playback } = data
  return (
    <>
      <AvatarSettings
        person={person}
        name={data.name}
        {...(data.avatar && { avatar: data.avatar })}
        origin={origin}
        save={change}
      />
      {openPlayback && (
        <ListRow title={PROFILE_TITLES.playback} onPress={openPlayback} />
      )}
      {data.confirmPin ? (
        <ConfirmAccount {...props} />
      ) : (
        <PinSettings
          person={person}
          pin={data.pin}
          television={television}
          save={change}
        />
      )}
      <View className="gap-2">
        <SectionTitle>Aparência</SectionTitle>
        <ChoiceField
          title={PLAYBACK_LABELS.theme}
          options={THEME_OPTIONS}
          value={playback.theme ?? 'system'}
          choose={(theme) =>
            change({
              action: 'playback',
              person,
              profile: { ...playback, theme: theme as ThemePreference },
            })
          }
        />
      </View>
      <View className="gap-4">
        <SectionTitle>Privacidade</SectionTitle>
        <AccountAdministration
          person={person}
          open={data.public}
          showHistory={data.showHistory}
          save={change}
        />
      </View>
      {!data.confirmPin && <Files {...props} />}
    </>
  )
}

/** A profile the phone proved by itself still asks for the Conta before the
 * PIN and the files. */
function ConfirmAccount({ data, id, code, change }: Props) {
  return (
    <View className="gap-4">
      <Text className={label}>
        Confirmar Conta para importar, exportar CSV, usar o ZIP ou alterar o PIN
        de @{data.person}
      </Text>
      <Text className={body}>
        Na página da Casa, em Ajustes técnicos, abra Aparelhos, escolha
        Autorizar minha Conta no aparelho {id.slice(-4).toUpperCase()} e digite
        o código.
      </Text>
      <Text selectable className={codeStyle}>
        {code}
      </Text>
      <Choice onPress={() => change({ action: 'open' })}>
        <Text className={label}>Já autorizei</Text>
      </Choice>
    </View>
  )
}

function Files({ data: { person, name }, television, picker }: Props) {
  return (
    <View className="gap-4">
      <SectionTitle>Seus dados</SectionTitle>
      <FileTransfer
        key={'files-' + person}
        person={person}
        television={television}
        picker={picker}
      />
      {!television && (
        <>
          <AccountZip key={'zip-' + person} person={person} picker={picker} />
          <PersonCsv key={person} name={name} person={person} picker={picker} />
        </>
      )}
    </View>
  )
}
