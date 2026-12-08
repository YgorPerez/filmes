import { Suspense, use, type ReactNode } from 'react'
import type { ShowDone } from '#/content/show-progress'
import type { HomeData } from '#/platform/setup-guide'
import type { ShowsView } from '#/platform/show-progress'
import type { HomeShelves } from '#/platform/shelves'
import { Ask, Guide, Latest, NoSession } from './home-parts'
import { hasNotas, isFirstVisit, isGuiding } from './setup-steps'
import { Shelves, ShelvesLoading, type ShelvesGoal } from './shelves'
import { ShowProgress } from './show-progress'
import { StaleSessions } from './stale-sessions'
import { TodayMore } from './tab-landings'

// The home, Hoje's landing, in the Sala de cinema (DESIGN.md, #991): the
// question and "Pedir filme", her Prateleiras under it (#654), the latest
// Sessão she was in with its pending Feedback (or, with none and no guide,
// where it will show), her shows in progress (Continuar assistindo, #520),
// and, for a new account, the setup guide while a step is pending: once she
// has been in a Sessão, the home leaves it to Meu gosto (#972). Before all,
// "Como foi?" for each open Sessão from before today (#546). It ends with
// the list of what lives under Hoje (`TodayMore`, #987).
//
// Before her first Nota, the home leads with the guide alone, with one call
// to action; the rest, the connector and "Para contar" wait for her Notas
// (#1109). What she already has still shows under it: "Como foi?" above,
// her Perguntas do Stremio and Continuar assistindo below (#1128).

/** The shelves once the engine has ranked them. */
function LoadedShelves({
  shelves,
  goal,
}: {
  shelves: Promise<HomeShelves>
  goal: ShelvesGoal | null
}) {
  return <Shelves shelves={use(shelves)} goal={goal} />
}

/** Before her first Nota (#1109): only the guide, and what has content
 * under it (#1128). */
function FirstVisit({
  home,
  setup,
  name,
  reminder,
  shows,
}: {
  home: HomeData
  setup: NonNullable<HomeData['setup']>
  name?: ReactNode
  reminder?: ReactNode
  shows: ReactNode
}) {
  return (
    <main className="mx-auto flex max-w-page flex-col gap-8 bg-canvas px-4 pt-6 pb-10 font-ui text-fg min-[900px]:pt-10">
      <StaleSessions sessions={home.stale} today={home.today} back="/" />
      <Guide
        setup={setup}
        person={home.person}
        mcpUrl={home.mcpUrl}
        name={name}
        first
      />
      {reminder}
      {shows}
    </main>
  )
}

/** Her last Sessão; with none, the call to open one, unless the guide is
 * there to say it. */
function LatestOrNone({ home, guiding }: { home: HomeData; guiding: boolean }) {
  const latest = home.latest
  if (!latest) return guiding ? null : <NoSession />
  return (
    <Latest
      session={latest}
      person={home.person}
      today={home.today}
      covers={home.covers}
      asked={home.stale.some((s) => s.id === latest.id)}
    />
  )
}

/** The home page, for the Dono who is logged in. `shelves` come later
 * than the rest; without them, no row. `reminder`: her Perguntas do
 * Stremio (#698), under the counter. */
export function Home({
  home,
  shelves,
  reminder,
  shows = null,
  showDone,
  name,
  toTell,
}: {
  home: HomeData
  shelves?: Promise<HomeShelves>
  reminder?: ReactNode
  /** Her shows; null when the engine cannot say. */
  shows?: ShowsView | null
  /** What the last marking did. */
  showDone?: ShowDone
  /** The guide's question of her name (#926). */
  name?: ReactNode
  /** The Sessões waiting for their Como foi; without it, no "Mais em
   * Hoje" at the end. */
  toTell?: string
}) {
  const setup = home.setup
  // A Dono with a Sessão is past the start: the guide is for a new account.
  const fresh = setup !== null && home.latest === null
  const guiding = fresh && isGuiding(setup)
  const showRow = shows && (
    <ShowProgress shows={shows} where="inicio" done={showDone} />
  )
  if (fresh && isFirstVisit(setup))
    return (
      <FirstVisit
        home={home}
        setup={setup}
        name={name}
        reminder={reminder}
        shows={showRow}
      />
    )
  const told = setup === null || hasNotas(setup)
  return (
    <>
      <main className="mx-auto flex max-w-page flex-col gap-8 bg-canvas px-4 pt-6 pb-2 font-ui text-fg min-[900px]:pt-10">
        <StaleSessions sessions={home.stale} today={home.today} back="/" />
        <Ask />
        {reminder}
        {shelves && (
          <Suspense fallback={<ShelvesLoading />}>
            <LoadedShelves
              shelves={shelves}
              goal={setup && { ratings: setup.ratings, needed: setup.needed }}
            />
          </Suspense>
        )}
        <LatestOrNone home={home} guiding={guiding} />
        {showRow}
        {setup && guiding && (
          <Guide
            setup={setup}
            person={home.person}
            mcpUrl={home.mcpUrl}
            name={name}
          />
        )}
      </main>
      {toTell !== undefined && <TodayMore toTell={told ? toTell : null} />}
    </>
  )
}
