// The Sessões, and one of them.
import { memo } from 'react'
import { device, finishPractice, hasPracticed } from './app-device'
import { type Screen } from './app-screens'
import { AskScreen } from './ask-screen'
import { SessionScreen } from './session-screen'
import { SessionsScreen } from './sessions-screen'
import { type Pages } from './use-app'

/** The open Sessões. */
export const SessionsPage = memo(function SessionsPage({
  back,
  enterSession,
  screen,
  setScreen,
}: Pages['sessions'] & { screen: Extract<Screen, { kind: 'sessions' }> }) {
  return (
    <SessionsScreen
      enter={enterSession}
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
})

/** O que assistir? (#2956); the Sessão it opens goes back past it. */
export const AskPage = memo(function AskPage({
  back,
  report,
  screen,
  setScreen,
}: Pages['ask'] & { screen: Extract<Screen, { kind: 'ask' }> }) {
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
        screen.list
          ? 'Sessões'
          : (screen.from?.name ?? screen.back.film?.title ?? 'Início')
      }
      open={(id) => setScreen({ ...screen, kind: 'session', id })}
    />
  )
})

/** A Sessão. */
export const sessionPage = (
  app: Pages['session'],
  screen: Extract<Screen, { kind: 'session' }>,
) => (
  // Read at each drawing of the app: her first vote teaches her.
  <SessionPage {...app} screen={screen} practiced={hasPracticed()} />
)

const SessionPage = memo(function SessionPage({
  back,
  cardWidth,
  practiced,
  report,
  screen,
  setScreen,
  setStage,
}: Pages['session'] & {
  screen: Extract<Screen, { kind: 'session' }>
  practiced: boolean
}) {
  return (
    <SessionScreen
      practiced={practiced}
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
})
