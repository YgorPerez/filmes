// Editar perfil and Reprodução (#2961): her Avatar and who sees her on one page,
// with her PIN and her files once her Conta authorized them, and how she plays
// on the other. The site's are `my-profile-page.tsx` and `audio-profile-page.tsx`.
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { label } from './access'
import { AccountZip } from './account-zip'
import { AccountAdministration, type AccountPage } from './administration'
import { FileTransfer } from './file-transfer'
import { ListRow, SectionTitle } from './page-parts'
import { PersonCsv } from './person-csv'
import { PlaybackSettings } from './playback-settings'
import {
  PLAYBACK_LABELS,
  SETTINGS,
  THEME_OPTIONS,
  MAIN_NAME_OPTIONS,
  SECOND_NAME_OPTIONS,
  TITLE_NAMES,
  playbackToSave,
} from './settings'
import { AvatarSettings, ChoiceField, PinSettings } from './settings-screens'
import type { ThemePreference } from './viewer-theme'

export type ProfileSection = 'profile' | 'playback'

export const PROFILE_TITLES: Record<ProfileSection, string> = {
  profile: SETTINGS.profile.title,
  playback: 'Reprodução',
}

type Props = {
  data: Exclude<AccountPage, { keeper: string }>
  /** How she proves her Conta before a change of the PIN. */
  confirm: ReactNode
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
      // Always a view of its own: one that came and went with `busy` would
      // take what it holds off the window, and with it the TV's focus and
      // Personalizar's open page (#3369).
      collapsable={false}
      style={{ pointerEvents: busy ? 'none' : 'auto' }}
      accessibilityState={{ busy }}
    >
      {section === 'playback' ? (
        <PlaybackSettings
          person={data.person}
          playback={data.playback}
          television={props.television}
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
  const { main = 'brazilian', second = 'automatic' } = data.titleNames ?? {}
  const saveNames = (titleNames: NonNullable<typeof data.titleNames>) =>
    change({ action: 'titleNames', person, titleNames })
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
              profile: playbackToSave({
                ...playback,
                theme: theme as ThemePreference,
              }),
            })
          }
        />
      </View>
      <View className="gap-2">
        <SectionTitle>{TITLE_NAMES.title}</SectionTitle>
        <Text className="text-body-m text-fg-2">{TITLE_NAMES.lead}</Text>
        <ChoiceField
          title={TITLE_NAMES.main}
          options={MAIN_NAME_OPTIONS}
          value={main}
          choose={(value) => saveNames({ main: value, second })}
        />
        <ChoiceField
          title={TITLE_NAMES.second}
          options={SECOND_NAME_OPTIONS}
          value={second}
          choose={(value) => saveNames({ main, second: value })}
        />
      </View>
      {data.public !== null && (
        <View className="gap-4">
          <SectionTitle>Privacidade</SectionTitle>
          <AccountAdministration
            person={person}
            open={data.public}
            showHistory={data.showHistory}
            save={change}
          />
        </View>
      )}
      {!data.confirmPin && <Files {...props} />}
    </>
  )
}

/** A profile opened in its Casa, or proved by the phone alone, still asks for
 * the Conta before the PIN and the files. */
function ConfirmAccount({ data, confirm }: Props) {
  return (
    <View className="gap-4">
      <Text className={label}>
        O PIN e os dados de @{data.person} (importar, CSV e ZIP) só abrem com a
        Conta de quem é dono do perfil, ou de quem cuida dele.
      </Text>
      {confirm}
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
