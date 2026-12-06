import type { ShowDone } from '#/content/show-progress'
import type { HomeData } from '#/platform/setup-guide'
import type { ShowsView } from '#/platform/show-progress'
import { Ask, Guide, Latest, NoSession } from './home-parts'
import { isGuiding } from './setup-steps'
import { ShowProgress } from './show-progress'
import { StaleSessions } from './stale-sessions'

// The home in the Locadora de bairro (DESIGN.md, Home): the counter where
// the Dono asks for a film, the latest Sessão she was in with its pending
// Feedback (or, with none and no guide, where it will show), her shows in
// progress (Continuar assistindo, #520), and the setup guide while a step
// is pending. Before all, "Como foi?" for each open Sessão from before
// today (#546). No list of
// screens: the tabs are the way to every other one (map #218).

/** The home page, for the Dono who is logged in. */
export function Home({
  home,
  shows = null,
  showDone,
}: {
  home: HomeData
  /** Her shows; null when the engine cannot say. */
  shows?: ShowsView | null
  /** What the last marking did. */
  showDone?: ShowDone
}) {
  const setup = home.setup
  const guiding = setup !== null && isGuiding(setup)
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-2xl px-2xl py-2xl">
      <StaleSessions sessions={home.stale} today={home.today} back="/" />
      <Ask />
      {home.latest ? (
        <Latest
          session={home.latest}
          person={home.person}
          today={home.today}
          covers={home.covers}
          asked={home.stale.some((s) => s.id === home.latest?.id)}
        />
      ) : (
        !guiding && <NoSession />
      )}
      {shows && <ShowProgress shows={shows} where="inicio" done={showDone} />}
      {setup && guiding && (
        <Guide
          setup={setup}
          person={home.person}
          mcpUrl={home.mcpUrl}
          fold={home.latest !== null}
        />
      )}
    </main>
  )
}
