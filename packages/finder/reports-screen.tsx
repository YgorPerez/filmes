// Relatórios de falha (#2930): the switch of the profile in use, in Ajustes.
import { PinPrompt } from './access'
import { client, device, home, openWeb } from './app-device'
import { type Menu, type Screen, type ShelfScreen } from './app-screens'
import { FailureReportsScreen } from './failure-notice'
import { type App } from './use-app'

/** The page of `person`, as Ajustes read her profile now. */
export function reportsOf(person: string, menu: Menu): Screen {
  const profile = menu.home.profiles.find((p) => p.person === person)
  return profile ? { kind: 'reports', profile, menu } : menu
}

/** From the strip on the phone's Início, with Ajustes behind it. */
export function seeReports(app: Pick<App, 'open'>, back: ShelfScreen) {
  void app.open(
    async () => {
      const next = await home()
      return next.kind === 'profiles'
        ? reportsOf(back.chooser.person, {
            kind: 'menu',
            settings: true,
            home: next,
            back,
            focus: 'reports',
          })
        : next
    },
    { shape: 'list', tab: 'you' },
  )
}

export function reportsPage(
  app: App,
  screen: Extract<Screen, { kind: 'reports' }>,
) {
  const { back, setScreen } = app
  const { profile } = screen
  // Você reads the profiles again, which locks the ones with a PIN.
  return profile.locked ? (
    <PinPrompt
      profile={profile}
      television={device.television}
      unlock={client.unlock}
      cancel={back}
      done={() =>
        setScreen({ ...screen, profile: { ...profile, locked: false } })
      }
    />
  ) : (
    <FailureReportsScreen
      person={profile.person}
      request={app.notices.notices.requestAndReread}
      policy={device.television ? undefined : () => openWeb('/privacidade')}
      back={back}
    />
  )
}
