import { dirname, join } from 'node:path'
import {
  makeAdminJobs,
  makeEngine,
  reloadIfBehind,
  warmGallery,
  warmHomes,
  warmHomesDaily,
  warmOtherHomes,
  warmSeedGrids,
  warmTastes,
  type AdminJobs,
  type Engine,
  type Outcome,
  type Vars,
  normalizeEmail,
  ownerByEmail,
  personByEmail,
  personByLoginSlug,
  type PersonLogin,
} from '@filmes/engine'
import { logEngineError } from './engine-log'
import { requestAccount, serverEnv, timedEngine } from './server-env'
import { traktConnection } from './trakt'

// A Pessoa by her `email:` or her slug: the MCP's Donos (`owners.ts`) and the Trakt connection of a Pessoa (#269).
// The engine finds her (#464), reading the Pessoas through its `DataStore` on every call, so the app never reads
// filmes-dados itself. `owners.ts` narrows it to the Donos.

export { logEngineError, normalizeEmail }

/** A Pessoa found by her email. Server only: the email never goes to the
 * browser. */
export type PersonIdentity = PersonLogin

/** Who may log in, as the engine answers: null when no Pessoa (or two)
 * has the e-mail, and when the engine cannot answer (that goes to the
 * log: no one gets in). */
export interface PeopleDirectory {
  byEmail(email: string, ownersOnly?: boolean): Promise<PersonIdentity | null>
  /** The Pessoa of this slug, only while her email is hers alone. */
  bySlug(slug: string): Promise<PersonIdentity | null>
}

export function peopleDirectory(engine: Engine): PeopleDirectory {
  const ask = async (
    effect: ReturnType<typeof ownerByEmail>,
  ): Promise<PersonIdentity | null> => {
    const outcome = await engine.run(effect)
    if (outcome.exitCode === 0) return outcome.output
    const { code, message } = outcome.output.error
    console.error(`engine: login: ${code}: ${message}`)
    return null
  }
  return {
    byEmail: (email, ownersOnly = false) =>
      ask(ownersOnly ? ownerByEmail(email) : personByEmail(email)),
    bySlug: (slug) => ask(personByLoginSlug(slug)),
  }
}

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

/** The process's one engine. A broken environment (no `FILMES_CONFIG`) is
 * not a crash: every run answers with that error. */
const processEngine = (): Engine =>
  (engine ??= makeEngine(engineVars(process.env), {
    trakt: traktConnection(process.env, () => peopleDirectory(appEngine())),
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
 * as the caller says: as the logged-in Pessoa's Conta, or seeing all. */
export const asRequestAccount = (base: Engine): Engine => ({
  run: (effect, options) => {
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
 * Conta the browser is logged in as. */
export const asSessionLink = (base: Engine): Engine => ({
  run: (effect, options) => base.run(effect, { ...options, account: null }),
  dispose: base.dispose,
})

let app: Engine | undefined
let link: Engine | undefined

/** The process's engine, as the request's Conta, each call timed into
 * the request's `Server-Timing` (#888). */
export const appEngine = (): Engine =>
  (app ??= timedEngine(asRequestAccount(processEngine())))

/** The process's engine, for the links, timed as `appEngine`. */
export const appLinkEngine = (): Engine =>
  (link ??= timedEngine(asSessionLink(processEngine())))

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
 * in the worker thread. Never rejects: a failure goes to the log, and the
 * page computes as before. */
export async function warmOnStart(
  engine: Engine,
  log: (line: string) => void,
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
}

/** What is made ahead while the app already serves: the homes left (#3168),
 * then each day's, before anyone is up. It never ends. */
async function warmWhileServing(log: (line: string) => void) {
  await warmStep(
    () => appEngine().run(warmOtherHomes),
    (homes) => `${homes} other homes`,
    log,
  )
  await appEngine().run(
    warmHomesDaily((homes) => log(`engine: warmed ${homes} homes of the day`)),
  )
}

let warm: Promise<void> | undefined
let warmed = false

/** The warm-up of the process's engine, started on the first call, once
 * `engineReady` is done. */
export const warmEngine = (): Promise<void> => {
  const log = (line: string) => console.log(line)
  return (warm ??= engineReady()
    .then(() => warmOnStart(appEngine(), log))
    .then(() => {
      warmed = true
      void warmWhileServing(log)
    }))
}

/** Whether the warm-up is over. Until then `/saude` says `aquecendo`, so
 * the deploy's swap keeps the old container live while the new one warms
 * up (#1798): the warm-up holds the event loop for a minute on the VPS. */
export const engineWarmed = () => warmed
