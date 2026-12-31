import { refreshAniSkip } from '../../server/aniskip'
import { BORROWED_PROFILE } from '#/content/profile-reasons'
import { dirname, join } from 'node:path'
import {
  makeAdminJobs,
  makeEngine,
  reloadIfBehind,
  warmGallery,
  warmHomes,
  nameWatchedShows,
  refreshFollowedShows,
  warmHomesDaily,
  warmOtherHomes,
  warmSeedGrids,
  warmTastes,
  type AdminJobs,
  type Engine,
  syncServices,
  updateAnimeMap,
  updateAnimeFacts,
  joinImported,
  type Outcome,
  type Vars,
  normalizeEmail,
} from '@filmes/engine'
import { aniListServices } from './anilist'
import { logEngineError, valueOrCode } from './engine-log'
import { malServices } from './mal'
import { peopleDirectory } from './people-directory'
import {
  borrowedProfile,
  noteRefusal,
  requestAccount,
  serverEnv,
  timedEngine,
} from './server-env'
import { serviceWakes } from './service-wakes'
import { kitsuServices } from './kitsu'
import { simklServices } from './simkl'
import { traktConnection } from './trakt'

export { logEngineError, normalizeEmail }

// The app's one engine (ADR 0003): built on first use from the server's environment and kept for the life of the
// process. Server only.
//
// The engine reads the `FILMES_*` variables (`FILMES_CONFIG` above all; the image sets it to the config the build
// bundles, `scripts/bundle-config.ts`). Two of them come from the app's own names, so the login and the engine never
// read different folders: filmes-dados is `DATA_REPO_PATH`, and the database is `FILMES_DATABASE`, the version
// `db:publish` put live.

/** The engine's variables from the server's. */
export function engineVars(env: NodeJS.ProcessEnv): Vars {
  const server = serverEnv(env)
  return {
    ...env,
    FILMES_DADOS: server.DATA_REPO_PATH,
    FILMES_BANCO: server.FILMES_DATABASE,
  }
}

let engine: Engine | undefined

/** Syncs the connected services of a Pessoa (#4232), as nobody's request: its
 * writes are not hers to be limited (#527), and an episode the TV ends in her
 * profile goes too. Never rejects: what fails stays in the sync record of each
 * service and in the log. */
export async function syncServicesOf(
  input: Parameters<typeof syncServices>[0],
): Promise<{ readonly busy: boolean }> {
  return (
    valueOrCode(
      'services sync',
      // Timed, so the log names it when it holds the thread (#5546).
      await appSignedEngine().run(syncServices(input)),
    ) ?? { busy: false }
  )
}

/** The same a little later, for whoever changed something of hers. */
export const syncServicesSoon = serviceWakes(syncServicesOf)

/** The process's one engine. A broken environment (no `FILMES_CONFIG`) is
 * not a crash: every run answers with that error. */
const processEngine = (): Engine =>
  (engine ??= makeEngine(engineVars(process.env), {
    trakt: traktConnection(process.env, () => peopleDirectory(appEngine())),
    services: [
      simklServices,
      aniListServices,
      kitsuServices,
      malServices,
    ].flatMap((of) => of(process.env, () => peopleDirectory(appEngine()))),
    wake: syncServicesSoon,
    // A Pessoa's stored Notas previstas (#1703) are computed in the admin
    // worker, and the page that asked goes on with what it has.
    predictions: (person) => {
      void appAdminJobs()
        .predictions(person)
        .then((outcome) => {
          if (outcome.exitCode !== 0) logEngineError(outcome)
        })
    },
    // The home's Prateleiras too (#2795): seconds of CPU, which would hold
    // every other request.
    home: (request) => appAdminJobs().home(request),
    // And a group's Explorar, before anyone opens it (Falha 134).
    group: (request) => appAdminJobs().group(request),
    // And what the Galeria reads first (#5546).
    gallery: () => appAdminJobs().gallery(),
  }))

/** The admin worker's entry (#1032). The build bundles it beside the
 * server's entry (`vite.worker.config.ts`); in development and in the
 * tests, the engine runs its source. */
const adminWorkerFile = (
  production: boolean,
  entry: string | undefined,
): string | undefined =>
  production && entry !== undefined
    ? join(dirname(entry), 'admin-worker.mjs')
    : undefined

let adminJobs: AdminJobs | undefined

/** The process's heavy reads (`evaluate`, the replay of the Sessions, a
 * Pessoa's stored Notas previstas, the home's Prateleiras) in worker threads (#1032, #2795): Operações and the
 * MCP share it, so a run from one joins a run from the other. */
export const appAdminJobs = (): AdminJobs => {
  if (adminJobs) return adminJobs
  const worker = adminWorkerFile(import.meta.env.PROD, process.argv[1])
  adminJobs = makeAdminJobs(engineVars(process.env), worker ? { worker } : {})
  return adminJobs
}

