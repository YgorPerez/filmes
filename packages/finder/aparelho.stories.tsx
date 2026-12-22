import { Text } from 'react-native'
import { Choice, label } from './access'
import { body, heading } from './cinema'
import { Disconnect } from './disconnect'
import { SETTINGS } from './settings'
import { QualitySettings } from './settings-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// Este aparelho on the phone and the TV (#2723): the highest quality it
// plays, Downloads, and Sair deste aparelho. Missing here: the device's
// name and its rename, and the Cache automático, which `index.tsx` draws
// with DeviceName and StorageSettings, both its own and not exported.

export default {
  title: 'Screens/Aparelho',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Aparelho({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you" center>
      <Text accessibilityRole="header" className={heading}>
        {SETTINGS.device.title}
      </Text>
      <Text className={body}>{SETTINGS.device.lead}</Text>
      <QualitySettings value={1080} choose={press} />
      <Choice onPress={press}>
        <Text className={label}>Downloads</Text>
      </Choice>
      <Disconnect
        person="ana"
        television={television}
        disconnect={press}
        network={async () => ({ pending: false })}
      />
      <Choice quiet onPress={press}>
        <Text className={label}>Voltar</Text>
      </Choice>
      <Choice quiet onPress={press}>
        <Text className={body}>Versões e atualizações</Text>
      </Choice>
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Aparelho television={false} />,
}

export const TV = { ...tv, render: () => <Aparelho television /> }
