// Sobre o Finder (#2945): the version, its update, the news and the legal
// pages; and the notice Você shows while an update waits.
import {
  type ComponentProps,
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
  UpdateNotice,
  VersionCard,
} from './about-parts'
import { ABOUT, type UpdateState } from './about-words'
import { device } from './app-device'
import { type Screen } from './app-screens'
import {
  applyUpdate,
  checkForUpdate,
  chooseTest,
  useAppUpdate,
} from './app-update'
import { Brand } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { SettingsMenu } from './settings-screens'
import { toast } from './toast'
import { type App } from './use-app'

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
export function YouMenu(props: ComponentProps<typeof SettingsMenu>) {
  const { ready, version } = useAppUpdate()
  const apply = useApply()
  return (
    <SettingsMenu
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
export function aboutPage(
  app: App,
  screen: Extract<Screen, { kind: 'about' }>,
) {
  return (
    <>
      <BackLink
        label={screen.back.kind === 'menu' ? 'Você' : undefined}
        onPress={app.back}
      />
      <PageTitle>{ABOUT.title}</PageTitle>
      {/* Over the 16 the page keeps between its parts. */}
      <View className="mt-4 gap-section">
        <Version logo={app.phone && <Brand />} />
        <News />
        <Legal
          origin={device.origin}
          open={
            device.television
              ? undefined
              : (path) =>
                  void device
                    .call('navegador', JSON.stringify({ path }))
                    .catch(() => toast('Não foi possível abrir o navegador.'))
          }
        />
      </View>
    </>
  )
}