/** `base` as the request's Conta (#516): it sees only her Pessoas and
 * Sessions. A request with no Conta (no login, the start-up reload) runs
 * as the caller says: as the logged-in Pessoa's Conta, or seeing all. In a
 * profile someone else opened (#3676), every operation says so, and one that
 * names another Conta or Pessoa is refused. */
export const asRequestAccount = (base: Engine): Engine => ({
  run: (effect, options) => {
    const borrowed = borrowedProfile()
    if (borrowed)
      return base.run(effect, { ...options, ...borrowed }).then((outcome) => {
        if (
          outcome.exitCode !== 0 &&
          outcome.output.error.reason === BORROWED_PROFILE
        )
          noteRefusal(BORROWED_PROFILE)
        return outcome
      })
    const account = requestAccount()
    return base.run(
      effect,
      account === undefined ? options : { account, ...options },
    )
  },
  dispose: base.dispose,
})

/** `base` for the Link da Sessão and the guest's link, whose HMAC names
 * the Session and the Presente: it acts for the Session's Dono, whatever
 * Conta the browser is logged in as. A paired device's calls come here too: in
 * the profile it has open (`borrowed`, #3676), the call is hers alone, and the
 * engine refuses one that also names a Conta. */
export const asSessionLink = (base: Engine): Engine => ({
  run: (effect, options) =>
    base.run(
      effect,
      options?.borrowed === undefined ? { ...options, account: null } : options,
    ),
  dispose: base.dispose,
})

let app: Engine | undefined
let link: Engine | undefined
let signed: Engine | undefined

/** The process's engine, as the request's Conta, each call timed into
 * the request's `Server-Timing` (#888). */
export const appEngine = (): Engine =>
  (app ??= timedEngine(asRequestAccount(processEngine())))

/** The process's engine, for the links, timed as `appEngine`. */
export const appLinkEngine = (): Engine =>
  (link ??= timedEngine(asSessionLink(processEngine())))

/** The process's engine for what asks who signed in, whatever profile is in
 * use: each call says its `account`. */
export const appSignedEngine = (): Engine =>
  (signed ??= timedEngine(processEngine()))

/** Reloads filmes-dados into the live database (#104): the database
 * `db:publish` swapped in was built from an older filmes-dados than the one
 * the app has been writing to. A restart of the same image on the same
 * database skips it when nothing reached users.sqlite alone (#1800). Never rejects: a failure goes to the log and
 * the app serves what the database has (the pages that cannot work say the
 * engine is not ready). */
export async function reloadOnStart(
  engine: Engine,
  database: string | undefined,
  log: (line: string) => void,
): Promise<void> {
  if (database === undefined) {
    log('engine: no FILMES_DATABASE yet, nothing to reload')
    return
  }
  const started = performance.now()
  const outcome = await engine.run(reloadIfBehind)
  const ms = Math.round(performance.now() - started)
  if (outcome.exitCode === 0)
    log(
      outcome.output.skipped
        ? `engine: the database already holds users.sqlite, no reload (${ms}ms)`
        : `engine: reloaded ${outcome.output.people.length} Pessoas and ${outcome.output.sessions.length} Sessions in ${ms}ms`,
    )
  else
    log(
      `engine: reload: ${outcome.output.error.code}: ${outcome.output.error.message}`,
    )
}

let ready: Promise<void> | undefined

/** The start-up reload of the process's engine, started on the first call;
 * the server waits for it before each request. */
export const engineReady = (): Promise<void> =>
  (ready ??= reloadOnStart(
    appEngine(),
    serverEnv(process.env).FILMES_DATABASE,
    (line) => console.log(line),
  ))

/** Runs one step of the warm-up and logs how long it took, or why it
 * failed. Never rejects. */
async function warmStep<A>(
  run: () => Promise<Outcome<A>>,
  done: (value: A) => string,
  log: (line: string) => void,
) {
  const started = performance.now()
  const outcome = await run()
  const ms = Math.round(performance.now() - started)
  log(
    outcome.exitCode === 0
      ? `engine: warmed ${done(outcome.output)} in ${ms}ms`
      : `engine: warm: ${outcome.output.error.code}: ${outcome.output.error.message}`,
  )
}

/** Reads what Explorar and the Galeria's live count read first (#1085,
 * #3168), then measures each Pessoa's seeds of the Grade de sementes
 * (#1557) and her taste neighbours (#3168), once after the start-up reload,
 * so the first Dono to open Explorar, a title or O que assistir? after a
 * restart does not wait; then the homes of the Pessoas most active (#2795),
 * in the worker thread. Last, the visitor's Hoje, which is kept 10 minutes: it
 * is the first page the weekly publish opens after the swap, and made then,
 * beside the homes left, it took over 8 s and undid the publish (#5181).
 * Never rejects: a failure goes to the log, and the page computes as before. */
