// Sobre o Finder (#2945): the version, its update, the news and the legal
// pages; and the notice Você shows while an update waits.
import {
  type ComponentProps,
  memo,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useState,
} from 'react'
import { View } from 'react-native'
import {
  Legal,
  News,
  TestVersions,
  TvGuideRow,
  UpdateNotice,
  VersionCard,
} from './about-parts'
import { ABOUT, type UpdateState } from './about-words'
import { device, openWeb } from './app-device'
import { type Screen } from './app-screens'
import {
  applyUpdate,
  checkForUpdate,
  chooseTest,
  useAppUpdate,
} from './app-update'
import { Brand } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { YouMenuPage } from './settings-screens'
import { TV_GUIDE_PATH } from './tv-guide'
import { type Pages } from './use-app'

function useApply() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  function update() {
    setBusy(true)
    setMessage(undefined)
    void applyUpdate()
      .then(setMessage)
      .catch(() => setMessage('Não foi possível atualizar. Tente de novo.'))
      .finally(() => setBusy(false))
  }
  return { busy, message, update }
}

/** Você's menu, with the version in its row and, only while an update waits,
 * the notice over the rows. */
export function YouMenu(props: ComponentProps<typeof YouMenuPage>) {
  const { ready, version } = useAppUpdate()
  const apply = useApply()
  return (
    <YouMenuPage
      {...props}
      version={version}
      notice={ready && <UpdateNotice {...apply} />}
    />
  )
}

function Version({ logo }: { logo?: ReactNode }) {
  const { version, build, test, ready } = useAppUpdate()
  const [asked, setAsked] = useState<UpdateState>('checking')
  const apply = useApply()
  function follow(check: Promise<void>) {
    return check.then(
      () => setAsked('current'),
      () => setAsked('failed'),
    )
  }
  const ask = useEffectEvent(() => void follow(checkForUpdate()))
  useEffect(() => ask(), [])
  return (
    <View className="gap-group">
      <VersionCard
        {...apply}
        logo={logo}
        version={version}
        build={build}
        state={ready ? 'ready' : asked}
        check={() => {
          setAsked('checking')
          void follow(checkForUpdate())
        }}
      />
      {test !== undefined && (
        <TestVersions
          on={test}
          toggle={() => {
            setAsked('checking')
            void follow(chooseTest(!test))
          }}
        />
      )}
    </View>
  )
}

/** Sobre o Finder, from Você or from a page before her profile. */
export const AboutPage = memo(function AboutPage({
  back,
  phone,
  screen,
}: Pages['about'] & { screen: Extract<Screen, { kind: 'about' }> }) {
  return (
    <>
      <BackLink
        label={screen.back.kind === 'menu' ? 'Você' : undefined}
        onPress={back}
      />
      <PageTitle>{ABOUT.title}</PageTitle>
      {/* Over the 16 the page keeps between its parts. */}
      <View className="mt-4 gap-section">
        <Version logo={phone && <Brand />} />
        <News />
        {!device.television && (
          <TvGuideRow open={() => openWeb(TV_GUIDE_PATH)} />
        )}
        <Legal
          origin={device.origin}
          open={device.television ? undefined : openWeb}
        />
      </View>
    </>
  )
})
