// The Sessões, and one of them.
import { device, finishPractice, hasPracticed } from './app-device'
import { type Screen } from './app-screens'
import { AskScreen } from './ask-screen'
import { SessionScreen } from './session-screen'
import { SessionsScreen } from './sessions-screen'
import { type App } from './use-app'

/** The open Sessões. */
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
      visit={screen.visit}
      ask={() =>
        setScreen({
          kind: 'ask',
          access: screen.access,
          back: screen.back,
          list: screen,
        })
      }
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

/** O que assistir? (#2956); the Sessão it opens goes back past it. */
export function askPage(app: App, screen: Extract<Screen, { kind: 'ask' }>) {
  const { back, report, setScreen } = app
  return (
    <AskScreen
      report={() => report()}
      tv={device.television}
      access={screen.access}
      profiles={screen.back.profiles.filter((p) => !p.locked)}
      viewers={screen.back.viewers.map((v) => v.person)}
      chosen={screen.back.chooser.person}
      back={back}
      start={screen.start}
      backLabel={
        screen.list ? 'Sessões' : (screen.back.film?.title ?? 'Início')
      }
      open={(id) => setScreen({ ...screen, kind: 'session', id })}
    />
  )
}

/** A Sessão. */
export function sessionPage(
  app: App,
  screen: Extract<Screen, { kind: 'session' }>,
) {
  const { back, cardWidth, report, setScreen, setStage } = app
  return (
    <SessionScreen
      practiced={hasPracticed()}
      finishPractice={finishPractice}
      id={screen.id}
      tv={device.television}
      access={screen.access}
      back={back}
      backLabel={
        screen.list ? 'Sessões' : screen.back.film ? 'Voltar' : 'Início'
      }
      posterWidth={cardWidth}
      originCard={screen.originCard}
      stage={setStage}
      report={() => report()}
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
