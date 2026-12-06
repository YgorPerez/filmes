import { Suspense, use, type ReactNode } from 'react'
import type { HomeData } from '#/platform/setup-guide'
import type { HomeShelves } from '#/platform/shelves'
import { Ask, Guide, Latest, NoSession } from './home-parts'
import { isGuiding } from './setup-steps'
import { Shelves, ShelvesLoading } from './shelves'
import { StaleSessions } from './stale-sessions'

// The home in the Locadora de bairro (DESIGN.md, Home): the counter where
// the Dono asks for a film, her Prateleiras under it (#654), the latest
// Sessão she was in with its pending Feedback (or, with none and no guide,
// where it will show), and the setup guide while a step is pending. Before
// all, "Como foi?" for each open Sessão from before today (#546). No list
// of screens: the tabs are the way to every other one (map #218).

/** The shelves once the engine has ranked them. */
function LoadedShelves({ shelves }: { shelves: Promise<HomeShelves> }) {
  return <Shelves shelves={use(shelves)} />
}

/** The home page, for the Dono who is logged in. `shelves` come later
 * than the rest; without them, no row. `reminder`: her Perguntas do
 * Stremio (#698), under the counter. */
export function Home({
  home,
  shelves,
  reminder,
}: {
  home: HomeData
  shelves?: Promise<HomeShelves>
  reminder?: ReactNode
}) {
  const setup = home.setup
  const guiding = setup !== null && isGuiding(setup)
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-2xl px-2xl py-2xl">
      <StaleSessions sessions={home.stale} today={home.today} back="/" />
      <Ask />
      {reminder}
      {shelves && (
        <Suspense fallback={<ShelvesLoading />}>
          <LoadedShelves shelves={shelves} />
        </Suspense>
      )}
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