export async function warmOnStart(
  engine: Engine,
  log: (line: string) => void,
  visitorHome: () => Promise<unknown>,
): Promise<void> {
  await warmStep(
    () => engine.run(warmGallery),
    () => 'the Galeria',
    log,
  )
  await warmStep(
    () => engine.run(warmSeedGrids),
    (grids) => `${grids} seed grids`,
    log,
  )
  await warmStep(
    () => engine.run(warmTastes),
    (tastes) => `${tastes} tastes`,
    log,
  )
  await warmStep(
    () => engine.run(warmHomes),
    (homes) => `${homes} homes`,
    log,
  )
  const started = performance.now()
  try {
    await visitorHome()
    const ms = Math.round(performance.now() - started)
    log(`engine: warmed the visitor's home in ${ms}ms`)
  } catch (error) {
    log(
      `engine: warm: the visitor's home: ${error instanceof Error ? error.name : 'unknown'}`,
    )
  }
}

const DAY_MS = 86_400_000

/** The dates of the shows someone follows (#3961), then the names of the
 * episodes of the ones she watches (#3790), now and each day: a rebuild
 * leaves the names out, and TMDB gives new ones. */
async function readShowsDaily(log: (line: string) => void) {
  await warmStep(
    () => appEngine().run(refreshFollowedShows),
    (shows) => `the dates of ${shows} shows`,
    log,
  )
  await warmStep(
    () => appEngine().run(nameWatchedShows),
    (shows) => `the episode names of ${shows} shows`,
    log,
  )
  setTimeout(() => void readShowsDaily(log), DAY_MS).unref()
}

const HOUR_MS = 3_600_000

async function updateSkipsWeekly() {
  const ok = await refreshAniSkip()
  setTimeout(() => void updateSkipsWeekly(), ok ? 7 * DAY_MS : HOUR_MS).unref()
}

/** The anime id map (#4184), now and each day; sooner after a day whose
 * files did not come, which leaves the last map and the reason in the log. */
async function updateAnimeDaily(log: (line: string) => void) {
  const outcome = await appEngine().run(updateAnimeMap)
  const failed = outcome.exitCode !== 0
  if (failed) {
    const { code, message } = outcome.output.error
    // Only the map download formats its own message from safe categories.
    const detail = code === 'source_unavailable' ? `: ${message}` : ''
    log(`engine: anime map: ${code}${detail}`)
  } else if (outcome.output.updated)
    log(`engine: anime map: ${outcome.output.entries} entries`)
  await warmStep(
    () => appEngine().run(updateAnimeFacts),
    ({ titles, sourceWorks, demographics, studios, voices, failure }) =>
      `anime facts for ${titles} titles (works ${sourceWorks}, demographics ${demographics}, studios ${studios}, voices ${voices})` +
      (failure ? `, source failure: ${failure}` : ''),
    log,
  )
  setTimeout(
    () => void updateAnimeDaily(log),
    failed ? HOUR_MS : DAY_MS,
  ).unref()
}

/** What the imports name and the Catálogo lacks (#4185), now and each day:
 * the imports of before, and what one left for later. */
async function joinImportedDaily(engine: Engine, log: (line: string) => void) {
  await warmStep(
    () => engine.run(joinImported),
    (titles) => `${titles} imported titles into the Catálogo`,
    log,
  )
  setTimeout(() => void joinImportedDaily(engine, log), DAY_MS).unref()
}

/** What is made ahead while the app already serves: the homes left (#3168),
 * then what the app reads each day, then each day's homes, before anyone is
 * up. The homes go alone: the daily reads share the VPS's one vCPU, and
 * beside them a home someone opened took 20 to 36 s (#5151). The imported
 * titles join after them too: beside them, 109 took over 2 minutes, and the
 * pages with them (#5179). It never ends. */
export async function warmWhileServing(
  engine: Engine,
  log: (line: string) => void,
) {
  await warmStep(
    () => engine.run(warmOtherHomes),
    (homes) => `${homes} other homes`,
    log,
  )
  void joinImportedDaily(engine, log).then(() => readDaily(log))
  await engine.run(
    warmHomesDaily((homes) => log(`engine: warmed ${homes} homes of the day`)),
  )
}

/** The first of each daily read, one after another; each sets its own next. */
async function readDaily(log: (line: string) => void) {
  await readShowsDaily(log)
  await updateAnimeDaily(log)
}

let warm: Promise<void> | undefined
let warmed = false

/** The warm-up of the process's engine, started on the first call, once
 * `engineReady` is done; the server gives the visitor's home, whose module the
 * browser's build may not reach from here. */
export const warmEngine = (
  visitorHome: () => Promise<unknown>,
): Promise<void> => {
  const log = (line: string) => console.log(line)
  return (warm ??= engineReady()
    .then(() => warmOnStart(appEngine(), log, visitorHome))
    .then(() => {
      warmed = true
      // Not after the homes: a short file, kept nowhere, and the player has
      // no skips without it.
      void updateSkipsWeekly()
      void warmWhileServing(appEngine(), log)
    }))
}

/** Whether the warm-up is over. Until then `/saude` says `aquecendo`, so
 * the deploy's swap keeps the old container live while the new one warms
 * up (#1798): the warm-up holds the event loop for a minute on the VPS. */
export const engineWarmed = () => warmed
