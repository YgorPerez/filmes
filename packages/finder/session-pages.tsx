// The Sessões, and one of them.
import { device, finishPractice, hasPracticed } from './app-device'
import { type Screen } from './app-screens'
import { SessionScreen } from './session-screen'
import { SessionsScreen } from './sessions-screen'
import { type App } from './use-app'

/** The open Sessões and Pedir filme. */
export function sessionsPage(
  app: App,
  screen: Extract<Screen, { kind: 'sessions' }>,
) {
  const { back, invitation, setScreen } = app
  return (
    <SessionsScreen
      enter={invitation.enter}
      tv={device.television}
      access={screen.access}
      profiles={screen.back.profiles.filter((p) => !p.locked)}
      viewers={screen.back.viewers.map((v) => v.person)}
      chosen={screen.back.chooser.person}
      back={back}
      open={(id) =>
        setScreen({
          kind: 'session',
          id,
          access: screen.access,
          back: screen.back,
          list: screen,
        })
      }
    />
  )
}

/** A Sessão. */
export function sessionPage(
  app: App,
  screen: Extract<Screen, { kind: 'session' }>,
) {
  const { back, cardWidth, setScreen } = app
  return (
    <SessionScreen
      practiced={hasPracticed()}
      finishPractice={finishPractice}
      id={screen.id}
      tv={device.television}
      access={screen.access}
      back={back}
      backLabel={screen.list ? 'Voltar às Sessões' : 'Voltar às Prateleiras'}
      posterWidth={cardWidth}
      originCard={screen.originCard}
      open={(card) =>
        setScreen({
          ...screen.back,
          film: card,
          fromSession: { ...screen, originCard: card.id },
        })
      }
    />
  )
}
