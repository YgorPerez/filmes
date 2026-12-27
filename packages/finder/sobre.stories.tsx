import { View } from 'react-native'
import {
  Legal,
  News,
  TestVersions,
  TvGuideRow,
  VersionCard,
} from './about-parts'
import { ABOUT, type UpdateState } from './about-words'
import { Brand } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { framed, framedLight, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ORIGIN } from './story-you'

// Sobre o Finder on the phone and the TV (#2945): up to date, and with an
// update waiting. The page itself (`about-screen.tsx`) reads the device.

export default {
  title: 'Screens/Sobre',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Sobre({
  television,
  state,
  message,
}: {
  television: boolean
  state: UpdateState
  message?: string
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <BackLink label="Você" onPress={press} />
      <PageTitle>{ABOUT.title}</PageTitle>
      <View className="mt-4 gap-section">
        <View className="gap-group">
          <VersionCard
            logo={!television && <Brand />}
            version="1.2.0"
            build="1106 · 4f1c9a2e"
            state={state}
            message={message}
            check={press}
            update={press}
          />
          <TestVersions on={false} toggle={press} />
        </View>
        <News />
        {!television && <TvGuideRow open={press} />}
        <Legal origin={ORIGIN} open={television ? undefined : press} />
      </View>
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Sobre television={false} state="current" />,
}

export const PhoneUpdateReady = {
  ...phone,
  render: () => <Sobre television={false} state="ready" />,
}

export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: () => <Sobre television={false} state="failed" />,
}

export const TV = {
  ...tv,
  render: () => <Sobre television state="current" />,
}

export const TVUpdateReady = {
  ...tv,
  render: () => <Sobre television state="ready" />,
}
