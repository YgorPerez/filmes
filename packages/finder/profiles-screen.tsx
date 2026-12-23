// Quem está assistindo?
import { Text } from 'react-native'
import { Choice, label, Viewers } from './access'
import { signOut, yourAccount } from './app-buttons'
import { device, client } from './app-device'
import { type Screen } from './app-screens'
import { lastShelves } from './app-shelves'
import { showViewing } from './app-viewing'
import { targetViewing } from './handoff'
import { type PageFrame } from './page-frame'
import { type App } from './use-app'

/** The profiles of the Casa. */
export function profilesPage(
  app: App,
  screen: Extract<Screen, { kind: 'profiles' }>,
  frame: PageFrame,
) {
  const {
    forgetTarget,
    interrupt,
    invitation,
    open,
    openViewers,
    setHousehold,
    setScreen,
    setSelected,
    target,
    watch,
  } = app
  return (
    <>
      {target && (
        <>
          <Text className={label}>
            Para continuar a reprodução do navegador, escolha seu perfil.
          </Text>
          <Choice onPress={forgetTarget}>
            <Text className={label}>Cancelar reprodução</Text>
          </Choice>
        </>
      )}
      <Viewers
        unlock={client.unlock}
        television={device.television}
        origin={device.origin}
        profiles={screen.profiles}
        last={screen.last}
        pinProfile={'pinProfile' in screen ? screen.pinProfile : undefined}
        reveal={() => frame.end()}
        choose={(viewers, chooser) => {
          const people = viewers.map((v) => v.person)
          const saved =
            !device.television &&
            !target &&
            lastShelves.recall(people, chooser.person)
          if (saved) {
            // Her last shelves at once, the new ones when they come.
            interrupt()
            setScreen({
              kind: 'shelf',
              household: screen.household,
              shelf: saved,
              target: screen.target,
              viewers,
              chooser,
              profiles: screen.profiles,
            })
            void openViewers(screen, viewers, chooser).then(
              ({ shelf, recovery }) =>
                setScreen((current) =>
                  current.kind === 'shelf' && current.viewers === viewers
                    ? {
                        ...current,
                        shelf: recovery ? current.shelf : shelf,
                        recovery,
                      }
                    : current,
                ),
              () => undefined,
            )
            return
          }
          void open(
            async (isCurrent) => {
              if (!target) return openViewers(screen, viewers, chooser)
              void client
                .remember(
                  screen.household,
                  device.television ? viewers : [chooser],
                  chooser,
                )
                .catch(() => undefined)
              setHousehold(screen.household)
              setSelected(undefined)
              const opened = await targetViewing(
                target,
                screen.household,
                viewers,
                client,
                chooser,
              )
              if (!isCurrent()) return screen
              showViewing(opened, forgetTarget, watch)
              return screen
            },
            { shelves: !target },
          )
        }}
      />
      <Choice onPress={invitation.enter}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      {screen.id && (
        <Choice
          quiet
          onPress={() =>
            setScreen({
              kind: 'accounts',
              id: screen.id ?? '',
              profiles: screen.profiles,
            })
          }
        >
          <Text className={label}>Gerenciar perfis</Text>
        </Choice>
      )}
      {yourAccount(app)}
      {!screen.id && signOut(app)}
    </>
  )
}
