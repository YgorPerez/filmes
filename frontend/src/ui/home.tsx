import { Suspense, use, type ReactNode } from 'react'
import type { ShowDone } from '#/content/show-progress'
import type { HomeData } from '#/platform/setup-guide'
import type { ShowsView } from '#/platform/show-progress'
import type { HomeShelves } from '#/platform/shelves'
import { Ask, Guide, Latest, NoSession, TonightSession } from './home-parts'
import { InstallInvite } from './install-invite'
import { hasNotas, isFirstVisit } from './setup-steps'
import {
  Shelves,
  ShelvesLoading,
  type ShelfLoader,
  type ShelvesGoal,
} from './shelves'
import { ShowProgress } from './show-progress'
import { StaleSessions } from './stale-sessions'
import { TodayMore } from './tab-landings'

// The home, Hoje's landing, in the Sala de cinema (DESIGN.md, #991): the
// question and "Pedir filme", her Prateleiras under it (#654), the latest
// Sessão she was in with its pending Feedback (or, with none, where it will
// show) and her shows in progress (Continuar assistindo, #520). Before
// all, "Como foi?" for each open Sessão from before today (#546); then,
// when she is in tonight's open Sessão, its card with the way back, above
// the question, and no latest Sessão further down (#1417). It ends
// with the list of what lives under Hoje (`TodayMore`, #987).
//
// Before her first Nota, and before any Sessão, the home is the setup
// guide alone, with one call to action; the rest and "Para contar" wait
// for her Notas (#1109). What she already has still shows under it: "Como
// foi?" above, her Perguntas do Stremio and Continuar assistindo below
// (#1128). At the end, once, the invite to install the app on a phone's
// browser (#1302). From her first Nota or Sessão the home has no guide: the
// shelves' line says how many Notas are left, and the connector and the
// skipped steps wait in Meu gosto (#1223; before, the guide came back
// with the connector, and the home had five calls).

const FEW: HomeShelves = { hidden: true, shelves: [] }

/** The shelves once the engine has ranked them. */
function LoadedShelves({
  shelves,
  goal,
  load,
}: {
  shelves: Promise<HomeShelves>
  goal: ShelvesGoal | null
  load?: ShelfLoader
}) {
  return <Shelves shelves={use(shelves)} goal={goal} load={load} />
}

/** Her shelves: streamed in while the engine ranks them, or drawn at
 * once when the server already has them (#1280, the page without the
 * script). */
function HomeShelvesRows({
  shelves,
  goal,
  few,
  load,
}: {
  shelves: Promise<HomeShelves> | HomeShelves
  goal: ShelvesGoal | null
  /** Fewer Notas than the minimum, as the guide counts them (#923). */
  few: boolean
  load?: ShelfLoader
}) {
  // Below the Notas minimum the engine gives no row: say so at once,
  // with no skeleton promising rows (#1365).
  if (few) return <Shelves shelves={FEW} goal={goal} />
  if (!(shelves instanceof Promise))
    return <Shelves shelves={shelves} goal={goal} load={load} />
  return (
    <Suspense fallback={<ShelvesLoading />}>
      <LoadedShelves shelves={shelves} goal={goal} load={load} />
    </Suspense>
  )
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
    <main className="mx-auto flex w-full max-w-page min-w-0 flex-col overflow-x-clip gap-8 bg-canvas px-4 pt-6 pb-10 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-10">
      <StaleSessions sessions={home.stale} today={home.today} back="/" />
      <Guide
        setup={setup}
        person={home.person}
        mcpUrl={home.mcpUrl}
        name={name}
      />
      {reminder}
      {shows}
    </main>
  )
}

/** Tonight's open Sessão when she is among its Presentes (#1417). */
const tonightOf = ({ latest: s, person, today }: HomeData) =>
  s !== null &&
  s.open &&
  today !== null &&
  s.date === today &&
  s.attendees.some((a) => a.person === person)
    ? { session: s, today }
    : null

/** Her last Sessão; with none, where it will show. */
function LatestOrNone({ home }: { home: HomeData }) {
  const latest = home.latest
  if (!latest) return <NoSession />
  return (
    <Latest
      session={latest}
      person={home.person}
      today={home.today}
      covers={home.covers}
      asked={home.stale.some((s) => s.id === latest.id)}
      reactions={home.reactions}
    />
  )
}

type HomeProps = {
  home: HomeData
  shelves?: Promise<HomeShelves> | HomeShelves
  /** Brings more films to a shelf's row near its end (#1479). */
  loadShelf?: ShelfLoader
  reminder?: ReactNode
  /** Her shows; null when the engine cannot say. */
  shows?: ShowsView | null
  /** What the last marking did. */
  showDone?: ShowDone
  /** The guide's question of her name (#926), on the first visit. */
  name?: ReactNode
  /** The Sessões waiting for their Como foi; without it, no "Mais em
   * Hoje" at the end. */
  toTell?: string
}

/** The home page, for the Dono who is logged in. `shelves` come later
 * than the rest, or with it when the server waited for them; without
 * them, no row. `reminder`: her Perguntas do
 * Stremio (#698), under the counter. */
export function Home({
  home,
  shelves,
  loadShelf,
  reminder,
  shows = null,
  showDone,
  name,
  toTell,
}: HomeProps) {
  const setup = home.setup
  const showRow = shows && (
    <ShowProgress shows={shows} where="inicio" done={showDone} />
  )
  // A Dono with a Sessão is past the start: the guide is for a new account.
  if (setup !== null && home.latest === null && isFirstVisit(setup))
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
  const tonight = tonightOf(home)
  return (
    <>
      <main className="mx-auto flex w-full max-w-page min-w-0 flex-col overflow-x-clip gap-8 bg-canvas px-4 pt-6 pb-2 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-10">
        <StaleSessions sessions={home.stale} today={home.today} back="/" />
        {tonight && (
          <TonightSession
            session={tonight.session}
            person={home.person}
            today={tonight.today}
          />
        )}
        <Ask another={tonight !== null} />
        {reminder}
        {shelves && (
          <HomeShelvesRows
            shelves={shelves}
            goal={setup && { ratings: setup.ratings, needed: setup.needed }}
            few={setup?.fewRatings ?? false}
            load={loadShelf}
          />
        )}
        {/* Tonight's card above already shows it (#1417). */}
        {!tonight && <LatestOrNone home={home} />}
        {showRow}
        <InstallInvite />
      </main>
      {toTell !== undefined && <TodayMore toTell={told ? toTell : null} />}
    </>
  )
}
