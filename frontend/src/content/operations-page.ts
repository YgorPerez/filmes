import type {
  CohortFilters,
  Failure,
  KeptReport,
  PlatformOpens,
  PlaybackCohort,
} from '@filmes/engine'
import { fixedInWords, LACK_WORDS } from '@filmes/engine/failure-words'
import type {
  PlaybackMode,
  PlaybackTimeline,
  StartSample,
} from '@filmes/finder/playback-start'
import { createServerFn } from '@tanstack/react-start'
import { consultSql } from './operations'
import { ownerMiddleware, requireAdmin } from './owner'
import type { AddonStatus } from '../../server/sources'

export type { AddonStatus }

// What the pages of Operações read. Their routes load this file in the loader: it goes in the `operations-pages`
// chunk (`vite.config.ts`), off the entry that every page loads. `operations.ts` is in the entry.

/** What `/operacoes` shows (`operationsPage`), with the console's answer
 * when the query has `sql`. Only an admin: the page gate does not protect
 * a server function. */
export const readOperationsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const query = data as { sql?: unknown } | undefined
    return { sql: consultSql(query?.sql) }
  })
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appOperationsPage } = await import('#/platform/operations')
    return appOperationsPage(data.sql)
  })

/** The evaluation's progress, which the page reads again while it runs. */
export const readEvaluationPanel = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appEvaluationPanel } = await import('#/platform/operations')
    return appEvaluationPanel()
  })

/** The replay of the Sessions (#553), which the page reads again while
 * it runs in the admin worker (#1032). */
export const readReplayJob = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appReplayJob } = await import('#/platform/operations')
    return appReplayJob()
  })

/** A Casa as the Operações list shows it. */
export type PlaybackHousehold = {
  household: string
  name: string
  members: number
  /** The day an admin let it play; null while it plays nothing. */
  enabledOn: string | null
  /** The day an admin let it use the Chaves do Finder (#3448); null while
   * it may not. */
  platformKeyOn: string | null
  /** The day it asked for them (#4022); null when no request waits. */
  keyRequestedOn: string | null
  /** The files it opened through them (#3452) and its Conferências do arquivo
   * (#3456), by day, the latest first. */
  platformOpens: readonly PlatformOpens[]
}

/** Every Casa and whether it plays (#2610); null for anyone but an admin. */
export const readPlaybackHouseholds = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appPlaybackHouseholds } = await import('#/platform/operations')
    return appPlaybackHouseholds()
  })

/** The Stremio addons and whether each one rests (#3606); `addonStatusPage`
 * refuses anyone but an admin. */
export const readAddonStatuses = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    const { addonStatusPage } = await import('#/platform/addon-status')
    return addonStatusPage(context.owner)
  })

/** The Falhas (#2927); null when they did not load. Only an admin: the
 * engine refuses anyone else on its own too. */
export const readFailures = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appFailures } = await import('#/platform/operations')
    return appFailures()
  })

/** How fast each kind of page is for real people (#3484); null when it did
 * not load. Only an admin, as the Falhas. */
export const readPageSpeeds = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appPageSpeeds } = await import('#/platform/operations')
    return appPageSpeeds()
  })

/** What the diagnostic asks: one play by its code, or the totals of many. */
export type PlaybackQuestion = { controls: boolean } & (
  | { code: string }
  | { cohort: CohortFilters }
)

/** What one device told of a play: all of it, or its half of a Cast. */
export type PlaybackPart = {
  part: 'whole' | 'sender' | 'receiver'
  mode: PlaybackMode
  sample: StartSample
  entries: PlaybackTimeline['entries']
  gaps: readonly { from: number; to: number }[]
  /** What nobody observed. It does not say that it did not happen. */
  missing: readonly string[]
  /** The app or the page closed with no end to tell. Without it, one with no
   * end may still be open. */
  cutOff: boolean
  /** One with no end whose player stopped reporting, which proves no cut. */
  silent: boolean
}

/** The restricted report's answer (`platform/playback-report.ts`). */
export type PlaybackAnswer = {
  status: number
  parts?: readonly PlaybackPart[]
  cohort?: PlaybackCohort
  error?: string
}

/** Asks the restricted playback report (#6271). A POST, so the code is in no
 * address; `playbackReport` decides who may ask and what is a question. */
export const askPlaybackReport = createServerFn({ method: 'POST' })
  .middleware([ownerMiddleware])
  .validator((question: PlaybackQuestion) => question)
  .handler(async ({ context, data }) => {
    const { playbackAnswer } = await import('#/platform/playback-report')
    return playbackAnswer(context.owner, data)
  })

/** A number from an address; 0, which nothing has, for anything else. */
const numbered = (text: unknown) =>
  typeof text === 'string' && /^\d{1,15}$/.test(text) ? Number(text) : 0

/** One Falha with its reports, by its number; null when there is none. */
export const readFailure = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(numbered)
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appFailure } = await import('#/platform/operations')
    return appFailure(data)
  })

/** One Relatório de falha by its number; null when there is none. */
export const readFailureReport = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(numbered)
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appFailureReport } = await import('#/platform/operations')
    return appFailureReport(data)
  })

export const FAILURE_CLIENTS = {
  site: 'Site',
  phone: 'Celular',
  tv: 'TV',
  server: 'Servidor',
}

/** What a Falha is called: its code, or that someone told of it (#2928). */
export const failureName = ({ code, button }: Failure) =>
  button ? 'Problema relatado' : code

/** Where a Falha stands. */
export const failureState = ({ state, fixedIn, lacking }: Failure) => {
  const version = fixedInWords(fixedIn ?? '')
  const said = {
    new: 'Nova',
    investigating: 'Em análise',
    fixed: `Corrigida na versão ${version}`,
    not_repeated: 'Não deu para repetir',
    ignored: 'Ignorada',
    returned: `Voltou depois da versão ${version}`,
  }[state]
  return lacking.length === 0
    ? said
    : `${said}. Falta: ${lacking.map((word) => LACK_WORDS[word]).join(', ')}`
}

export const failureTimes = (n: number) => (n === 1 ? '1 vez' : `${n} vezes`)

/** Contas among the reports still kept. */
/** Who saw it, when that was a test (#5919). */
export const FAILURE_TEST = 'Só em testes'

export const failureAccounts = (n: number) =>
  n === 1 ? '1 Conta em 30 dias' : `${n} Contas em 30 dias`

/** The first and the last version it was seen in. */
export const failureVersions = ({ firstVersion, lastVersion }: Failure) =>
  firstVersion === lastVersion
    ? firstVersion && `Versão ${firstVersion}`
    : `Da versão ${firstVersion} à ${lastVersion}`

/** Whose report it is when it is nobody's. */
export const NO_ACCOUNT = 'Sem Conta'

/** The title a report is about, with its episode: "Cidade de Vidro T1E2". */
export function failureTitle({ title, report }: KeptReport) {
  const { film, season, episode, operation } = report
  const none = operation === 'playback' ? 'Título desconhecido' : 'Sem título'
  const name = title?.title ?? film ?? none
  return season === undefined || episode === undefined
    ? name
    : `${name} T${season}E${episode}`
}
