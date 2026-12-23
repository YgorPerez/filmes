import { Text } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { DownloadAction, DownloadDestination } from './downloads'
import { BackLink, PageTitle } from './page-parts'
import { HOUSEHOLD } from './story-household'
import { framed, framedLight, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { downloads } from './story-titles'

// Downloads on the phone and the TV (#2723): the room on this device, the
// download preferences and each profile's titles, one under a PIN, as
// `downloads-screen.tsx` draws them. Outside her shell: it opens
// offline too, so the phone gives the way back on the page (#2885).

export default {
  title: 'Screens/Downloads',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Downloads({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television}>
      {!television && <BackLink label="Você" onPress={press} />}
      <PageTitle>Downloads</PageTitle>
      <DownloadDestination client={downloads} television={television} />
      <DownloadAction
        client={downloads}
        mode="edit"
        title="Preferências de download"
      />
      <Text className={body}>
        Escolha um perfil para assistir sem internet.
      </Text>
      {HOUSEHOLD.slice(0, 3).map(({ person, name, locked }) => (
        <Choice key={person} onPress={press}>
          <Text className={label}>
            {name}
            {locked ? ' · PIN' : ''}
          </Text>
        </Choice>
      ))}
      <Choice onPress={press}>
        <Text className={label}>Abrir catálogo online</Text>
      </Choice>
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Downloads television={false} />,
}

/** The light theme (#2885): the page, its words and its choices. */
export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: () => <Downloads television={false} />,
}

export const TV = { ...tv, render: () => <Downloads television /> }
